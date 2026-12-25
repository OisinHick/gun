// gun/lib/mix.js: Gun.state.node(node, vertex, opt) merges `node` into a copy of `vertex` with gun's
// conflict resolution and returns the copy. opt.state is the current state (default: now).
//
// Load it after gun.js.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
	Gun.state.node = function (node, vertex, opt) {
		const now = (opt && opt.state) || Gun.state();
		const merged = Object.assign({}, vertex);
		merged._ = Object.assign({}, (vertex || {})._);
		merged._['>'] = Object.assign({}, merged._['>']);
		Object.keys(node || {}).forEach((key) => {
			if (key !== '_' && wins(now, node, merged, key)) {
				Gun.state.ify(merged, key, Gun.state.is(node, key), node[key], (node._ || {})['#']);
			}
		});
		return merged;
	};
	// The rules of gun.js: values from the future wait, the newest state wins, and at the same state
	// the larger value wins.
	function wins(now, node, current, key) {
		const state = Gun.state.is(node, key);
		const currentState = Gun.state.is(current, key);
		if (state > now || state < currentState) {
			return false;
		}
		return state > currentState || JSON.stringify(node[key]) > JSON.stringify(current[key]);
	}
})();
