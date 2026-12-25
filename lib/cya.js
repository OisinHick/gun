// gun/lib/cya.js: DEPRECATED (formerly lib/bye). Lets a peer leave data with this server that is
// written when that peer disconnects. Loaded through lib/shim.js, not by lib/server.js.
//
// Adds the mesh message handler `cya` and gun.get(..).cya().put(data). Exports nothing.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
console.log('Deprecation warning: lib/cya (formerly lib/bye) is deprecated.');

Gun.on('create', function (root) {
	this.to.next(root);
	const mesh = root.opt.mesh;
	if (!mesh) {
		return;
	}
	// A peer sent its leaving message: keep it on the peer.
	mesh.hear.cya = function (msg, peer) {
		if (!msg || !Object.plain(msg.cya)) {
			return;
		}
		peer.cya = msg.cya;
	};
	// The peer disconnected: write what it left.
	root.on('bye', function (peer) {
		this.to.next(peer);
		if (!peer.cya) {
			return;
		}
		root.on('in', { put: peer.cya });
		peer.cya = null;
	});
});

// Client side: gun.get('a').get('b').cya().put(data) sends the data to the peers.
Gun.chain.cya = function () {
	const gun = this;
	const cya = gun.chain();
	const root = gun.back(-1);
	cya.put = function (data) {
		// Wrap the data in one object per key on the way up to the root.
		gun.back((context) => {
			if (!context.get) {
				return;
			}
			const child = data;
			data = {};
			data[context.get] = child;
		});
		root.on('out', { cya: data });
		return gun;
	};
	return cya;
};
