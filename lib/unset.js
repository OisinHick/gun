// gun/lib/unset.js — Unlink a linked node.
//
// `unset(node)` removes the gun reference `node` (e.g. one received in a .map()/on callback) from this
// list: it writes `null`, GUN's delete marker, to the key that is the soul of the node. When the node is
// not loaded yet, it asks for the soul first. Returns the chain for chaining.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

const rel_ = '#'; // key of the soul in a link or in metadata
const node_ = '_'; // key of the metadata of a node or chain

Gun.chain.unset = function (node) {
	const context = (node && node[node_]) || '';
	const soul = ((context.put || '')[node_] || '')[rel_] || context.soul || context.link;
	if (soul) {
		this.put({ [soul]: null });
	} else if (Gun.is(node)) {
		// Not loaded yet: ask for the soul, as set() does.
		node.get((found) => {
			if (typeof found === 'string') {
				this.put({ [found]: null });
			}
		}, true);
	}
	return this;
};
