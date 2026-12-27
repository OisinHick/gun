import { ref } from 'vue';
import { toastController } from '@ionic/vue';
import Gun from 'gun';
import 'gun/sea';
import 'gun/lib/radix';
import 'gun/lib/radisk';
import 'gun/lib/store';
import StorageService from '@/services/storageService';
import { gunStore } from '@/services/gunStore';

type Status = 'connected' | 'disconnected';
interface PeerRow {
  url: string;
  is_enabled: number;
  note: string;
}

// The only relay on the first start; after that the list comes from SQLite.
const DEFAULT_PEER = 'http://localhost:8765/gun';
const CHECK_INTERVAL = 60 * 1000;

async function showToast(message: string, color: 'success' | 'warning' | 'danger') {
  const toast = await toastController.create({ message, color, duration: 3000 });
  await toast.present();
}

// The list of relays, of which GUN uses one: the enabled one.
function createNetworkStatus(storage: StorageService) {
  const networkStatus = ref<'online' | 'offline'>(navigator.onLine ? 'online' : 'offline');
  const peersList = ref<string[]>([]);
  const peersNotes = ref<Record<string, string>>({});
  const peerStatuses = ref<Record<string, Status>>({});
  const enabledPeer = ref('');

  const gun = Gun({ localStorage: false, store: gunStore(storage) } as any);

  // Connect GUN to this relay, and to no other. gun.opt() only adds peers.
  function connect(url: string) {
    const peers: Record<string, any> = (gun as any).back('opt.peers') || {};
    Object.keys(peers).forEach((other) => {
      if (other !== url) {
        const wire = peers[other].wire;
        delete peers[other]; // first, or GUN would connect to it again
        wire?.close();
      }
    });
    if (url) {
      gun.opt({ peers: [url] });
      // GUN 0.2020.1241 and older only connect when there is something to send, so ask for something.
      gun.get('relay').once(() => {});
    }
  }

  // Try to do something, and tell the user when it fails.
  async function attempt(what: string, action: () => Promise<void>) {
    try {
      await action();
    } catch (err) {
      console.error(`Could not ${what}:`, err);
      showToast(`Could not ${what}`, 'danger');
    }
  }

  async function loadPeers() {
    const readRows = async (): Promise<PeerRow[]> =>
      (await storage.query('SELECT url, is_enabled, note FROM network_peers')).values || [];
    let rows = await readRows();
    if (!rows.length) {
      await storage.run('INSERT INTO network_peers (url, is_enabled) VALUES (?, 1)', [DEFAULT_PEER]);
      rows = await readRows();
    }
    peersList.value = rows.map((row) => row.url);
    peersNotes.value = Object.fromEntries(rows.map((row) => [row.url, row.note || '']));
    enabledPeer.value = rows.find((row) => row.is_enabled)?.url || '';
    connect(enabledPeer.value);
  }

  // Can a connection to this relay be opened?
  function checkPeer(url: string): Promise<Status> {
    return new Promise((resolve) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url.replace(/^http/, 'ws'));
      } catch {
        return resolve('disconnected'); // not a valid address
      }
      const finish = (status: Status) => {
        clearTimeout(timer);
        socket.close();
        resolve(status);
      };
      const timer = setTimeout(() => finish('disconnected'), 5000);
      socket.onopen = () => finish('connected');
      socket.onerror = () => finish('disconnected');
    });
  }

  async function updateStatus() {
    networkStatus.value = navigator.onLine ? 'online' : 'offline';
    await Promise.all(
      peersList.value.map(async (url) => {
        peerStatuses.value[url] = await checkPeer(url);
      }),
    );
  }

  // Use this relay; an empty address means none.
  async function setEnabled(url: string) {
    await storage.run('UPDATE network_peers SET is_enabled = (url = ?)', [url]);
    enabledPeer.value = url;
    connect(url);
  }

  const enablePeer = (url: string) => attempt('enable the relay', () => setEnabled(url));
  const disablePeer = () => attempt('disable the relay', () => setEnabled(''));

  async function addPeer(input: string) {
    const url = input.trim();
    if (!/^(https?|wss?):\/\/./.test(url)) {
      return showToast('The address of a relay looks like https://example.com/gun', 'warning');
    }
    if (peersList.value.includes(url)) {
      return showToast('This relay is already in the list', 'warning');
    }
    await attempt('add the relay', async () => {
      await storage.run('INSERT INTO network_peers (url) VALUES (?)', [url]);
      peersList.value.push(url);
      showToast(`Added ${url}`, 'success');
      peerStatuses.value[url] = await checkPeer(url);
    });
  }

  const removePeer = (url: string) =>
    attempt('remove the relay', async () => {
      if (enabledPeer.value === url) {
        await setEnabled('');
      }
      await storage.run('DELETE FROM network_peers WHERE url = ?', [url]);
      peersList.value = peersList.value.filter((other) => other !== url);
      delete peersNotes.value[url];
      delete peerStatuses.value[url];
    });

  const savePeerNote = (url: string, note: string) =>
    attempt('save the note', async () => {
      await storage.run('UPDATE network_peers SET note = ? WHERE url = ?', [note, url]);
      peersNotes.value[url] = note;
    });

  attempt('load the relays', loadPeers).then(updateStatus);
  window.addEventListener('online', updateStatus);
  window.addEventListener('offline', updateStatus);
  setInterval(updateStatus, CHECK_INTERVAL);

  return {
    gun,
    networkStatus,
    peerStatuses,
    peersList,
    peersNotes,
    enabledPeer,
    addPeer,
    removePeer,
    enablePeer,
    disablePeer,
    savePeerNote,
  };
}

let instance: ReturnType<typeof createNetworkStatus> | undefined;

// Returns the instance that the whole app shares.
export function useNetworkStatus(storage: StorageService) {
  instance = instance || createNetworkStatus(storage);
  return instance;
}
