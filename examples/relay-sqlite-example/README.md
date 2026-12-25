# gun-relay-sqlite

A relay manager for GUN on iOS and Android, made with Capacitor, Ionic and Vue. The list of relays, their notes and the chosen relay are kept in SQLite.

`src/composables/GunStorageAdapter.ts` is an adapter that saves GUN's own data in the same database. The app does not use it yet: it needs `gun-flint`, which was made for GUN 0.8.

## Build

```bash
yarn install
yarn build
npx cap add ios # or android, only the first time
npx cap sync
npx cap open ios # or android
```

With npm, use `npm install --legacy-peer-deps`, because of `gun-flint`.

## Run in the browser

```bash
yarn dev
```

On the first start the only relay is `http://localhost:8765/gun`, which is what `npm start` in the root folder of GUN runs. Add others in the app.

## Preview

![relayios](https://github.com/user-attachments/assets/258050f2-328c-42f8-a8b0-0ab24efa9acf)
