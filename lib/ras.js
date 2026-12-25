// React Native storage adapter: keeps GUN's Radisk files in AsyncStorage.
// DEPRECATED, but still the adapter that the React Native guide uses.
//
//   import AsyncStorage from '@react-native-async-storage/async-storage';
//   import asyncStore from 'gun/lib/ras.js';
//   const store = asyncStore({ AsyncStorage });
//   const gun = new Gun({ store, peers: [...] });
(function () {
	console.log(
		'DEPRECATED: lib/ras.js is deprecated. Still need? Submit PR to have it conform to RindexedDB, Ropfs, etc. standards.'
	);

	function Store(options) {
		options = options || {};
		const store = function () {};
		const asyncStorage = options.AsyncStorage;

		// callback(null, 1) on success, callback(null, 0) on failure.
		store.put = function (key, data, callback) {
			asyncStorage
				.setItem('' + key, data)
				.then(() => callback(null, 1))
				.then(() => console.log('ok put'))
				.catch(() => {
					console.error(`failed saving to asyncstorage`, { key, data });
					callback(null, 0);
				});
		};

		// callback(null, data), where data is null if the key does not exist, or 0 on failure.
		store.get = (key, callback) => {
			asyncStorage
				.getItem('' + key)
				.then((data) => callback(null, data))
				.then(() => console.log('ok get'))
				.catch(() => {
					console.error(`failed fetching from asyncstorage`, { key });
					callback(null, 0);
				});
		};

		return store;
	}

	module.exports = Store;
})();
