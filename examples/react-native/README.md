# GUN on React Native

A small demo: sign up or sign in, and keep a list that is stored on the device. It is made for React Native 0.57 and GUN 0.9 (see `package.json`).

## Running the demo

1. Run `yarn install` in this folder (`examples/react-native`).
2. Run the demo with `react-native run-ios` or `react-native run-android`.

## Debugging

We recommend [react-native-debugger](https://github.com/jhen0409/react-native-debugger), but Chrome's debugger works as well:

- iOS: `cmd+D`, then `Debug JS Remotely`
- Android: `cmd+M`, then `Debug JS Remotely`

The console then has two globals: `gun` is the root of the database, and `user` is the GUN user.

## How it works

React Native has no `crypto` module, which SEA needs. The demo opens a hidden webview (a browser inside the app) and passes the crypto calls of `sea.js` on to it. That is what `src/webview-crypto` does. It is a changed copy of [webview-crypto](https://github.com/saulshanabrook/webview-crypto).

`src/extensions/asyncStorageAdapter.js` saves the data in React Native's `AsyncStorage`.
