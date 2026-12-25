// gun/lib/erase.js: removes properties from memory when null is written to them.
//
// Load it after gun.js with a <script> tag; exports nothing. It needs the old helper Gun.graph, which
// gun.js only adds in browsers.
// BUG: it expects msg.put to be a graph {soul: node}, but current gun.js emits 'put' for one property
// at a time ({'#', '.', ':', '>'}), so nothing is ever erased.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

Gun.on('opt', function (root) {
	this.to.next(root);
	if (root.once) {
		return;
	}
	root.on('put', function (msg) {
		Gun.graph.is(msg.put, null, (value, key, node, soul) => {
			if (value !== null) {
				return;
			}
			// TODO: use `.off()` instead?
			// Delete the value and its state, first in the graph, then in the chain's cache.
			let candidate = root.graph[soul];
			if (candidate) {
				delete candidate[key];
			}
			candidate = candidate && candidate._ && candidate._['>'];
			if (candidate) {
				delete candidate[key];
			}
			candidate = root.next;
			if (candidate && (candidate = candidate[soul]) && (candidate = candidate.put)) {
				delete candidate[key];
				candidate = candidate._ && candidate._['>'];
				if (candidate) {
					delete candidate[key];
				}
			}
		});
		this.to.next(msg);
	});
});
