# gun-relay-sqlite

A relay manager for GUN on iOS and Android, made with Capacitor, Ionic and Vue. The list of relays, their notes and the chosen relay are kept in SQLite.

GUN keeps its own data in the same database: `src/services/gunStore.ts` is the small adapter for that, which you can copy to another app. `src/composables/useNetworkStatus.ts` makes the GUN instance and connects it to the chosen relay.

## Run in the browser

```bash
npm install
npm run dev
```

On the first start the only relay is `http://localhost:8765/gun`, which is what `npm start` in the root folder of GUN runs. Add others in the app.

## Build for a phone

```bash
npx cap add android       # or ios, only the first time
npm run android:start     # or ios:start: builds the app and opens the native project
```

## Preview

![relayios](https://github.com/user-attachments/assets/258050f2-328c-42f8-a8b0-0ab24efa9acf)
