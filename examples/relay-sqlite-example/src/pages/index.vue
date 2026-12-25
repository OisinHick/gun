<script setup lang="ts">
import { IonPage, IonHeader, IonToolbar, IonButtons, IonBackButton, IonTitle, IonContent } from '@ionic/vue';
import RelayMode from '@/components/RelayMode.vue';
</script>

<template>
  <ion-page>
    <ion-header :translucent="true" collapse="fade">
      <ion-toolbar class="liquid-toolbar">
        <ion-buttons slot="start">
          <ion-back-button text="Discover" color="dark"></ion-back-button>
        </ion-buttons>
        <ion-title>Network Status</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content :fullscreen="true" :scroll-y="false">
      <RelayMode />
    </ion-content>
  </ion-page>
</template>

<style scoped>
.liquid-toolbar {
  --border-color: transparent;
}
</style>
