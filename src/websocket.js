;(function(){

const Gun = require('./root');
Gun.Mesh = require('./mesh');

Gun.on('opt', function (root) {
	let doc;
	let RETRY_MS;
	let previousWire;
	let opt;
	this.to.next(root);
	opt = root.opt;
	if (root.once) {
		// Peers added later: connect to them now.
		Object.keys(opt.peers || '').forEach((id) => {
			const peer = opt.peers[id];
			if (opt.mesh && opt.mesh.wire && peer && peer.url && !peer.wire && !peer.defer) {
				opt.mesh.wire(peer);
			}
		});
		return;
	}
	if (opt.WebSocket === false) {
		return;
	}

	const env = Gun.window || {};
	const WebSocketClass = opt.WebSocket || env.WebSocket || env.webkitWebSocket || env.mozWebSocket;
	if (!WebSocketClass) {
		return;
	}
	opt.WebSocket = WebSocketClass;

	const mesh = (opt.mesh = opt.mesh || Gun.Mesh(root));
	// mesh.fix(soul, key, state, value, peer): called from ham() when a peer replies with an older
	// state. It pushes our newer value back to that peer, once per connection (it can come back without its
	// data), field and state.
	// fix.say remembers outgoing GETs; fix.hear pushes our in-memory node when a peer replies
	// not-found to one.
	mesh.fix =
		mesh.fix ||
		function (soul, key, state, value, peer, ackedId) {
			if (
				!peer ||
				!peer.url ||
				value === undefined ||
				typeof state !== 'number' ||
				(ackedId && !root.dup.s[ackedId])
			) {
				return;
			}
			const fixId = ['h', peer.id || peer.url, peer.met, soul, key, state].join('|');
			if (root.dup.check(fixId)) {
				return;
			}
			root.dup.track(fixId);
			const graph = Object.create(null);
			graph[soul] = Gun.state.ify({}, key, state, value, soul);
			mesh.say({ put: graph }, peer);
		};
	mesh.fix.say =
		mesh.fix.say ||
		function (id, msg, tracked) {
			if (msg.get && typeof msg.get['#'] === 'string') {
				tracked.ask = msg.get;
			}
		};
	mesh.fix.hear =
		mesh.fix.hear ||
		function (msg, peer) {
			let node;
			let soul;
			const ackedId = msg['@'];
			let query;
			if (
				!ackedId ||
				!peer ||
				!peer.url ||
				msg.put !== undefined ||
				msg.err ||
				msg.ok !== undefined ||
				!(query = (root.dup.s[ackedId] || '').ask) ||
				!(node = root.graph && root.graph[(soul = query['#'])])
			) {
				return;
			}
			const key = query['.'];
			if (typeof key === 'string') {
				return mesh.fix(soul, key, Gun.state.is(node, key), node[key], peer, ackedId);
			}
			Object.keys(node).forEach((field) => {
				if (field !== '_') {
					mesh.fix(soul, field, Gun.state.is(node, field), node[field], peer, ackedId);
				}
			});
		};

	previousWire = mesh.wire || opt.wire;
	mesh.wire = opt.wire = open;
	// Open a WebSocket to peer.url (http->ws) and connect it to mesh.hi/hear/bye. On close or error,
	// reconnect() retries every ~2s and counts down peer.retry. wake() reconnects when the page
	// becomes visible, gains focus, comes back online or is restored from the back/forward cache, and
	// checks that a socket that looks open still answers.
	function open(peer) {
		try {
			if (!peer || !peer.url) {
				return previousWire && previousWire(peer);
			}
			clearTimeout(peer.defer); // a retry that is still planned would open a second socket
			const url = peer.url.replace(/^http/, 'ws');
			const wire = (peer.wire = new opt.WebSocket(url));
			wire.onclose = function () {
				clearTimeout(peer.ping); // no answer is expected from a closed socket, see wake()
				wire.onclose = wire.onerror = wire.onopen = wire.onmessage = null;
				if (peer.wire === wire) {
					peer.wire = null;
				}
				reconnect(peer);
				opt.mesh.bye(peer);
			};
			wire.onerror = function () {
				reconnect(peer);
			};
			wire.onopen = function () {
				clearTimeout(peer.ping); // a check of the socket before this one must not close this one
				delete peer.retry;
				opt.mesh.hi(peer);
			};
			wire.onmessage = function (msg) {
				clearTimeout(peer.ping); // it is alive, see wake()
				if (!msg) {
					return;
				}
				opt.mesh.hear(msg.data || msg, peer);
			};
			return wire;
		} catch (e) {
			opt.mesh.bye(peer);
		}
	}

	// Opening a socket takes a while, so start right away instead of waiting for the first message.
	setTimeout(() => {
		if (!opt.super) {
			root.on('out', { dam: 'hi' });
		}
	}, 1);

	RETRY_MS = 2 * 999;
	function reconnect(peer) {
		clearTimeout(peer.defer);
		if (!opt.peers[peer.url]) {
			return;
		}
		if (doc && peer.retry <= 0) {
			return;
		}
		const now = Date.now();
		const isRepeated = now - peer.tried < RETRY_MS * 4;
		peer.tried = now;
		peer.retry = (peer.retry || opt.retry + 1 || 60) - (isRepeated ? 1 : 0);
		// peer.wait: a full relay asked us to come back later (mesh.hear.mob). Forgotten once it has let us stay.
		if (peer.wait && now - peer.waitSince > peer.wait + RETRY_MS * 4) {
			delete peer.wait;
		}
		peer.defer = setTimeout(
			function retry() {
				if (doc && peer.retry <= 0) {
					return;
				}
				if (doc && doc.hidden) {
					return (peer.defer = setTimeout(retry, RETRY_MS));
				}
				open(peer);
			},
			Math.max(peer.wait || 0, RETRY_MS)
		);
	}
	doc = 'undefined' !== typeof document && document;
	function wake(event) {
		if (doc && doc.hidden) {
			return;
		}
		Object.keys(opt.peers || '').forEach((id) => {
			const peer = opt.peers[id];
			const wire = peer && peer.wire;
			if (!peer || !peer.url) {
				return;
			}
			if (event && event.persisted && wire) {
				wire.onclose = wire.onerror = wire.onopen = wire.onmessage = null;
				clearTimeout(peer.ping);
				try {
					wire.close();
				} catch (e) {
					// A socket that the browser froze may refuse; a new one is opened below.
				}
				opt.mesh.bye(peer);
			} else if (wire && wire.readyState < 2) {
				// A socket can look open while the browser has dropped it (Safari, after the page was in the
				// background). Ask the peer for an answer. When none comes, close the socket and connect
				// again, without waiting for the browser to report the close.
				if (wire.readyState === 1) {
					clearTimeout(peer.ping);
					peer.ping = setTimeout(() => {
						if (peer.wire !== wire) {
							return;
						}
						const closed = wire.onclose;
						try {
							wire.close();
						} catch (e) {
							// The socket is gone already.
						}
						if (wire.onclose === closed && closed) {
							closed();
						}
					}, RETRY_MS);
					try {
						opt.mesh.say({ dam: '?', pid: root.opt.pid }, peer);
					} catch (e) {
						// It cannot even be asked: the timer above replaces it.
					}
				}
				return;
			}
			delete peer.retry;
			clearTimeout(peer.defer);
			open(peer);
		});
	}
	if (doc && doc.addEventListener) {
		doc.addEventListener('visibilitychange', wake);
	}
	if (env && env.addEventListener) {
		env.addEventListener('focus', wake);
		env.addEventListener('online', wake);
		env.addEventListener('pageshow', wake);
	}
});
	
}());