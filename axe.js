// gun/axe.js: AXE, automatic peer discovery and routing.
//
// Load it after gun.js with a <script> tag, or require it. In Node it only loads lib/axe.js (the
// relay logic). In browsers it connects to a peer on the page's own origin and on localhost, and
// collects fallback peers: from localStorage and the page's ?peers= parameter, or else from a public
// list (?axe=url overrides its address). When a peer disconnects, a random fallback is tried; without
// one, the mesh keeps trying the peer. Writes go to every relay, but to a browser that is connected over
// WebRTC (lib/webrtc.js) only when it has asked for that data.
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
		const hasOwn = Object.prototype.hasOwnProperty;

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
			// Ignore WebRTC disconnects for now. A relay that sent us on has named its replacement (mesh.hear.mob).
			if (!peer.url || peer.moved) {
				return;
			}
			// We are offline: keep trying this peer, as it can be on this computer. A failed attempt takes two
			// retries (error and close), so with less than that gun.js would stop.
			if (nav.onLine === false) {
				peer.retry = 2;
				return;
			}
			if (axe.fall) {
				delete axe.fall[peer.url];
			}
			(function next() {
				// Fallback peers are not known yet.
				if (!axe.fall) {
					setTimeout(next, 9);
					return;
				}
				// It came back meanwhile, or was removed.
				if (peer.wire || peers[peer.url] !== peer) {
					return;
				}
				const fall = Object.keys(axe.fall);
				if (!fall.length) {
					storage.peers = ''; // so that the next page load asks for a new list
				}
				const unused = fall.filter((url) => !peers[url]);
				// Without another relay to go to, the mesh keeps trying this one: what was written meanwhile is
				// sent when it is back.
				if (!unused.length) {
					return;
				}
				peer.retry = 0; // stop trying this one
				mesh.hi(unused[(Math.random() * unused.length) >> 0]);
			})();
		});

		// ROUTING: a relay gets every write, a browser that is connected over WebRTC only what it asked for.
		// peer.sub is a Map of soul -> Map of key -> 1 ('' meaning every key), peer.lex the LEX queries for souls.
		const MAX_SUBSCRIPTIONS = 9999; // per peer; one that asks for more gets every write
		root.on('in', function (msg) {
			heardGet(msg, (msg._ || '').via);
			this.to.next(msg);
		});
		// The same request can come from the peer itself and, passed on, from a relay. The mesh drops the one
		// that comes last; when that is the peer's own, this is where we hear of it.
		mesh.again = heardGet;
		function heardGet(msg, peer) {
			const get = msg && hasOwn.call(msg, 'get') && msg.get;
			if (get && peer && !peer.url && !peer.all) {
				subscribe(peer, get['#'], get['.']);
			}
		}
		function subscribe(peer, soul, key) {
			if (soul && typeof soul === 'object') {
				const queries = peer.lex || (peer.lex = []);
				if (queries.length >= 99) {
					peer.all = true;
					return;
				}
				queries.push(soul);
				return;
			}
			if (typeof soul !== 'string') {
				return;
			}
			const souls = peer.sub || (peer.sub = new Map());
			if (!souls.has(soul)) {
				if (souls.size >= MAX_SUBSCRIPTIONS) {
					peer.all = true;
					return;
				}
				souls.set(soul, new Map());
			}
			const keys = souls.get(soul);
			if (typeof key !== 'string' || keys.size >= MAX_SUBSCRIPTIONS) {
				key = '';
			}
			keys.set(key, 1);
		}
		// True when the text is in the range of the LEX: {'=': exact} or {'*': prefix, '>': from, '<': upto}.
		function inLex(lex, text) {
			if (typeof lex['='] === 'string') {
				return text === lex['='];
			}
			return (
				(typeof lex['*'] !== 'string' || text.indexOf(lex['*']) === 0) &&
				(typeof lex['>'] !== 'string' || text >= lex['>']) &&
				(typeof lex['<'] !== 'string' || text <= lex['<'])
			);
		}
		// The part of a graph that a peer asked for: the graph itself when that is all of it, or undefined.
		function wanted(peer, graph) {
			if (peer.all) {
				return graph;
			}
			const part = {};
			let complete = true;
			let any = false;
			Object.keys(graph).forEach((soul) => {
				const node = graph[soul];
				const keys = peer.sub && peer.sub.get(soul);
				if ((keys && keys.get('')) || (peer.lex || []).some((lex) => inLex(lex, soul))) {
					part[soul] = node;
					any = true;
					return;
				}
				complete = false;
				const states = ((node || '')._ || '')['>'];
				if (!keys || !states) {
					return;
				}
				let copy;
				keys.forEach((one, key) => {
					if (hasOwn.call(node, key) && hasOwn.call(states, key)) {
						copy = Gun.state.ify(copy, key, states[key], node[key], soul);
					}
				});
				if (copy) {
					part[soul] = copy;
					any = true;
				}
			});
			return complete ? graph : any ? part : undefined;
		}
		// Called by the mesh for a message that is not for one peer.
		mesh.way = function (msg) {
			const graph = msg.put;
			if (!graph || typeof graph !== 'object') {
				return mesh.say(msg, opt.peers);
			}
			const meta = msg._ || '';
			const whole = {};
			Object.keys(opt.peers).forEach((id) => {
				const peer = opt.peers[id];
				if (!peer) {
					return;
				}
				const part = peer.url ? graph : wanted(peer, graph);
				if (part === graph) {
					whole[id] = peer;
					return;
				}
				if (!part) {
					return;
				}
				// The same id, so that the answer of this peer still belongs to the write.
				const partial = { '#': msg['#'], put: part };
				if (msg.ok) {
					partial.ok = msg.ok;
				}
				partial._ = function () {};
				partial._.via = meta.via;
				partial._.yo = meta.yo;
				partial._.near = meta.near;
				mesh.say(partial, peer);
			});
			if (!Object.empty(whole)) {
				mesh.say(msg, whole);
			}
		};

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
