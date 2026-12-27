// gun/lib/later.js — Delayed subscription open.
//
// gun.get('chat').later(cb, 5) waits 5 seconds, then opens the subscription
// and hands `cb` the data, or waits for it if there is none yet. Returns the same gun chain for chaining.
// Loads the `open` plugin first if it isn't already present, and stops after the first callback.
var Gun = Gun || require('../gun');
if (!Gun.chain.open) {
	require('./open');
}

// callback receives the data after `delay` seconds.
Gun.chain.later = function (callback, delay) {
	const gun = this;
	delay = delay * 1000; // seconds to milliseconds
	setTimeout(() => {
		gun.open(callback, { off: true });
	}, delay);
	return gun;
};
