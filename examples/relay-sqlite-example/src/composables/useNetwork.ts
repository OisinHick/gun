import { ref } from 'vue';
import type { IGunInstance } from 'gun';

// State shared by every user of this module
const isOnline = ref(navigator.onLine);
const peersConnected = ref(false);
const checkInterval = 60000; // check every 60 seconds

// Set once the shared instance exists
let currentGunInstance: IGunInstance<any> | null = null;
let instance: ReturnType<typeof createNetwork> | null = null;

function createNetwork(gunInstance: IGunInstance<any>) {
  // Does GUN have an open connection to one of its peers?
  function hasOpenPeer(): boolean {
    const peers: Record<string, any> = (gunInstance as any).back('opt.peers') || {};
    return Object.values(peers).some((peer) => peer?.wire?.readyState === WebSocket.OPEN);
  }

  // Check the peers, up to 5 times with a second in between: connecting takes a moment.
  async function checkPeers(): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (hasOpenPeer()) {
        peersConnected.value = true;
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return false;
  }

  async function updateNetworkStatus() {
    isOnline.value = navigator.onLine;
    peersConnected.value = await checkPeers();
  }

  function handleOffline() {
    isOnline.value = false;
    peersConnected.value = false;
  }

  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', handleOffline);
  const intervalId = window.setInterval(updateNetworkStatus, checkInterval);
  updateNetworkStatus();

  function stop() {
    clearInterval(intervalId);
    window.removeEventListener('online', updateNetworkStatus);
    window.removeEventListener('offline', handleOffline);
  }

  return { isOnline, peersConnected, updateNetworkStatus, checkPeers, stop };
}

// Returns the shared instance. Another GUN instance replaces it.
export function useNetwork(gunInstance: IGunInstance<any>) {
  if (!instance || currentGunInstance !== gunInstance) {
    cleanupNetwork();
    currentGunInstance = gunInstance;
    instance = createNetwork(gunInstance);
  }
  return instance;
}

// Remove the timer and the listeners (for tests, or when the app unmounts)
export function cleanupNetwork() {
  instance?.stop();
  instance = null;
  currentGunInstance = null;
}
