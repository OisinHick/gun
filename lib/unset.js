// gun/lib/unset.js — Unlink a linked node.
//
// `unset(node)` inspects a gun reference `node` (e.g. one received in a
// .map()/on callback): if its meta chain node._.put._['#'] holds a link
// target (a soul/id), it writes `null` to that key on the current gun —
// Gun's delete marker — removing the link. Returns the chain for chaining.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

const rel_ = '#'; // key of the soul in a link or in metadata
const node_ = '_'; // key of the metadata of a node or chain

Gun.chain.unset = function (node) {
	if (
		this &&
		node &&
		node[node_] &&
		node[node_].put &&
		node[node_].put[node_] &&
		node[node_].put[node_][rel_]
	) {
		this.put({ [node[node_].put[node_][rel_]]: null });
	}
	return this;
};
