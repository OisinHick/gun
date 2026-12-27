# GUN on React Native

A small demo: sign up or sign in, and keep a list that is stored on the device.

**Status:** the JavaScript was bundled with Metro for React Native 0.89, and `src/gun.js` was tested in Node with stand-ins for the native modules. It has not been run on a phone or an emulator.

## Running the demo

This folder has only the JavaScript part. Make the native projects with the React Native command line, and copy the demo into them:

```bash
npx @react-native-community/cli init GunDemo
cd GunDemo
npm install gun react-native-quick-crypto react-native-nitro-modules react-native-quick-base64 \
  @react-native-async-storage/async-storage buffer text-encoding
cp -r path/to/gun/examples/react-native/{index.js,metro.config.js,src} .
npx pod-install        # iOS only
npm run ios            # or: npm run android
```

Keep the `app.json` that the command line made. The app starts without a relay; add one in `src/gun.js`.

## How it works

- `src/setup.js` is loaded first. It adds what GUN and SEA expect and React Native does not have: `Buffer`, `TextEncoder` and `TextDecoder` (from `gun/lib/mobile`), and `crypto` (from [react-native-quick-crypto](https://github.com/margelo/react-native-quick-crypto), which is native code).
- `src/gun.js` makes the database. `gun/lib/ras` stores it in `AsyncStorage`.
- `src/App.js` is the app.
- `metro.config.js` leaves out the parts of GUN's storage that are for Node.

Do not use a polyfill that passes `crypto` on to a webview, as an earlier version of this demo did: its `getRandomValues()` returns zeros and fills in the random numbers later, too late for SEA.
