// gun/lib/shim.js: method names in the style of other realtime databases.
//
// Load it after gun.js (script tag or require); it loads lib/open.js and lib/cya.js if needed.
//   gun.on('value', callback, opt)   same as gun.open()
//   gun.onDisconnect                 same as gun.bye() from lib/cya.js
//   gun.connected(callback)          callback(true, peer) / callback(false, peer) as peers come and go
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

if (!Gun.chain.open) {
	require('./open');
}

var _on = Gun.chain.on;
// Wraps gun.on(): everything except 'value' goes to the original.
Gun.chain.on = function (eventName, callback, opt) {
	if (eventName === 'value') {
		return this.open(callback, opt);
	}
	return _on.call(this, eventName, callback, opt);
};

if (!Gun.chain.cya) {
	require('./cya');
}
Gun.chain.onDisconnect = Gun.chain.bye;
// Repeated 'bye' events of the same peer are reported once. Returns the chain.
Gun.chain.connected = function (callback) {
	let last;
	const root = this.back(-1);
	root.on('hi', (peer) => {
		if (!callback) {
			return;
		}
		callback((last = true), peer);
	});
	root.on('bye', (peer) => {
		if (!callback || last === peer) {
			return;
		}
		callback(false, (last = peer));
	});
	return this;
};
