// gun/lib/open.js: loads a whole document, including everything it links to.
//
// Load it after gun.js (script tag or require). Adds gun.open(callback, options):
// callback(doc, key, state, event) runs with the full object each time it changed and then stayed
// unchanged for `wait` ms; event.off() stops all subscriptions, and so does off() on the chain.
// Every node is one object in the document, so links to the same node, also circular ones, point to
// the same object. After map(), every item is a document of its own.
//
// Options: wait (default 9), depth (maximum depth; deeper links stay links), meta (keep '_' metadata),
// off (stop after the first callback, which then waits for the linked nodes that are still on their way).
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

(function () {
	const eachInTurns = setTimeout.each; // error monitors may replace setTimeout later

	Gun.chain.open = function (callback, options) {
		const isMap = !this._.soul && !this._.has;
		const documents = Object.create(null); // chain id -> state; only one without map()
		let listener;
		// off() on a chain also cancels what was opened from it. A map has no 'off' event of its own.
		const owner = isMap
			? this.back((context) => (context.soul || context.has ? context.$ : undefined))
			: this;
		const offListener =
			owner &&
			owner._.on('off', function (msg) {
				this.to.next(msg);
				stopAll();
			});
		function stopAll() {
			if (listener) {
				listener.off();
			}
			if (offListener) {
				offListener.off();
			}
			Object.keys(documents).forEach((id) => stop(documents[id]));
		}
		if (!isMap) {
			documents[this._.id] = prepare(callback, options, isMap, stopAll);
		}
		const first = listen(this, function (data, key, context, event) {
			listener = event;
			// Without map() the data can come from the chain of the linked node.
			const id = isMap ? this._.id : Object.keys(documents)[0];
			const state = documents[id] || (documents[id] = prepare(callback, options, isMap, stopAll));
			if (!state.any) {
				return; // ended
			}
			state.at = state.at || context;
			state.key = state.key || key;
			news(state);
			if (Gun.valid(data) === true) {
				// A plain value instead of a node.
				state.doc = data;
				state.soul = undefined;
				state.unlinked = true;
				return;
			}
			const soul = (data._ || '')['#'];
			if (!state.doc || typeof state.doc !== 'object' || (state.soul && state.soul !== soul)) {
				// It was a plain value or another node before.
				state.doc = state.ids[soul] || {};
				state.unlinked = true;
			}
			if (soul) {
				state.soul = soul;
				state.ids[soul] = state.doc;
			}
			fill(state, state.doc, data, 1);
		});
		listener = first || listener;
		return this;
	};

	// The state of one document. `eve` may be given by lib/load.js, which has to stop it from outside.
	// Souls come from other peers, so the lookups have no prototype: 'constructor' is not found in them.
	function prepare(callback, options, isMap, stopAll) {
		const state = Object.assign({ doc: {}, meta: false }, options);
		state.any = callback;
		state.ids = Object.create(null); // soul -> object in the document
		state.asked = new Set(); // souls of linked nodes that have not come yet
		state.filling = 0; // nodes that are being copied, a few properties per turn
		state.eve = Object.assign(state.eve || {}, { off: stopAll, s: Object.create(null) }); // s: soul -> listener
		// Used when only one callback is wanted: the other items of a map go on.
		state.end = isMap ? () => stop(state) : stopAll;
		return state;
	}

	// End one document: no more callbacks, and no listeners on the nodes it links to.
	function stop(state) {
		clearTimeout(state.to);
		state.any = null;
		Object.keys(state.eve.s).forEach((soul) => state.eve.s[soul].off());
		state.eve.s = Object.create(null);
	}

	function news(state) {
		state.newsAt = Date.now();
		schedule(state);
	}

	// Call back when no more changes come in.
	const LINKS_WAIT = 999;
	function schedule(state) {
		clearTimeout(state.to);
		state.to = setTimeout(() => {
			const callback = state.any;
			if (!callback) {
				return;
			}
			// There is only one callback: wait for the linked nodes too (issue 1346). But a link can lead to a
			// node that nobody has, so give up when nothing at all has come for a while.
			const isLoading = state.filling || (state.asked.size && Date.now() - state.newsAt < LINKS_WAIT);
			if (state.off && isLoading) {
				schedule(state);
				return;
			}
			if (state.unlinked) {
				state.unlinked = false;
				dropUnlinked(state);
			}
			if (state.off) {
				state.end();
			}
			callback.call(state.at.$, state.doc, state.key, state, state.eve);
		}, state.wait || 9);
	}

	// Copy the properties of a node to `doc`, and open the nodes it links to.
	function fill(state, doc, data, depth) {
		const copy = (key) => {
			if (!state.any || (key === '_' && !state.meta)) {
				return;
			}
			const value = data[key];
			const old = doc[key];
			const link = Gun.valid(value);
			if (typeof link !== 'string') {
				// A plain value, not a link.
				doc[key] = value;
			} else if (state.ids[link]) {
				doc[key] = state.ids[link]; // already loaded: use the same object
			} else if (state.depth <= depth) {
				// Keep the link, so the app can load it. An object that the app put in its place stays.
				if (!old || typeof old !== 'object' || typeof Gun.valid(old) === 'string') {
					doc[key] = value;
				}
			} else {
				const linked = (state.ids[link] = doc[key] = {});
				state.asked.add(link);
				const listener = listen(state.at.$.back(-1).get(link), (linkedData) => {
					if (state.ids[link] !== linked) {
						return;
					}
					state.asked.delete(link);
					news(state);
					fill(state, linked, linkedData, depth + 1);
				});
				if (listener) {
					state.eve.s[link] = listener;
				}
			}
			if (old && typeof old === 'object' && old !== doc[key]) {
				state.unlinked = true;
			}
		};
		state.filling++;
		eachInTurns(Object.keys(data), copy, () => state.filling--);
	}

	// Stop listening to nodes that nothing in the document links to any more.
	function dropUnlinked(state) {
		const found = new Set();
		const queue = [state.doc];
		while (queue.length) {
			const value = queue.pop();
			if (value && typeof value === 'object' && !found.has(value)) {
				found.add(value);
				Object.keys(value).forEach((key) => queue.push(value[key]));
			}
		}
		Object.keys(state.ids).forEach((soul) => {
			if (found.has(state.ids[soul])) {
				return;
			}
			delete state.ids[soul];
			state.asked.delete(soul);
			if (state.eve.s[soul]) {
				state.eve.s[soul].off();
				delete state.eve.s[soul];
			}
		});
	}

	// Like chain.on(callback), but returns the listener, which on() only gives with the first data.
	function listen(chain, callback) {
		const before = Object.assign({}, chain._.any);
		chain.on(callback);
		const listeners = chain._.any || {};
		return listeners[Object.keys(listeners).find((id) => listeners[id] !== before[id])];
	}
})();
