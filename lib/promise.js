// gun/lib/promise.js: promises for parts of a gun chain, v1.1.
//
// Load it after gun.js (script tag or require). A chain cannot be the result of a promise itself, so
// the results wrap it: {ref: chain, data, key} for reads and {ref: chain, ack} for writes.
// A write that fails is not a rejection: it resolves with ack.err set and ack.ok -1. A write that
// nobody acknowledges (no storage and no peers) stays pending.
//
// Author: Jachen Duschletta, 2019. MIT license.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

(function () {
	// gun.get('a').promOnce() resolves with one {ref, data, key}.
	// gun.get('a').map().promOnce(limit) resolves with a list of them, one for each item that arrives
	// within `limit` milliseconds. The default of 100 is enough for about 2000 nodes.
	Gun.chain.promOnce = function (limit, opt) {
		const gun = this;
		// Only the chains made by map() have `subs`.
		const isMap = !!gun._.subs;
		return new Promise((resolve) => {
			const results = [];
			gun.once(function (data, key) {
				const result = { ref: this, data, key };
				if (isMap) {
					results.push(result);
				} else {
					resolve(result);
				}
			}, opt);
			if (isMap) {
				setTimeout(() => resolve(results), limit || 100);
			}
		});
	};

	// Like gun.put(item). `ref` is this chain.
	Gun.chain.promPut = function (item, opt) {
		return write((done) => this.put(item, done, opt));
	};

	// Like gun.set(item). `ref` is the chain of the new item.
	Gun.chain.promSet = function (item, opt) {
		if (!Gun.is(item)) {
			return write((done) => this.set(item, done, opt));
		}
		// gun.set() does not report back for a chain, so link it here.
		return write((done) => {
			item.get((soul) => {
				if (typeof soul === 'string') {
					this.put({ [soul]: { '#': soul } }, done, opt);
				} else {
					done({ err: 'Only a node can be linked!' });
				}
			}, true);
			return item;
		});
	};

	// Like gun.on(callback). Resolves with the data when it arrives for the first time.
	Gun.chain.promOn = function (callback, opt) {
		return new Promise((resolve) => {
			this.on((data, key) => {
				callback(data, key);
				resolve(data);
			}, opt);
		});
	};

	// Run a put or set, and resolve with the chain it returns and its first acknowledgment.
	function write(start) {
		return new Promise((resolve) => {
			const ref = start((ack) => {
				if (ack.err) {
					console.log(ack.err);
					ack.ok = -1;
				}
				// An invalid value fails before start() has returned the chain.
				Promise.resolve().then(() => resolve({ ref, ack }));
			});
		});
	}
})();
