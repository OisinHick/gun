// gun/lib/axe.js: the AXE relay logic for Node. Loaded by gun/axe.js; exports nothing.
//
// Instead of flooding every message to every peer, a relay with AXE remembers who asked for what
// and only forwards updates to those peers. Per root it installs:
//   - routing (mesh.way): GETs are tried on a few peers at a time, best guesses first;
//   - subscriptions: chain context.route = peers interested in a soul; peer.sub = the souls and
//     keys a peer wants (Map of soul -> Map of key -> 1, '' meaning every key);
//   - UP: connections between relays, without duplicates or connections to ourselves, and the proof
//     that a peer that dialed us is a relay (axe.isRelay);
//   - MOB: when there are more than opt.mob peers, send new ones to other relays;
//   - RESUB: ask a relay again for what our peers are subscribed to, when it (re)connects;
//   - TAG: email notifications, if ./email is configured and EMAIL_TAG allows it.
// Turn it off with opt.axe = false or the environment variable AXE=false.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
var hasOwn = Object.prototype.hasOwnProperty;
const scheduler = setTimeout; // error monitors may replace the global one later, without our .each
Gun.on('opt', function (root) {
	start(root);
	this.to.next(root);
});
// TODO: BUG: panic test/panic/1 & test/panic/3 fail when AXE is on.
// Installs AXE on a root, once.
function start(root) {
	if (root.axe) {
		return;
	}
	const opt = root.opt;
	if (opt.axe === false) {
		return;
	}
	if (typeof process !== 'undefined' && '' + (opt.env = process.env || '').AXE === 'false') {
		return;
	}
	Gun.log.once('AXE', 'AXE relay enabled!');
	const axe = (root.axe = {});
	const mesh = (opt.mesh = opt.mesh || Gun.Mesh(root));
	const dup = root.dup;

	// Called by the mesh to route an outgoing message. PUTs are sent by the 'put' listener below.
	mesh.way = function (msg) {
		if (!msg) {
			return;
		}
		if (msg.get) {
			return GET(msg);
		}
		if (msg.put) {
			// Our own writes also go to the peers that we were told to connect to.
			if (!(msg._ || '').via && !msg['@']) {
				const dialed = {};
				Object.keys(opt.peers).forEach((id) => {
					if (opt.peers[id].url) {
						dialed[id] = opt.peers[id];
					}
				});
				if (!Object.empty(dialed)) {
					mesh.say(msg, dialed);
				}
			}
			return;
		}
		fall(msg);
	};

	// Routes a GET to the peers subscribed to its soul first. Messages without a source peer, or
	// without a soul, go to everyone.
	function GET(msg) {
		if (!msg) {
			return;
		}
		const via = (msg._ || '').via;
		if (!via || !via.id) {
			return fall(msg);
		}
		// The asking peer is subscribed by REF, and again when the reply comes in.
		const context = REF(msg)._;
		if (!context) {
			return fall(msg);
		}
		context.asked = Date.now();
		GET.turn(msg, context.route, 0);
	}
	// Asks up to 3 peers, waits 25ms, then asks the next ones from index `turn`, until a peer has
	// replied with the same hash or no peers are left. `route` is a Map of peers to ask, or
	// undefined for all peers.
	GET.turn = function (msg, route, turn) {
		let candidate = msg['#'];
		const tag = dup.s[candidate];
		// The message timed out. TODO: GUN may expect us to relay it anyway; rethink?
		if (!candidate || !tag) {
			return;
		}
		// TODO: BUG: if the data changes while the hashes are compared, they never match. To avoid
		// asking all N peers, cancel these turns once the asking peer has got an update.
		// Idea: sort the route by a stored random seed, or better by lowest latency.
		clearTimeout(tag.lack);
		// Someone replied and the hashes match: stop asking.
		if (tag.ack && (candidate = tag['##']) && msg['##'] === candidate) {
			return;
		}
		const next = Object.maps(route || opt.peers).slice((turn = turn || 0));
		if (!next.length) {
			// Everyone in the route was asked. If those were subscribers, go on with all peers.
			if (!route) {
				return;
			}
			GET.turn(msg, undefined, 0);
			return;
		}
		let asked = 0;
		scheduler.each(
			next,
			(id) => {
				const peer = opt.peers[id];
				turn++;
				// Disconnected. TODO: unsubscribe if no other peers are left.
				if (!peer || !peer.wire) {
					if (route) {
						route.delete(id);
					}
					return;
				}
				// Not sent, e.g. because it is the asking peer: does not count.
				if (mesh.say(msg, peer) === false) {
					return;
				}
				// Count the peers that were asked, not the places in the list: with a peer that is passed
				// over in between, a turn asked up to 5.
				if (++asked >= 3) {
					return 1;
				}
			},
			() => {
				// TODO: compare hashes as replies come in (see the 'in' listener). Now this may only
				// match our own memory because no other peer replied: a false positive.
				tag['##'] = msg['##'];
				tag.lack = setTimeout(() => {
					GET.turn(msg, route, turn);
				}, 25);
			},
			3
		);
	};
	// Fallback: send to all peers.
	function fall(msg) {
		mesh.say(msg, opt.peers);
	}
	// Subscribes the peer that sent this GET (msg._.via) to its soul and key, and returns the chain
	// of the soul, or '' if the message has none.
	function REF(msg) {
		let chain = '';
		if (!msg || !msg.get) {
			return chain;
		}
		const soul = msg.get['#'];
		// A LEX query is not a subscription. As a key it would never be found again, only fill the memory.
		if (typeof soul !== 'string') {
			return chain;
		}
		chain = root.$.get(soul);
		const has = typeof msg.get['.'] === 'string' ? msg.get['.'] : '';

		// {soul: {'': 1, key: 1}}
		// TODO: subscribing here is a temporary revert ("AXE tower") and meant to be undone.
		const via = (msg._ || '').via;
		const subscriptions = via.sub || (via.sub = new Object.Map());
		if (!subscriptions.get(soul)) {
			subscriptions.set(soul, new Object.Map());
		}
		subscriptions.get(soul).set(has, 1);
		if (via.id && chain._) {
			(chain._.route || (chain._.route = new Object.Map())).set(via.id, via);
		}

		return chain;
	}
	// The exact, prefix or lower bound text of a LEX; plain values are returned unchanged.
	function LEX(lex) {
		lex = lex || '';
		return lex['='] || lex['*'] || lex['>'] || lex;
	}

	root.on('in', function (msg) {
		const listener = this.to;
		let tracked;
		tracked = msg['@'];
		if (tracked && (tracked = dup.s[tracked])) {
			if (tracked.copyOf && dup.s[tracked.copyOf]) {
				// An answer to a copy that we made of a message, below: it is for the sender of that message.
				msg['@'] = tracked.copyOf;
				tracked = dup.track(tracked.copyOf);
			}
			// Count replies to a GET. TODO: a hash mismatch should trigger the next turn.
			tracked.ack = (tracked.ack || 0) + 1;
			if (tracked.resub && msg.put) {
				// Like any other peer that replies with data, see below.
				REF({ get: tracked.resub, _: { via: (msg._ || '').via || {} } });
			}
			if (tracked.it && tracked.it.get && msg.put) {
				// A reply with data to a GET that we relayed.
				const get = tracked.it.get || '';
				const context = REF(tracked.it)._;
				let via = (tracked.it._ || '').via || '';
				if (via && context) {
					// Subscribe the peer who asked.
					if (via.id) {
						(context.route || (context.route = new Object.Map())).set(via.id, via);
					}
					let subscriptions = via.sub || (via.sub = new Object.Map());
					if (context) {
						(
							subscriptions.get(LEX(get['#'])) ||
							(subscriptions.set(LEX(get['#']), (subscriptions = new Object.Map())) && subscriptions)
						).set(LEX(get['.']), 1);
					}

					via = (msg._ || '').via || '';
					if (via) {
						// Also subscribe the peer who replied. TODO: do we want this?
						if (via.id) {
							(context.route || (context.route = new Object.Map())).set(via.id, via);
						}
						const subscriptions = via.sub || (via.sub = new Object.Map());
						if (context) {
							const soul = LEX(get['#']);
							let keys = subscriptions.get(soul);
							const has = LEX(get['.']);
							if (has) {
								(keys || (subscriptions.set(soul, (keys = new Object.Map())) && keys)).set(has, 1);
							} else if (!keys) {
								subscriptions.set(soul, (keys = new Object.Map()));
								keys.set('', 1);
							}
						}
					}
				}
			}
			tracked = tracked.back;
			if (tracked) {
				// AXE merges and splits PUTs (see flush), so pass this ack on for each original PUT.
				// Each needs an id of its own, or all but the first are dropped as duplicates. An answer to
				// any of them (as in WebRTC signalling) is an answer to this message, see copyOf above.
				const via = (msg._ || '').via;
				Object.keys(tracked).forEach((id, index) => {
					const copyId = index ? msg['#'] + '.' + index : msg['#'];
					listener.next({ '#': copyId, '@': id, ok: msg.ok });
					// Only now: a message that is tracked already counts as a duplicate.
					if (index && via) {
						dup.track(copyId).copyOf = msg['#'];
					}
				});
				return;
			}
		}
		listener.next(msg);
	});

	root.on('create', function (root) {
		this.to.next(root);
		// Forwards each accepted change to the peers subscribed to it. Changes to the same key
		// within 9ms are sent once, with the latest value; each peer's changes are then collected
		// in peer.put for opt.gap ms and sent together by flush().
		root.on('put', function (msg) {
			const eve = this;
			const put = msg.put;
			const soul = put['#'];
			const has = put['.'];
			let value = put[':'];
			let state = put['>'];
			eve.to.next(msg);
			// Replies carry existing data, not updates. Except when we caught up with a relay: our peers have
			// not asked for that, and may have missed it.
			if (msg['@'] && !(dup.s[msg['@']] || '').resub) {
				return;
			}
			if (!soul || !has) {
				return;
			}
			const context = root.$.get(soul)._;
			const route = (context || '').route;
			if (!route) {
				return;
			}
			// One timer per key. `skip.now` is the id of the latest write to it, which gets the answers.
			const skips = context.skips || (context.skips = new Map());
			if (skips.has(has)) {
				skips.get(has).now = msg['#'];
				return;
			}
			const skip = { now: msg['#'] };
			skips.set(has, skip);
			setTimeout(() => {
				skips.delete(has);
				scheduler.each(Object.maps(route), (peerId) => {
					let current;
					const peer = route.get(peerId);
					if (!peer) {
						return;
					}
					// Disconnected.
					if (!peer.wire) {
						route.delete(peerId);
						return;
					}
					const subscriptions = (peer.sub || (peer.sub = new Object.Map())).get(soul);
					if (!subscriptions) {
						return;
					}
					if (!subscriptions.get(has) && !subscriptions.get('')) {
						return;
					}
					const put = peer.put || (peer.put = Object.create(null));
					const node = root.graph[soul];
					if (node && undefined !== (current = node[has])) {
						state = Gun.state.is(node, has);
						value = current;
					}
					put[soul] = Gun.state.ify(put[soul], has, state, value, soul);
					current = dup.track((peer.next = peer.next || String.random(9)));
					(current.back || (current.back = Object.create(null)))['' + skip.now] = 1;
					if (peer.to) {
						return;
					}
					peer.to = setTimeout(() => {
						flush(peer);
					}, opt.gap);
				});
			}, 9);
		});
	});

	// Sends the changes collected for a peer as one PUT.
	function flush(peer) {
		// TODO: BUG: sub count.
		const msg = { '#': peer.next, put: peer.put, ok: { '@': 3, '/': mesh.near } };
		// TODO: DAM's '><' dedup is not used here. Possible: remember the first and latest message
		// id; if they are equal and firstMsg['><'] lists this peer, do not send.
		peer.next = peer.put = peer.to = null;
		mesh.say(msg, (!peer.wire && peer.twin) || peer);
	}

	(function () {
		// UP: the relays that we have connected to, as {url} by pid. Not all of them have to be connected now.
		axe.up = Object.create(null);
		const MAX_RELAYS = 99; // TODO: a temporary limit until benchmarked
		// Open connections by the pid of the other side, as Sets of peers. Peers with a url were dialed by
		// us, the others dialed us.
		const connections = new Map();
		// Peers that we dialed but closed as duplicates, by pid. Dialed again when no connection is left.
		const spares = new Map();
		const hearPid = mesh.hear['?']; // wraps a mesh internal, for performance
		// How long a duplicate connection may stay open while the two relays find out who they are.
		const SETTLE_MS = 2000;
		axe.settle = SETTLE_MS; // tests make it shorter

		// Another open connection to the same process, if there is one. Anyone can claim a pid, so for a relay
		// only a connection that is known to lead to a relay counts.
		axe.twin = function (peer) {
			return [...(connections.get(peer.pid) || [])].find(
				(other) => other !== peer && other.wire && (axe.isRelay(other) || !axe.isRelay(peer))
			);
		};
		// The urls of the relays that we are connected to now.
		axe.relays = function () {
			const urls = [];
			Object.keys(axe.up).forEach((pid) => {
				const url = axe.up[pid].url;
				if (url && [...(connections.get(pid) || [])].some((peer) => peer.wire)) {
					urls.push(url);
				}
			});
			return urls;
		};

		// WHO IS A RELAY? A peer that we dialed is one: it listens at an address. A peer that dialed us is
		// one when it shows that it is the same process as a relay that we dialed. For that we send a secret
		// key over each connection that we dial, and the relay at the other end returns it over the connection
		// that it dialed to us. Nobody else can know the key, and anyone can claim a pid. A relay that we
		// have not dialed tells us its port, and we then dial it at the address that it came from.
		// key -> {peer: the peer that we dialed and sent it to, pid, closed: when that connection ended}.
		// A key outlives its connection for a minute: the relay may return it just after closing that one
		// as a duplicate.
		const issued = new Map();
		const KEY_MEMORY = 1000 * 60;
		let dialingBack = 0;
		axe.isRelay = function (peer) {
			return !!(peer && (peer.url || peer.relay));
		};
		root.on('hi', function (peer) {
			this.to.next(peer);
			if (!peer.url || !opt.web) {
				return;
			}
			const now = Date.now();
			issued.forEach((entry, key) => {
				if (entry.peer === peer || now - entry.closed > KEY_MEMORY) {
					issued.delete(key);
				}
			});
			issued.set((peer.key = require('crypto').randomBytes(18).toString('base64')), { peer });
			const hello = { dam: 'relay', key: peer.key };
			const address = typeof opt.web.address === 'function' && opt.web.address();
			if (address && address.port) {
				hello.port = address.port;
				hello.path = (opt.ws || '').path || '/gun';
				hello.tls = typeof opt.web.setSecureContext === 'function';
				hello.from = ((peer.wire || '')._socket || '').localPort; // see dialBack()
			}
			mesh.say(hello, peer);
		});
		mesh.hear.relay = function (msg, peer) {
			if (typeof msg.proof === 'string') {
				peer.proof = msg.proof;
				checkProof(peer);
				return;
			}
			if (typeof msg.key !== 'string' || !msg.key || msg.key.length > 99 || peer.url) {
				return;
			}
			peer.keyHeard = msg.key;
			returnKey(peer);
			settle(peer.pid);
			if (peer.back !== undefined || !Number.isInteger(msg.port) || msg.port < 1 || msg.port > 65535) {
				return;
			}
			peer.back = 0; // asked once per connection
			const path = typeof msg.path === 'string' && /^\/[\w./-]{0,64}$/.test(msg.path) ? msg.path : '/gun';
			// Not at once: relays that dial each other do not need it.
			setTimeout(() => dialBack(peer, msg.port, path, msg.tls === true, msg.from), SETTLE_MS / 4);
		};
		// Return the key of a relay over the connections that we dialed to the same process.
		function returnKey(peer) {
			if (!peer.keyHeard || !peer.pid) {
				return;
			}
			(connections.get(peer.pid) || []).forEach((dialed) => {
				if (dialed.url && dialed.wire && dialed.returned !== peer.keyHeard) {
					dialed.returned = peer.keyHeard;
					mesh.say({ dam: 'relay', proof: peer.keyHeard }, dialed);
				}
			});
		}
		function checkProof(peer) {
			const entry = issued.get(peer.proof);
			if (peer.url || peer.relay || !entry || !peer.pid || Date.now() - entry.closed > KEY_MEMORY) {
				return;
			}
			// The pid has to be the one that the relay gave us where we dialed it.
			if ((entry.pid || entry.peer.pid) !== peer.pid) {
				return;
			}
			peer.relay = true;
			root.on('relay', peer);
			settle(peer.pid);
		}
		// The address that a connection came from. Behind a proxy on this machine or network, that is the
		// last address that the proxy added to X-Forwarded-For.
		function addressOf(wire) {
			const net = require('net');
			let address = ((wire || '')._socket || '').remoteAddress || '';
			address = address.replace(/^::ffff:/i, '');
			const forwarded = ((wire || '').headers || '')['x-forwarded-for'];
			if (typeof forwarded === 'string' && !require('./fence').ip(address, 'public')) {
				const last = forwarded.slice(-128).split(',').pop().trim();
				if (net.isIP(last)) {
					address = last;
				}
			}
			if (!net.isIP(address)) {
				return;
			}
			return net.isIPv6(address) ? '[' + address + ']' : address;
		}
		// At most 9 probes a minute for each address, so that nobody can search a machine for open ports.
		const PROBE_WINDOW = 1000 * 60;
		const PROBES = 9;
		const probes = new Map(); // address -> times
		function mayProbe(host) {
			const now = Date.now();
			probes.forEach((times, address) => {
				if (now - times[times.length - 1] > PROBE_WINDOW) {
					probes.delete(address);
				}
			});
			const recent = (probes.get(host) || []).filter((time) => now - time < PROBE_WINDOW);
			if (recent.length >= PROBES) {
				return false;
			}
			recent.push(now);
			probes.set(host, recent);
			return true;
		}
		// Asks the relay at `url` for its pid, and nothing else: the connection does not become a peer, so
		// no data goes over it. Calls back once, with undefined when there is no answer.
		function probe(url, callback) {
			let socket;
			let timer;
			const finish = (pid) => {
				if (!callback) {
					return;
				}
				clearTimeout(timer);
				const answer = callback;
				callback = null;
				try {
					socket.close();
				} catch (e) {}
				answer(pid);
			};
			timer = setTimeout(finish, 5000);
			try {
				socket = new opt.WebSocket(url.replace(/^http/, 'ws'));
			} catch (e) {
				return finish();
			}
			socket.onerror = socket.onclose = () => finish();
			socket.onopen = () => socket.send(JSON.stringify({ '#': String.random(9), dam: '?' }));
			socket.onmessage = (event) => {
				let heard;
				try {
					heard = [].concat(JSON.parse(event.data));
				} catch (e) {
					return;
				}
				heard.forEach((msg) => {
					try {
						msg = typeof msg === 'string' ? JSON.parse(msg) : msg;
					} catch (e) {}
					if (msg && msg.dam === '?' && typeof msg.pid === 'string') {
						finish(msg.pid);
					}
				});
			};
		}
		// Dial a peer that says that it is a relay, to find out. Given up after a while when it does not answer.
		function dialBack(peer, port, path, tls, from) {
			const host = addressOf(peer.wire);
			if (!peer.wire || peer.relay || !peer.pid || !host || dialingBack >= 9) {
				return;
			}
			// Any client can ask for this, and names the port. The address can be that of a proxy in front of us,
			// so a client could make us call the services of our own machine or network, or join us to a relay
			// that is not meant for others. So at a private address we first only ask who is there, see probe(),
			// and only when nothing is in between: the peer has to name the port that its connection comes from
			// (`from`). Behind a proxy that is a port of the proxy, which the client does not know.
			// The path is ours or the default one, not one that the client chooses. opt.dialback or DIALBACK=1
			// allows any path and a proxy; false turns all of this off for private addresses.
			const isPrivate = !require('./fence').ip(host.replace(/^\[|\]$/g, ''), 'public');
			const setting = opt.dialback !== undefined ? opt.dialback : (opt.env || process.env).DIALBACK;
			if (isPrivate) {
				if (setting === null || /^(0|false)$/.test('' + setting)) {
					return;
				}
				if (!setting && path !== '/gun' && path !== (opt.ws || '').path) {
					return;
				}
			}
			const known = spares.has(peer.pid) || [...(connections.get(peer.pid) || [])].some((other) => other.url);
			if (known || axe.relays().length >= MAX_RELAYS) {
				return;
			}
			const url = (tls ? 'https' : 'http') + '://' + host + ':' + port + path;
			if (hasOwn.call(opt.peers, url) || (opt.fence && opt.fence({ url }))) {
				return;
			}
			if (isPrivate && peer.probed !== url) {
				if (!mayProbe(host)) {
					const timer = setTimeout(() => dialBack(peer, port, path, tls, from), PROBE_WINDOW);
					if (timer.unref) {
						timer.unref();
					}
					return;
				}
				// After mayProbe(), so that nobody can guess the port with many connections.
				if (!setting && (!from || from !== (peer.wire._socket || '').remotePort)) {
					return;
				}
				dialingBack++;
				probe(url, (pid) => {
					dialingBack--;
					if (pid && pid === peer.pid) {
						peer.probed = url;
						dialBack(peer, port, path, tls, from);
					}
				});
				return;
			}
			const dialed = (opt.peers[url] = { id: url, url });
			dialingBack++;
			mesh.hi(dialed);
			setTimeout(() => {
				dialingBack--;
				if (dialed.pid || opt.peers[url] !== dialed) {
					return;
				}
				delete opt.peers[url];
				mesh.bye(dialed);
			}, opt.lack || 9000);
		}

		// A peer told us its pid: drop duplicate connections.
		mesh.hear['?'] = function (msg, peer) {
			hearPid(msg, peer);
			const pid = peer.pid;
			if (!pid || typeof pid !== 'string') {
				peer.pid = undefined;
				return;
			}
			// Connected to ourselves.
			if (pid === opt.pid) {
				if (peer.url) {
					// mesh.bye() alone would connect again to a peer that is in opt.peers.
					delete opt.peers[peer.url];
					mesh.bye(peer);
					return;
				}
				// The end that we dialed hears it from our answer, and closes. Closing this end first could
				// lose that answer, and then we would dial ourselves again and again.
				setTimeout(() => {
					if (peer.wire) {
						mesh.bye(peer);
					}
				}, SETTLE_MS / 2);
				return;
			}
			if (!connections.has(pid)) {
				connections.set(pid, new Set());
			}
			connections.get(pid).add(peer);
			if (peer.url && !axe.up[pid]) {
				remember(pid, peer.url);
			}
			// What the other connections to this process were waiting for.
			connections.get(pid).forEach((other) => {
				returnKey(other);
				checkProof(other);
			});
			settle(pid);
		};

		// Add a relay to axe.up. A relay gets a new pid when it restarts, so its old entry goes; and so does the
		// oldest one that is not connected when there are too many.
		function remember(pid, url) {
			const connected = axe.relays();
			const pids = Object.keys(axe.up);
			const stale = pids.filter((old) => axe.up[old].url === url);
			if (pids.length - stale.length >= MAX_RELAYS) {
				stale.push(...pids.filter((old) => connected.indexOf(axe.up[old].url) < 0).slice(0, 1));
			}
			stale.forEach((old) => delete axe.up[old]);
			axe.up[pid] = { url };
			axe.stay();
		}

		// Of the connections to one process, close the duplicates. `late` is true when they had their time.
		function settle(pid, late) {
			const open = [...(connections.get(pid) || [])].filter((peer) => peer.wire);
			const ours = open.filter((peer) => peer.url);
			const theirs = open.filter((peer) => !peer.url);
			ours.slice(1).forEach(drop);
			if (!ours.length || !theirs.length) {
				return; // when they dialed us twice, it is up to them
			}
			// Both sides dialed. Keep the connection that was dialed by the smaller pid: both sides have to
			// choose the same one, and they can hear of the two connections in a different order.
			if (opt.pid < pid) {
				// Ours stays. Theirs carried their key, which we return over ours; after that it can go.
				if (late || theirs.every((peer) => peer.keyHeard)) {
					theirs.forEach(drop);
				}
			} else if (theirs.some((peer) => peer.relay)) {
				// Theirs stays, once we know that it comes from this relay. Until then ours is needed: it may be a
				// client that only claims this pid, and would cut us off from the relay.
				drop(ours[0]);
			}
			if (!late && !settle.timers.has(pid)) {
				settle.timers.set(
					pid,
					setTimeout(() => {
						settle.timers.delete(pid);
						settle(pid, true);
					}, axe.settle)
				);
			}
		}
		settle.timers = new Map();

		// Close a duplicate, and do not dial it again while the other connection is open.
		function drop(peer) {
			if (peer.url) {
				delete opt.peers[peer.url];
				if (!spares.has(peer.pid)) {
					spares.set(peer.pid, new Set());
				}
				spares.get(peer.pid).add(peer);
			}
			mesh.bye(peer);
		}

		// Runs for our own mesh.bye() and again when the socket has closed.
		root.on('bye', function (peer) {
			this.to.next(peer);
			const entry = issued.get(peer.key);
			if (entry && !entry.closed) {
				entry.pid = peer.pid;
				entry.closed = Date.now();
			}
			const pid = peer.pid;
			const open = connections.get(pid);
			const twin = axe.twin(peer);
			if (!open || !open.delete(peer)) {
				return;
			}
			peer.pid = undefined; // it may have a new one when it comes back
			peer.relay = peer.keyHeard = peer.proof = peer.returned = peer.back = undefined;
			if (twin) {
				peer.twin = twin; // for flush()
				moveSubscriptions(peer, twin);
				return;
			}
			if (!open.size) {
				connections.delete(pid);
			}
			const closed = spares.get(pid) || [];
			spares.delete(pid);
			closed.forEach((spare) => {
				if (!hasOwn.call(opt.peers, spare.url)) {
					opt.peers[spare.url] = spare;
					mesh.wire(spare);
				}
			});
		});

		function moveSubscriptions(from, to) {
			if (!from.sub) {
				return;
			}
			const subscriptions = to.sub || (to.sub = new Object.Map());
			Object.maps(from.sub).forEach((soul) => {
				if (typeof soul !== 'string') {
					return;
				}
				if (!subscriptions.get(soul)) {
					subscriptions.set(soul, new Object.Map());
				}
				Object.maps(from.sub.get(soul)).forEach((key) => subscriptions.get(soul).set(key, 1));
				const context = root.$.get(soul)._;
				(context.route || (context.route = new Object.Map())).set(to.id, to);
			});
			from.sub = undefined;
		}

		// A peer suggests another peer url to connect to. opt.fence (lib/fence) refuses dangerous
		// urls; local and LAN peers are allowed by default. There is no DNS lookup or pinning.
		// There is a limit to how many are dialed at a time, and one that does not answer is given up.
		const suggested = new Set(); // urls that are being dialed
		mesh.hear.opt = function (msg, peer) {
			if (!msg || msg.ok) {
				return;
			}
			if (!hasOwn.call(msg, 'opt') || !Object.plain(msg.opt) || !hasOwn.call(msg.opt, 'peers')) {
				return;
			}
			const peerUrl = msg.opt.peers;
			if (!peerUrl || typeof peerUrl !== 'string') {
				return;
			}
			if (opt.fence && opt.fence({ url: peerUrl })) {
				return;
			}
			if (suggested.has(peerUrl) || axe.relays().length + suggested.size >= MAX_RELAYS) {
				return;
			}
			const isSpare = [...spares.values()].some((peers) => [...peers].some((spare) => spare.url === peerUrl));
			if (hasOwn.call(opt.peers, peerUrl) || isSpare) {
				return;
			}
			const dialed = { id: peerUrl, url: peerUrl, retry: 9 };
			suggested.add(peerUrl);
			mesh.hi(dialed);
			setTimeout(() => {
				suggested.delete(peerUrl);
				if (!dialed.met && dialed.wire) {
					mesh.bye(dialed);
				}
			}, opt.lack || 9000);
			if (peer) {
				mesh.say({ dam: 'opt', ok: 1, '@': msg['#'] }, peer);
			}
		};

		// Saves the urls of connected relays in root.stats (lib/stats), 9 seconds after the last
		// change. They are connected again on the next start, below.
		axe.stay = function () {
			clearTimeout(axe.stay.to);
			axe.stay.to = setTimeout(() => {
				const stay = root.stats && root.stats.stay;
				if (!stay) {
					return;
				}
				const urls = {};
				Object.keys(axe.up).forEach((pid) => {
					const upPeer = axe.up[pid];
					if (upPeer.url) {
						urls[upPeer.url] = {};
					}
				});
				(stay.axe = stay.axe || {}).up = urls;
			}, 1000 * 9);
		};
		setTimeout(() => {
			const stay = root.stats && root.stats.stay && root.stats.stay.axe;
			let saved = stay && stay.up;
			if (!saved) {
				return;
			}
			if (!(saved instanceof Array)) {
				saved = Object.keys(saved);
			}
			scheduler.each(saved, (url) => {
				mesh.hear.opt({ opt: { peers: url } });
			});
		}, 1000);
	})();

	(function () {
		// RESUB: a relay that restarted has forgotten what we asked it for, and we missed what it heard while we
		// were not connected. So ask again for everything that our other peers are subscribed to, and tell the
		// relay that we dialed to do the same. It does so once it knows that we are a relay (see UP): the
		// requests show what all our peers are subscribed to, which is not for any client that asks.
		const waiting = new Set();
		let isRunning = false;

		root.on('hi', function (peer) {
			this.to.next(peer);
			if (!peer.url) {
				return;
			}
			resubscribe(peer);
			mesh.say({ dam: 'resub' }, peer);
		});
		mesh.hear.resub = function (msg, peer) {
			peer.resubAsked = peer.met;
			answerResub(peer);
		};
		root.on('relay', function (peer) {
			this.to.next(peer);
			answerResub(peer);
		});
		function answerResub(peer) {
			// Once per connection, as it can be a lot of work.
			if (!peer.met || peer.resubAsked !== peer.met || peer.resubAt === peer.met || !axe.isRelay(peer)) {
				return;
			}
			peer.resubAt = peer.met;
			resubscribe(peer);
		}

		// One peer at a time, a few requests per turn.
		function resubscribe(peer) {
			waiting.add(peer);
			if (isRunning) {
				return;
			}
			isRunning = true;
			(function next() {
				const [target] = waiting;
				if (!target) {
					isRunning = false;
					return;
				}
				waiting.delete(target);
				scheduler.each(
					wantedFrom(target),
					(get) => {
						if (!target.wire) {
							return true; // stop
						}
						const id = String.random(9);
						dup.track(id).resub = get;
						mesh.say({ '#': id, get }, target);
					},
					next
				);
			})();
		}

		// The GETs for everything that our connected peers, other than `target`, are subscribed to.
		function wantedFrom(target) {
			const wanted = new Map();
			Object.keys(opt.peers).forEach((id) => {
				const peer = opt.peers[id];
				if (!peer || peer === target || !peer.wire || !peer.sub || (peer.pid && peer.pid === target.pid)) {
					return;
				}
				Object.maps(peer.sub).forEach((soul) => {
					if (typeof soul !== 'string' || !soul) {
						return;
					}
					if (!wanted.has(soul)) {
						wanted.set(soul, new Set());
					}
					Object.maps(peer.sub.get(soul)).forEach((key) => wanted.get(soul).add(key));
				});
			});
			const gets = [];
			wanted.forEach((keys, soul) => {
				if (keys.has('')) {
					gets.push({ '#': soul });
					return;
				}
				keys.forEach((key) => typeof key === 'string' && gets.push({ '#': soul, '.': key }));
			});
			return gets;
		}

		// A relay dials its peers when it starts. Otherwise it would only do so when it has something to ask,
		// and until then miss what they send. Without a web server this is a client, which connects when needed.
		setTimeout(() => {
			if (!opt.web) {
				return;
			}
			Object.keys(opt.peers || '').forEach((id) => {
				const peer = opt.peers[id];
				if (peer && peer.url && !peer.wire) {
					mesh.wire(peer);
				}
			});
		}, 1);
	})();

	setTimeout(() => {
		require('./service')(root);
	}, 9);

	(function () {
		// MOB: with more than opt.mob connections, the peers that came last are told which other relays to
		// use, and are then dropped. They leave us for good (mesh.hear.mob in gun.js), and come back when the
		// other relay does not answer. Relays are never sent away, and do not move themselves.
		// TODO: the limit could also depend on RAM or CPU load.
		// TODO: should be based on ulimit; some clouds have limits as low as 10K.
		opt.mob = opt.mob || parseFloat((opt.env || '').MOB) || 999999;
		// A client is given this long to show that it is a relay after all.
		const MOB_WAIT = 1000;
		let leaving = 0;

		// TODO: lib/fence changes mob (or axe/dam/mesh); abstract this so that neither has to know
		// about the other.

		if (opt.web) {
			mesh.hear.mob = function () {};
		}
		root.on('hi', function (peer) {
			this.to.next(peer);
			// Never drop peers that we connect to ourselves.
			if (peer.url) {
				return;
			}
			if (opt.mob >= mesh.near - leaving) {
				return;
			}
			const met = peer.met;
			setTimeout(function check() {
				if (!peer.wire || peer.met !== met || axe.isRelay(peer)) {
					return;
				}
				// It says that it is a relay: we will know soon.
				if (peer.keyHeard && Date.now() - met < MOB_WAIT * 5) {
					setTimeout(check, MOB_WAIT);
					return;
				}
				// Others may have left meanwhile.
				if (opt.mob >= mesh.near - leaving) {
					return;
				}
				const peers = Object.create(null);
				let any = 0;
				axe.relays().forEach((url) => {
					if (!(opt.fence && opt.fence({ url }))) {
						peers[url] = {};
						any = 1;
					}
				});
				// Nowhere to send it.
				if (!any) {
					return;
				}
				// When the other relays are full as well, the peer comes back, and waits longer each time.
				mesh.say({ dam: 'mob', mob: mesh.near, peers }, peer);
				leaving++;
				// Give the message time to arrive.
				setTimeout(() => {
					leaving--;
					if (peer.wire && peer.met === met) {
						mesh.bye(peer);
					}
				}, 99);
			}, MOB_WAIT);
		});
	})();

	(function () {
		// TAG: peers can ask us to email a link to someone who was tagged. Links are collected per
		// address and sent in one email per day, or per `rate` as set through the key in the email. A rate of 0
		// means no more mail, until another rate is set. All of this is in memory: a restart forgets it.
		// Off unless the operator lists who may get mail in the environment variable EMAIL_TAG: addresses and
		// domains, such as `me@example.com, @example.org`. `*` lets any peer send mail to anyone.
		const email = require('./email');
		// Email is not installed or configured.
		if (!email || email.err) {
			return;
		}
		const allowed = ('' + ((opt.env || '').EMAIL_TAG || ''))
			.toLowerCase()
			.split(/[\s,]+/)
			.filter(Boolean);
		if (!allowed.length) {
			return;
		}
		const isAllowed = (address) =>
			allowed.some(
				(entry) => entry === '*' || entry === address || (entry[0] === '@' && address.endsWith(entry))
			);
		const clientAddress = require('./attempts').address;
		const mailedAt = new Map(); // client address -> time
		const MAX_DELAY = 2147483647; // setTimeout fires at once when it is longer
		const THREAD = '<123456789.8765@example.com>';
		const MAX_RECIPIENTS = 1000; // without those who want no mail: they must not be forgotten
		const MUTE = [0, '0', Infinity, 'Infinity', null]; // JSON turns Infinity into null
		const recipients = Object.create(null);
		const key = Object.create(null);
		mesh.hear.tag = function (msg, peer) {
			if (!msg) {
				return;
			}
			if (typeof msg.key === 'string' && hasOwn.call(key, msg.key)) {
				setRate(key[msg.key], msg.rate);
				return;
			}
			if (
				typeof msg.src !== 'string' ||
				typeof msg.email !== 'string' ||
				msg.email.length > 254 ||
				msg.src.length > 2048
			) {
				return;
			}
			// ReDoS-safe: length <= 254, single '@' anchor, no nested quantifiers.
			if (!/^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/i.test(msg.email)) {
				return;
			}
			msg.email = msg.email.toLowerCase(); // or one person could be mailed once per spelling
			if (!isAllowed(msg.email)) {
				mesh.say({ dam: 'tag', err: 'not allowed' }, peer);
				return;
			}
			// One notification per client every 2 minutes, also when it connects again.
			const client = clientAddress(peer.wire);
			if (Date.now() < (mailedAt.get(client) || 0) + 1000 * 60 * 2) {
				mesh.say({ dam: 'tag', err: 'too fast' }, peer);
				return;
			}
			// ReDoS-safe: length <=2048, single \s char class; throws if invalid URL.
			let link;
			try {
				link = new URL((msg.src = msg.src.trim().split(/\s/, 1)[0]));
			} catch (error) {
				return;
			}
			if (link.protocol !== 'http:' && link.protocol !== 'https:') {
				return;
			}
			if (!hasOwn.call(recipients, msg.email)) {
				const mailed = Object.keys(recipients).filter((address) => !recipients[address].muted);
				if (mailed.length >= MAX_RECIPIENTS) {
					// Full: forget someone without waiting links and without a rate of their own.
					const idle = mailed.find((address) => !recipients[address].batch && !recipients[address].rate);
					if (!idle) {
						return;
					}
					delete key[recipients[idle].key];
					delete recipients[idle];
				}
				recipients[msg.email] = { go: Object.create(null) };
			}
			const recipient = recipients[msg.email];
			if (
				!recipient.muted &&
				Object.keys(recipient.go).length >= 100 &&
				!hasOwn.call(recipient.go, '' + link)
			) {
				return;
			}
			if (mailedAt.size >= 10000) {
				mailedAt.delete(mailedAt.keys().next().value); // the oldest
			}
			mailedAt.delete(client);
			mailedAt.set(client, Date.now());
			// Nothing tells the sender that this address wants no mail.
			if (recipient.muted) {
				return;
			}
			recipient.go['' + link] = 1; // only kept in memory for now
			if (recipient.batch) {
				return;
			}
			recipient.key = recipient.key || require('crypto').randomBytes(12).toString('hex');
			key[recipient.key] = recipient;
			recipient.batch = setTimeout(
				() => {
					const links = Object.keys(recipient.go);
					// Links that come from now on are for the next mail.
					recipient.batch = null;
					recipient.go = Object.create(null);
					email.send(
						{
							from:
								typeof process !== 'undefined' && process.env && hasOwn.call(process.env, 'EMAIL')
									? process.env.EMAIL
									: undefined,
							to: msg.email,
							subject: 'Notification:',
							text:
								'Someone or a bot tagged you at: (⚠️ only click link if you recognize & trust it ⚠️)\n' +
								'[to unsubscribe, run this in the console of a page that uses GUN with this relay:\n' +
								"gun.back('opt.mesh').say({dam: 'tag', key: '" +
								recipient.key +
								"', rate: 0})\n" +
								'For mail again, use the milliseconds between two mails as the rate, such as 86400000 for a day. ' +
								'Or mute this thread by tapping the top most "⋮" button and clicking mute]\n\n' +
								links.join('\n'), // at most 100, see above
							// Always the same, so that mail programs show all of these mails as one thread.
							'in-reply-to': THREAD,
							references: THREAD
						},
						(err) => {
							if (err) {
								console.log('email TAG:', err);
							}
						}
					);
				},
				recipient.rate || 1000 * 60 * 60 * 24
			);
		};
		// Someone used the key in their mail to say how often they want one.
		function setRate(recipient, rate) {
			if (MUTE.includes(rate)) {
				recipient.muted = true;
				clearTimeout(recipient.batch);
				recipient.batch = null;
				recipient.go = Object.create(null);
				return;
			}
			const isValid = typeof rate === 'number' && isFinite(rate) && rate > 0;
			// A mistake must not turn mail on again.
			if (recipient.muted && !isValid) {
				return;
			}
			recipient.muted = false;
			recipient.rate = Math.min(Math.max(isValid ? rate : 1000 * 60 * 15, 1000 * 60), MAX_DELAY);
		}
	})();
}

// Object.Map is the native Map, or a minimal replacement for old environments.
// Object.maps(map) returns the keys of a Map or a plain object.
(function () {
	const from = Array.from;
	Object.maps = function (map) {
		if (from && map instanceof Map) {
			return from(map.keys());
		}
		if (map instanceof Object.Map) {
			map = map.s;
		}
		return Object.keys(map);
	};
	if (from) {
		return (Object.Map = Map);
	}
	(Object.Map = function () {
		this.s = Object.create(null);
	}).prototype = {
		set: function (key, value) {
			this.s[key] = value;
			return this;
		},
		get: function (key) {
			return this.s[key];
		},
		delete: function (key) {
			delete this.s[key];
		}
	};
})();
