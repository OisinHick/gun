<template>
  <ion-app>




    <ion-router-outlet  />


 
  </ion-app>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { IonApp, IonRouterOutlet } from '@ionic/vue';



function setupNetworkListener() {
  let debounceTimer: NodeJS.Timeout;
  window.addEventListener('online', async () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
    
    
  
    }, 500); 
  });

}






// Keep the original console.warn
 const originalConsoleWarn = console.warn;


function filterGunWarnings(...args: any[]) {
  const message = args[0]?.toString() || '';
  if (message.includes('Deprecated internal utility will break in next version')) {
    return; // ignore warnings from GUN
  }
  originalConsoleWarn.apply(console, args); 
}





onMounted(async () => {
   console.warn = filterGunWarnings;
   await setupNetworkListener(); 

});

onUnmounted(() => {
   window.removeEventListener('online', () => {});
   window.removeEventListener('offline', () => {});
});


</script>

<style scoped>


/* Scrollbar (hidden) */
::-webkit-scrollbar {
  width: 0px; /* width */
  background-color: transparent; /* transparent background */
}

/* Scrollbar thumb */
::-webkit-scrollbar-thumb {
  background-color: transparent; /* transparent thumb */
  border-radius: 4px; /* rounded corners */
}

/* Scrollbar track */
::-webkit-scrollbar-track {
  background-color: transparent; /* transparent track */
}


.ion-page,
ion-content {
  background: transparent !important;
  --background: transparent !important;
}

html,
body,
#app {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  /* touch-action: none;
  touch-action: pan-x pan-y;
  user-select: none;
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none; */
  background-color: transparent;
  overflow: hidden;
}


body {
  font-family:
    Inter,
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    Roboto,
    Oxygen,
    Ubuntu,
    Cantarell,
    'Fira Sans',
    'Droid Sans',
    'Helvetica Neue',
    sans-serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
</style>