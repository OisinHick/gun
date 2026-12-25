// gun/axe.js: AXE, automatic peer discovery and routing.
//
// Load it after gun.js with a <script> tag, or require it. In Node it only loads lib/axe.js (the
// relay logic). In browsers it connects to a peer on the page's own origin and on localhost, and
// collects fallback peers: from localStorage and the page's ?peers= parameter, or else from a public
// list (?axe=url overrides its address). When a peer disconnects, a random fallback is tried.
// Exports / sets window.AXE. opt.axe = false turns it off.
(function () {
	const scope = setTimeout || {};
	if (typeof window !== 'undefined') {
		scope.window = window;
	}
	const AXE = (scope.window || '').AXE || function () {};
	if ((AXE.window = scope.window)) {
		AXE.window.AXE = AXE;
	}

	const Gun = (AXE.window || '').GUN || require('./gun');
	(Gun.AXE = AXE).GUN = AXE.Gun = Gun;

	if (!Gun.window) {
		require('./lib/axe');
	}

	Gun.on('opt', function (root) {
		start(root);
		this.to.next(root);
	});

	// Browser part; runs once per root.
	function start(root) {
		let url;

		if (root.axe) {
			return;
		}
		const opt = root.opt;
		const peers = opt.peers;
		if (opt.axe === false) {
			return;
		}
		// In Node, lib/axe.js does the work.
		if (!Gun.window) {
			return;
		}
		const win = Gun.window;
		const storage = win.localStorage || opt.localStorage || {};
		const pageLocation = win.location || opt.location || {};
		const nav = win.navigator || opt.navigator || {};
		const axe = (root.axe = {});
		const mesh = (opt.mesh = opt.mesh || Gun.Mesh(root));

		let peer = (peers[(url = pageLocation.origin + '/gun')] = peers[url] || {});
		peer.id = peer.url = url;
		peer.retry = peer.retry || 0;
		peer = peers[(url = 'http://localhost:8765/gun')] = peers[url] || {};
		peer.id = peer.url = url;
		peer.retry = peer.retry || 0;
		Gun.log.once(
			'AXE',
			'AXE enabled: Trying to find network via (1) local peer (2) last used peers (3) a URL parameter, and last (4) hard coded peers.'
		);
		Gun.log.once('AXEWarn', 'Warning: AXE is in alpha, use only for testing!');
		let last = storage.peers || '';
		if (last) {
			last += ' ';
		}
		last += ((pageLocation.search || '').split('peers=')[1] || '').split('&')[0];

		root.on('bye', function (peer) {
			this.to.next(peer);
			// Ignore WebRTC disconnects for now.
			if (!peer.url) {
				return;
			}
			if (nav.onLine === false) {
				peer.retry = 1;
			} else {
				peer.retry = 0;
			}
			if (peer.retry) {
				return;
			}
			if (axe.fall) {
				delete axe.fall[peer.url || peer.id];
			}
			(function next() {
				// Fallback peers are not known yet.
				if (!axe.fall) {
					setTimeout(next, 9);
					return;
				}
				const fall = Object.keys(axe.fall || '');
				let chosen = fall[(Math.random() * fall.length) >> 0];
				// Out of peers.
				if (!fall.length) {
					storage.peers = '';
					chosen = 'https://gunjs.herokuapp.com/gun';
				}
				// Already in use.
				if (peers[chosen]) {
					next();
					return;
				}
				mesh.hi(chosen);
			})();
		});

		root.on('hi', function (peer) {
			this.to.next(peer);
		});

		// Collects the fallback peers: every url in the text.
		function found(text) {
			axe.fall = {};
			(
				(text || '').match(
					/https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)/gi
				) || []
			).forEach((url) => {
				axe.fall[url] = { url, id: url, retry: 0 };
			});
		}

		if (last) {
			found(last);
			return;
		}
		try {
			fetch(
				((pageLocation.search || '').split('axe=')[1] || '').split('&')[0] ||
					pageLocation.axe ||
					'https://raw.githubusercontent.com/wiki/amark/gun/volunteer.dht.md'
			)
				.then((response) => {
					return response.text();
				})
				.then((text) => {
					found((storage.peers = text));
				})
				.catch(() => {
					found(); // no list
				});
		} catch (error) {
			found();
		}
	}

	try {
		if (typeof module !== 'undefined') {
			module.exports = AXE;
		}
	} catch (error) {}
})();
