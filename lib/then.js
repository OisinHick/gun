// gun/lib/then.js — Promise wrappers for the gun chain API.
//
// Adds two methods to every gun chain, both settling on the first data
// received via gun.once():
//   .promise(callback) — resolves with {put, get, gun}, then calls callback with it
//   .then(callback)    — resolves with the received data, then calls callback (if any)
// Note: a Promise resolves with a single value, so in .then() the `key`
// argument from gun.once() is dropped — callbacks receive data only.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

// Resolves with {put: data, get: key, gun: chain}, passed through callback if given.
Gun.chain.promise = function (callback) {
	const gun = this;
	callback =
		callback ||
		function (result) {
			return result;
		};
	return new Promise((resolve) => {
		gun.once(function (data, key) {
			// `this` is the chain the data came from.
			resolve({ put: data, get: key, gun: this });
		});
	}).then(callback);
};

// Returns a promise that resolves with the first data received via
// gun.once() (the `key` is not carried — promises resolve with a single
// value). Chains callback via .then when given, otherwise returns the raw promise.
Gun.chain.then = function (callback) {
	const gun = this;
	const promise = new Promise((resolve) => {
		gun.once((data) => {
			resolve(data);
		});
	});
	return callback ? promise.then(callback) : promise;
};
