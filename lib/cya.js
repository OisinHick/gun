// gun/lib/cya.js: DEPRECATED (formerly lib/bye). Lets a peer leave data with this server that is
// written when that peer disconnects. Loaded through lib/shim.js, not by lib/server.js.
//
// Load it on both sides. Client: gun.get('a').get('online').cya().put(false), or a flat object on a
// node: gun.get('a').cya().put({online: false}). The node must exist, and the data is not signed, so
// SEA refuses it in user space. The last put before the disconnect wins. Exports nothing.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
console.log('Deprecation warning: lib/cya (formerly lib/bye) is deprecated.');

Gun.on('create', function (root) {
	this.to.next(root);
	const mesh = root.opt.mesh;
	if (!mesh) {
		return;
	}
	// {dam: 'cya', cya: {soul: {key: value}}}: keep it on the peer.
	mesh.hear.cya = function (msg, peer) {
		if (Object.plain(msg.cya)) {
			peer.cya = msg.cya;
		}
	};
	// The peer disconnected: handle what it left as a message from that peer, so that the usual
	// checks (HAM, SEA) apply to it.
	root.on('bye', function (peer) {
		this.to.next(peer);
		const left = peer.cya;
		if (!left) {
			return;
		}
		peer.cya = null;
		const now = Gun.state();
		const graph = Object.create(null);
		Object.keys(left).forEach((soul) => {
			Object.keys(left[soul] || {}).forEach((key) => {
				if (key !== '_') {
					graph[soul] = Gun.state.ify(graph[soul], key, now, left[soul][key], soul);
				}
			});
		});
		mesh.hear({ put: graph }, peer);
	});
});

Gun.chain.cya = function () {
	const gun = this;
	const cya = gun.chain();
	cya.put = function (data) {
		const isNode = Object.plain(data);
		const node = isNode ? gun : gun.back();
		node.get((soul) => {
			if (!soul) {
				Gun.log('cya: this node does not exist yet, nothing was left.');
				return;
			}
			const values = isNode ? data : { [gun._.get]: data };
			gun.back(-1).on('out', { dam: 'cya', cya: { [soul]: values } });
		}, true);
		return gun;
	};
	return cya;
};
