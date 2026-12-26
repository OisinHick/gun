// gun/lib/axe.js: the AXE relay logic for Node. Loaded by gun/axe.js; exports nothing.
//
// Instead of flooding every message to every peer, a relay with AXE remembers who asked for what
// and only forwards updates to those peers. Per root it installs:
//   - routing (mesh.way): GETs are tried on a few peers at a time, best guesses first;
//   - subscriptions: chain context.route = peers interested in a soul; peer.sub = the souls and
//     keys a peer wants (Map of soul -> Map of key -> 1, '' meaning every key);
//   - UP: connections between relays, without duplicates or connections to ourselves;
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
				if (turn % 3 == 0) {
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
		if (typeof soul === 'string') {
			chain = root.$.get(soul);
		}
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
				scheduler.each(Object.keys(tracked), (id) => {
					listener.next({ '#': msg['#'], '@': id, ok: msg.ok });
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
			if (context.skip && context.skip.has == has) {
				context.skip.now = msg['#'];
				return;
			}
			(context.skip = { now: msg['#'], has }).to = setTimeout(() => {
				scheduler.each(Object.maps(route), (peerId) => {
					let current;
					const skip = context.skip || '';
					context.skip = null;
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
					(current.back || (current.back = Object.create(null)))['' + (skip.now || msg['#'])] = 1;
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
		// UP: the relays that we have connected to, as {url} by pid.
		axe.up = Object.create(null);
		// Open connections by the pid of the other side, as Sets of peers. Peers with a url were dialed by
		// us, the others dialed us.
		const connections = new Map();
		// Peers that we dialed but closed as duplicates, by pid. Dialed again when no connection is left.
		const spares = new Map();
		const hearPid = mesh.hear['?']; // wraps a mesh internal, for performance

		// Another open connection to the same process, if there is one.
		axe.twin = function (peer) {
			return [...(connections.get(peer.pid) || [])].find((other) => other !== peer && other.wire);
		};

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
				// mesh.bye() alone would connect again to a peer that is in opt.peers.
				delete opt.peers[peer.url];
				mesh.bye(peer);
				return;
			}
			if (!connections.has(pid)) {
				connections.set(pid, new Set());
			}
			connections.get(pid).add(peer);
			if (peer.url && !axe.up[pid]) {
				axe.up[pid] = { url: peer.url };
				axe.stay();
			}
			const twin = axe.twin(peer);
			if (!twin || !(peer.url || twin.url)) {
				return; // when they dialed us twice, it is up to them
			}
			if (peer.url && twin.url) {
				drop(peer);
				return;
			}
			// Both sides dialed. Keep the connection that was dialed by the smaller pid: both sides have to
			// choose the same one, and they can hear of the two connections in a different order.
			const keepOurs = opt.pid < pid;
			drop(!!peer.url === keepOurs ? twin : peer);
		};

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
			const pid = peer.pid;
			const open = connections.get(pid);
			if (!open || !open.delete(peer)) {
				return;
			}
			const twin = axe.twin(peer);
			peer.pid = undefined; // it may have a new one when it comes back
			if (twin) {
				peer.twin = twin; // for flush()
				moveSubscriptions(peer, twin);
				return;
			}
			if (open.size) {
				return;
			}
			connections.delete(pid);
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
			// TODO: 99 is a temporary limit until benchmarked.
			const isSpare = [...spares.values()].some((peers) => [...peers].some((spare) => spare.url === peerUrl));
			if (hasOwn.call(opt.peers, peerUrl) || isSpare || Object.keys(axe.up).length >= 99) {
				return;
			}
			mesh.hi({ id: peerUrl, url: peerUrl, retry: 9 });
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
		// were not connected. So ask again for everything that our other peers are subscribed to. The relay we
		// dialed does not know that we are a relay, so tell it to do the same.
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
			// Once per connection, as it can be a lot of work.
			if (peer.resubAt === peer.met) {
				return;
			}
			peer.resubAt = peer.met;
			resubscribe(peer);
		};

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
		// MOB (work in progress, not stable yet): with more than opt.mob connections, new peers are
		// told which other relays to use and are then dropped.
		// TODO: the limit could also depend on RAM or CPU load.
		// TODO: should be based on ulimit; some clouds have limits as low as 10K.
		opt.mob = opt.mob || parseFloat((opt.env || '').MOB) || 999999;

		// TODO: lib/fence changes mob (or axe/dam/mesh); abstract this so that neither has to know
		// about the other.

		root.on('hi', function (peer) {
			this.to.next(peer);
			// Never drop peers that we connect to ourselves.
			if (peer.url) {
				return;
			}
			// TODO: BUG: mesh.near is fast but not reliable; fix it in DAM.
			const count = mesh.near;
			if (opt.mob >= count) {
				return;
			}
			const peers = Object.create(null);
			let any = 0;
			Object.keys(axe.up).forEach((pid) => {
				const upPeer = axe.up[pid];
				if (upPeer && upPeer.url && !(opt.fence && opt.fence(upPeer))) {
					peers[upPeer.url] = {};
					any = 1;
				}
			});
			if (!any) {
				return;
			}
			// TODO: BUG: endless reconnecting if there are not enough relays, e.g. :8766 sends peers
			// to :8767, which sends them back. Tell peers to retry later when the network is full.
			mesh.say({ dam: 'mob', mob: count, peers }, peer);
			// Give the message time to arrive. TODO: something faster?
			setTimeout(() => {
				mesh.bye(peer);
			}, 9);
		});
	})();

	(function () {
		// TAG: peers can ask us to email a link to someone who was tagged. Links are collected per
		// address and sent in one email per day, or per `rate` as set through the key in the email.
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
		const recipients = Object.create(null);
		const key = Object.create(null);
		mesh.hear.tag = function (msg, peer) {
			if (!msg) {
				return;
			}
			if (typeof msg.key === 'string' && hasOwn.call(key, msg.key)) {
				const rate =
					typeof msg.rate === 'number' && isFinite(msg.rate) && msg.rate > 0 ? msg.rate : 1000 * 60 * 15;
				key[msg.key].rate = Math.min(Math.max(rate, 1000 * 60), MAX_DELAY);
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
				if (Object.keys(recipients).length >= 1000) {
					// Full: forget someone without waiting links and without a rate of their own.
					const idle = Object.keys(recipients).find(
						(address) => !recipients[address].batch && !recipients[address].rate
					);
					if (!idle) {
						return;
					}
					delete key[recipients[idle].key];
					delete recipients[idle];
				}
				recipients[msg.email] = { go: Object.create(null) };
			}
			const recipient = recipients[msg.email];
			if (Object.keys(recipient.go).length >= 100 && !hasOwn.call(recipient.go, '' + link)) {
				return;
			}
			recipient.go['' + link] = 1; // only kept in memory for now
			if (mailedAt.size >= 10000) {
				mailedAt.delete(mailedAt.keys().next().value); // the oldest
			}
			mailedAt.delete(client);
			mailedAt.set(client, Date.now());
			if (recipient.batch) {
				return;
			}
			recipient.key = recipient.key || require('crypto').randomBytes(12).toString('hex');
			key[recipient.key] = recipient;
			recipient.batch = setTimeout(
				() => {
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
								'[use #' +
								recipient.key +
								' to unsubscribe please mute this thread by tapping the top most "⋮" button and clicking mute]\n\n' +
								Object.keys(recipient.go).join('\n'), // TODO: needs to be CPU scheduled
							headers: { 'message-id': '<123456789.8765@example.com>' } // fixed id, so that mail clients group all batches into one thread
						},
						(err) => {
							recipient.batch = null;
							recipient.go = Object.create(null);
							if (err) {
								console.log('email TAG:', err);
							}
						}
					);
				},
				recipient.rate || 1000 * 60 * 60 * 24
			);
		};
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
