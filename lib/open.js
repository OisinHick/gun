// gun/lib/open.js: loads a whole document, including everything it links to.
//
// Load it after gun.js (script tag or require). Adds gun.open(callback, opt):
// callback(doc, key, opt, event) runs with the full object each time it changed and then stayed
// unchanged for opt.wait ms (default 9); event.off() stops all subscriptions. Circular links
// point to the same in-memory object.
// Options: wait, depth (maximum depth; deeper links stay links), meta (keep '_' metadata),
// off (stop after the first callback). `opt` also holds the state shared by the recursion:
// doc, ids (soul -> object), any (the callback), eve, at (first context), key, to (timer).
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
var eachInTurns = setTimeout.each; // error monitors may replace setTimeout later

// Recursive: `parent` and `depth` are only passed by the function itself. `parent` is the object to
// fill at this level.
Gun.chain.open = function (callback, options, parent, depth) {
	depth = depth || 1;
	// After map() every item is a document of its own, with its own state.
	const items = !parent && !this._.soul && !this._.has && {};
	const only = !items && prepare(options || {}, callback);
	return this.on(function (data, key, context, event) {
		const id = this._.id;
		const opt = only || items[id] || (items[id] = prepare(Object.assign({}, options), callback));
		// Wait until no more changes come in.
		clearTimeout(opt.to);
		opt.to = setTimeout(() => {
			if (!opt.any) {
				return;
			}
			opt.any.call(opt.at.$, opt.doc, opt.key, opt, opt.eve);
			if (opt.off) {
				opt.eve.off();
				opt.any = null;
			}
		}, opt.wait || 9);
		opt.at = opt.at || context; // the first context found, i.e. the top level
		opt.key = opt.key || key;
		opt.eve.s[this._.id] = event;
		if (Gun.valid(data) === true) {
			// A plain value instead of a node. Below the top level, the level above has already stored it.
			if (!parent) {
				opt.doc = data;
			}
			return;
		}
		const chain = this;
		eachInTurns(Object.keys(data), (key) => {
			if (key === '_' && !opt.meta) {
				return;
			}
			const value = data[key];
			// At the top level there is no parent yet.
			const doc = parent || opt.doc;
			if (!doc) {
				return;
			}
			const link = Gun.valid(value);
			if (typeof link !== 'string') {
				// A plain value, not a link.
				doc[key] = value;
				return;
			}
			if (opt.ids[link]) {
				doc[key] = opt.ids[link]; // already loaded: use the same object
				return;
			}
			if (opt.depth <= depth) {
				doc[key] = doc[key] || value; // keep the link, so the app can load it
				return;
			}
			chain.get(key).open(opt.any, opt, (opt.ids[link] = doc[key] = {}), depth + 1);
		});
	});
};

// Fill in the state that the recursion shares.
function prepare(opt, callback) {
	opt.doc = opt.doc || {};
	opt.ids = opt.ids || {};
	opt.any = opt.any || callback;
	opt.meta = opt.meta || false;
	opt.eve = opt.eve || {
		off: function () {
			// Unsubscribe at every level.
			Object.keys(opt.eve.s).forEach((id) => {
				const event = opt.eve.s[id];
				if (event) {
					event.off();
				}
			});
			opt.eve.s = {};
		},
		s: {}
	};
	return opt;
}
