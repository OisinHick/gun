<template>
  <ion-app>
    <ion-router-outlet />
  </ion-app>
</template>

<script setup lang="ts">
import { IonApp, IonRouterOutlet } from '@ionic/vue';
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
