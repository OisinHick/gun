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

		[pageLocation.origin + '/gun', 'http://localhost:8765/gun'].forEach((url) => {
			const peer = (peers[url] = peers[url] || {});
			peer.id = peer.url = url;
			peer.retry = peer.retry || 0;
		});
		Gun.log.once(
			'AXE',
			'AXE enabled: Trying to find network via (1) local peer (2) last used peers and (3) a URL parameter.'
		);
		Gun.log.once('AXEWarn', 'Warning: AXE is in alpha, use only for testing!');
		let last = storage.peers || '';
		if (last) {
			last += ' ';
		}
		last += pageParameter('peers');

		root.on('bye', function (peer) {
			this.to.next(peer);
			// Ignore WebRTC disconnects for now.
			if (!peer.url) {
				return;
			}
			// We are offline: keep trying this peer.
			if (nav.onLine === false) {
				peer.retry = 1;
				return;
			}
			peer.retry = 0;
			if (axe.fall) {
				delete axe.fall[peer.url];
			}
			(function next() {
				// Fallback peers are not known yet.
				if (!axe.fall) {
					setTimeout(next, 9);
					return;
				}
				const fall = Object.keys(axe.fall);
				// Out of peers.
				if (!fall.length) {
					storage.peers = ''; // so that the next page load asks for a new list
					return;
				}
				const unused = fall.filter((url) => !peers[url]);
				if (unused.length) {
					mesh.hi(unused[(Math.random() * unused.length) >> 0]);
				}
			})();
		});

		// The value of a parameter in the address of the page, or ''.
		function pageParameter(name) {
			const pair = (pageLocation.search || '')
				.slice(1)
				.split('&')
				.find((part) => part.indexOf(name + '=') === 0);
			const value = (pair || '').slice(name.length + 1);
			try {
				return decodeURIComponent(value);
			} catch (error) {
				return value;
			}
		}

		// Collects the fallback peers: every url in the text.
		function found(text) {
			axe.fall = {};
			(
				(text || '').match(
					/https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,63}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)/gi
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
				pageParameter('axe') ||
					pageLocation.axe ||
					'https://raw.githubusercontent.com/wiki/amark/gun/volunteer.dht.md'
			)
				.then((response) => response.text())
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
