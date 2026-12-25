
import { ref } from 'vue';
import Gun, { IGunInstance } from 'gun';

// State shared by every user of this module
const isOnline = ref(navigator.onLine);
const peersConnected = ref(false);
const checkInterval = 60000; // check every 60 seconds

// Set once the shared instance exists
let initialized = false;
let intervalId: number | null = null;
let currentGunInstance: IGunInstance<any> | null = null;
let instance: ReturnType<typeof createNetwork> | null = null;

function createNetwork(gunInstance: IGunInstance<any>) {
  // Check the GUN peers, retrying until one answers
  async function checkPeers(): Promise<boolean> {
    const maxAttempts = 3; 
    let attempt = 0;
    const retryDelay = 1000; // wait 1 second between attempts

    while (attempt < maxAttempts) {
      attempt++;
      const result = await new Promise<boolean>((resolve) => {
        let alive = false;
        const off = gunInstance.get('~public').once((data) => {
          alive = true;
          off.off();
          resolve(true);
        });
        setTimeout(() => {
          if (!alive) {
            resolve(false);
          }
        }, 5000); // 5 second timeout
      });

      if (result) {
        peersConnected.value = true;
        return true;
      } else {
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }
    return false; // never reached, because maxAttempts is Infinity
  }

  async function updateNetworkStatus() {
    isOnline.value = navigator.onLine;
    peersConnected.value = await checkPeers();
  }

  function handleOnline() {
    updateNetworkStatus();
  }

  function handleOffline() {
    isOnline.value = false;
    peersConnected.value = false;
  }

  function startChecking() {
    updateNetworkStatus();
    intervalId = window.setInterval(updateNetworkStatus, checkInterval);
  }

  function stopChecking() {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  // Set up the shared instance
  if (!initialized || currentGunInstance !== gunInstance) {
    if (initialized && currentGunInstance !== gunInstance) {
      // The Gun instance changed: remove the old listeners and timer
      stopChecking();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    }

    initialized = true;
    currentGunInstance = gunInstance;

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    startChecking();
  }

  return {
    isOnline,
    peersConnected,
    updateNetworkStatus,
    checkPeers,
  };
}

// Returns the shared instance
export function useNetwork(gunInstance: IGunInstance<any>) {
  if (!instance || currentGunInstance !== gunInstance) {
    instance = createNetwork(gunInstance);
  }
  return instance;
}

// Clean up (optional; for tests, or when the app unmounts)
export function cleanupNetwork() {
  if (instance) {
    window.removeEventListener('online', instance.updateNetworkStatus);
    window.removeEventListener('offline', instance.updateNetworkStatus);
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    instance = null;
    initialized = false;
    currentGunInstance = null;
  }
}