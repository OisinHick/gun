import { ref, watch } from 'vue';
import { useToast } from '@/composables/useToast';
import { useNetwork } from '@/composables/useNetwork';
import StorageService from '@/services/storageService';
import Gun from 'gun';
import 'gun/sea';

// State shared by every user of this module
const networkStatus = ref<'online' | 'offline'>('online');
const peersStatus = ref<'connected' | 'disconnected'>('disconnected');
const currentMode = ref<'direct' | 'relay'>('direct');
const peerStatuses = ref<Record<string, 'connected' | 'disconnected'>>({});

// Set once the shared instance exists
let initialized = false;
let instance: ReturnType<typeof createNetworkStatus> | null = null;

function createNetworkStatus(storageService: StorageService) {
 
  const { showToast } = useToast();
  const peersNotes = ref<Record<string, string>>({});

  const peersList = ref<string[]>([
    'https://peer.wallie.io/gun',
    'https://gun.defucc.me/gun',
    'https://talkflow.team/gun',
    'https://gun-manhattan.herokuapp.com/gun',
    'https://gundb-relay-mlccl.ondigitalocean.app/gun',
  
   
  ]);

  const enabledPeer = ref<string>(peersList.value[0]);

  const gun = Gun({
    peers: [enabledPeer.value],
    radisk: true,
    localStorage: false,
    gunSQLiteAdapter: {
      key: 'gundb',
    },
  });
  const { isOnline, peersConnected, updateNetworkStatus, checkPeers } = useNetwork(gun);

  // Make sure that storageService is initialized
  async function ensureStorageReady() {
    try {
      if (!storageService.db || !(await storageService.db.isDBOpen())) {
        console.log('[useNetworkStatus] Initializing StorageService database...');
        await storageService.initializeDatabase();
        if (!storageService.db) {
          throw new Error('StorageService 初始化后仍无数据库连接');
        }
        console.log('[useNetworkStatus] StorageService database initialized');
      }
    } catch (err) {
      console.error('[useNetworkStatus] Failed to initialize StorageService:', err);
      showToast('数据库初始化失败，请重试', 'error');
      throw err;
    }
  }

  // Save enabledPeer to SQLite
  async function saveEnabledPeer() {
    try {
      await ensureStorageReady();
      await storageService.run('UPDATE network_peers SET is_enabled = 0');
      if (enabledPeer.value) {
        await storageService.run(
          'INSERT OR REPLACE INTO network_peers (url, is_enabled, note) VALUES (?, ?, ?)',
          [enabledPeer.value, 1, peersNotes.value[enabledPeer.value] || '']
        );
      }
      console.log(`Enabled peer saved: ${enabledPeer.value}`);
    } catch (err) {
      console.error('[useNetworkStatus] Failed to save enabled peer:', err);
      showToast('无法保存启用节点', 'error');
    }
  }

  // Save the note of a peer
  async function savePeerNote(peer: string, note: string) {
    try {
      await ensureStorageReady();
      await storageService.run(
        'UPDATE network_peers SET note = ? WHERE url = ?',
        [note, peer]
      );
      peersNotes.value[peer] = note;
      console.log(`Peer note saved: ${peer} -> ${note}`);
    } catch (err) {
      console.error('[useNetworkStatus] Failed to save peer note:', err);
      showToast('无法保存节点备注', 'error');
    }
  }

  // Load the peers and their notes from SQLite
  async function loadPeers() {
    try {
        await ensureStorageReady();
        const result = await storageService.query('SELECT url, is_enabled, note FROM network_peers');
        const peers = result.values || [];

        if (peers.length === 0) {
            // The table is empty: insert the default peers
            console.log('[useNetworkStatus] network_peers 表为空，插入预设节点');
            for (const peerUrl of peersList.value) {
                await storageService.run(
                    'INSERT OR IGNORE INTO network_peers (url, is_enabled, note) VALUES (?, ?, ?)',
                    [peerUrl, 0, '']
                );
            }
            // Query again to make sure that they were inserted
            const newResult = await storageService.query('SELECT url, is_enabled, note FROM network_peers');
            peersList.value = newResult.values.map((peer: { url: string }) => peer.url);
        } else {
            // Use the peers from SQLite
            peersList.value = peers.map((peer: { url: string }) => peer.url);
        }

        // Load the notes
        peersNotes.value = peers.reduce((acc: Record<string, string>, peer: { url: string; note: string }) => {
            acc[peer.url] = peer.note || '';
            return acc;
        }, {});

        // Choose the enabled peer
        const enabled = peers.find((peer: { is_enabled: number }) => peer.is_enabled === 1);
        if (enabled && peersList.value.includes(enabled.url)) {
            enabledPeer.value = enabled.url;
        } else if (peersList.value.length > 0) {
            enabledPeer.value = peersList.value[0];
            await saveEnabledPeer();
        }

        // Apply to GUN
        gun.opt({ peers: peersList.value });
        console.log('[useNetworkStatus] Gun 配置节点:', peersList.value);
    } catch (err) {
        console.error('[useNetworkStatus] 加载节点失败:', err);
        showToast('无法加载节点列表', 'error');
    }
}
  // Update the network and peer status
  async function updateStatus() {
    networkStatus.value = isOnline.value ? 'online' : 'offline';
    peersStatus.value = peersConnected.value ? 'connected' : 'disconnected';
    currentMode.value = peersConnected.value && enabledPeer.value ? 'relay' : 'direct';
    await updatePeerStatuses();
  }

  // Check one peer (for display)
  async function checkPeerStatus(peer: string): Promise<'connected' | 'disconnected'> {
    return new Promise((resolve) => {
      const tempGun = Gun({ peers: [peer] });
      let connected = false;
      tempGun.on('hi', () => {
        connected = true;
        resolve('connected');
      });
      setTimeout(() => {
        if (!connected) resolve('disconnected');
      }, 5000);
    });
  }

  // Check all peers (for display)
  async function updatePeerStatuses() {
    for (const peer of peersList.value) {
      const status = await checkPeerStatus(peer);
      peerStatuses.value[peer] = status;
    }
  }

  // The user enables a peer
  async function enablePeer(peer: string) {
    if (!peersList.value.includes(peer)) {
      showToast(`节点 ${peer} 不在列表中`, 'warning');
      return;
    }
    if (enabledPeer.value === peer) {
      showToast(`${peer} 已是启用状态`, 'info');
      return;
    }

    enabledPeer.value = peer;
    await saveEnabledPeer();
    gun.opt({ peers: peersList.value, priorityPeer: peer });
    showToast(`启用节点: ${peer}`, 'success');

    const connected = await checkPeers();
    if (!connected) {
      showToast(`无法连接到 ${peer}，将回退到其他节点`, 'warning');
    }
    await updateStatus();
  }

  // The user disables the enabled peer
  async function disablePeer() {
    if (!enabledPeer.value) {
      showToast('无启用的节点', 'info');
      return;
    }
    const oldPeer = enabledPeer.value;
    enabledPeer.value = peersList.value.length > 1 ? peersList.value.find(p => p !== oldPeer) || '' : '';
    await saveEnabledPeer();
    gun.opt({ peers: peersList.value });
    showToast(`禁用节点: ${oldPeer}`, 'success');
    await updateStatus();
  }

  // Add a peer (any input is accepted)
  async function addPeer(url: string) {
    if (!url) {
        showToast('请输入节点地址', 'warning');
        return;
    }
    const trimmedUrl = url.trim();
    if (peersList.value.includes(trimmedUrl)) {
        showToast('该节点已存在', 'warning');
        return;
    }
    try {
        await ensureStorageReady();
        console.log('[useNetworkStatus] 添加节点:', trimmedUrl);
        await storageService.run(
            'INSERT INTO network_peers (url, is_enabled, note) VALUES (?, ?, ?)',
            [trimmedUrl, 0, '']
        );

        // Query the network_peers table again, to stay consistent with it
        const result = await storageService.query('SELECT url FROM network_peers');
        peersList.value = result.values.map((peer: { url: string }) => peer.url);
        console.log('[useNetworkStatus] 更新 peersList:', peersList.value);

        gun.opt({ peers: peersList.value });
        showToast(`节点已添加: ${trimmedUrl}`, 'success');
        await updatePeerStatuses();
    } catch (err: any) {
        console.error('[useNetworkStatus] Failed to add peer:', err);
        showToast(`添加节点失败: ${err.message || '未知错误'}`, 'error');
    }
}

  // Remove a peer
  async function removePeer(peer: string) {
    try {
      await ensureStorageReady();
      if (enabledPeer.value === peer) {
        await disablePeer();
      }
      await storageService.run('DELETE FROM network_peers WHERE url = ?', [peer]);
      peersList.value = peersList.value.filter(p => p !== peer);
      delete peerStatuses.value[peer];
      gun.opt({ peers: peersList.value });
      showToast(`删除节点 ${peer}`, 'success');
      await updatePeerStatuses();
    } catch (err) {
      console.error('[useNetworkStatus] Failed to remove peer:', err);
      showToast('删除节点失败', 'error');
    }
  }

  // React to going online or offline
  function handleOnline() {
    updateNetworkStatus();
    updateStatus();
  }

  function handleOffline() {
    updateNetworkStatus();
    updateStatus();
  }

  // Set up, runs only once
  if (!initialized) {
    initialized = true;
    loadPeers();
    updateStatus();

    // Listen for network events
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Watch peersList and enabledPeer
    watch(peersList, () => {
      updatePeerStatuses();
    });
    watch(enabledPeer, () => {
      saveEnabledPeer();
      updateStatus();
    });
  }

  return {
    networkStatus,
    peersStatus,
    currentMode,
    peerStatuses,
    peersList,
    enabledPeer,
    addPeer,
    removePeer,
    enablePeer,
    disablePeer,
    updateStatus,
    peersNotes,
    savePeerNote,
  };
}

// Returns the shared instance
export function useNetworkStatus(storageService: StorageService) {
  if (!instance) {
    instance = createNetworkStatus(storageService);
  }
  return instance;
}
