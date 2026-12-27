;(function(){

const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
let hasOwn;
let noop;
require('./shim');

// Transport-agnostic peer mesh. Transports call mesh.hi(peer) / mesh.hear(raw, peer) / mesh.bye(peer);
// the root's 'out' events are sent via mesh.say. opt.max limits message size, opt.pack sets
// the batch size, opt.puff the messages handled per turn and opt.gap the batching delay.
function Mesh(root) {
	let hear;
	let stringify;
	const mesh = function () {};
	const opt = root.opt || {};
	opt.log = opt.log || console.log;
	opt.gap = opt.gap || opt.wait || 0;
	opt.max = opt.max || (opt.memory ? opt.memory * 999 * 999 : 300000000) * 0.3;
	opt.pack = opt.pack || opt.max * 0.01 * 0.01;
	opt.puff = opt.puff || 9;
	const runInTurn = scheduler.turn || setTimeout;
	const parse =
		opt.parseAsync ||
		JSON.parseAsync ||
		function (text, callback, reviver) {
			const startedAt = Date.now();
			try {
				callback(undefined, JSON.parse(text, reviver), stringify.sucks(Date.now() - startedAt));
			} catch (e) {
				callback(e);
			}
		};
	stringify =
		opt.stringifyAsync ||
		JSON.stringifyAsync ||
		function (value, callback, replacer, space) {
			const startedAt = Date.now();
			try {
				callback(
					undefined,
					JSON.stringify(value, replacer, space),
					stringify.sucks(Date.now() - startedAt)
				);
			} catch (e) {
				callback(e);
			}
		};
	stringify.sucks = function (elapsedMs) {
		if (elapsedMs > 99) {
			console.log('Warning: JSON blocking CPU detected. Add `gun/lib/yson.js` to fix.');
			stringify.sucks = noop;
		}
	};

	const dup = root.dup;
	const checkDuplicate = dup.check;
	const trackMessage = dup.track;

	// Raw input from a peer. Rejects oversized messages. A JSON array is a batch, handled
	// opt.puff messages per turn. An object or JSON object string goes to hear.one.
	hear = mesh.hear = function (raw, peer) {
		if (!raw) {
			return;
		}
		if (opt.max <= raw.length) {
			return mesh.say({ dam: '!', err: 'Message too big!' }, peer);
		}
		if (mesh === this) {
			hear.d += raw.length || 0;
			++hear.c;
		} // statistics
		const heardAt = (peer.SH = Date.now());
		const firstChar = raw[0];
		let msg;
		if (firstChar === '[') {
			parse(raw, (err, messages) => {
				if (err || !messages) {
					return mesh.say({ dam: '!', err: 'DAM JSON parse error.' }, peer);
				}
				if (console.STAT) {
					console.STAT(Date.now(), messages.length, '# on hear batch');
				}
				const messagesPerTurn = opt.puff;
				(function hearNext() {
					const turnStartedAt = Date.now();
					let index = 0;
					let message;
					while (index < messagesPerTurn && (message = messages[index++])) {
						mesh.hear(message, peer);
					}
					messages = messages.slice(index); // slicing after is faster than shifting during.
					if (console.STAT) {
						console.STAT(turnStartedAt, Date.now() - turnStartedAt, 'hear loop');
					}
					flush(peer); // force send all synchronously batched acks.
					if (!messages.length) {
						return;
					}
					runInTurn(hearNext, 0);
				})();
			});
			raw = ''; // let the text be garbage collected
			return;
		}
		if (firstChar === '{' || ((raw['#'] || Object.plain(raw)) && (msg = raw))) {
			if (msg) {
				return hear.one(msg, peer, heardAt);
			}
			parse(raw, (err, msg) => {
				if (err || !msg) {
					return mesh.say({ dam: '!', err: 'DAM JSON parse error.' }, peer);
				}
				hear.one(msg, peer, heardAt);
			});
		}
	};
	// Names an answer to `requestId`, to recognize the same data when it comes again. The hash alone has only
	// 32 bits: of the 11,000 parts of a node with 100,000 fields, two have the same hash in 1 of 70 reads,
	// and one of them would be dropped. So this also says which fields are in it.
	function answerId(requestId, msg) {
		const name = requestId + msg['##'];
		const put = msg.put;
		if (!put || typeof put !== 'object') {
			return name;
		}
		const souls = Object.keys(put);
		const soul = first(souls);
		const node = put[soul];
		const keys = node && typeof node === 'object' ? Object.keys(node) : [];
		return [name, souls.length, shorten(soul), keys.length, shorten(first(keys))].join('|');
	}
	// The first name in sorted order: storage and memory may list the same fields in another order.
	function first(names) {
		let lowest;
		for (const name of names) {
			if (name !== '_' && (lowest === undefined || name < lowest)) {
				lowest = name;
			}
		}
		return lowest || '';
	}
	function shorten(name) {
		return name.length > 99 ? name.length + ':' + String.hash(name) : name;
	}
	// Older peers know an answer by request and hash only, and drop another part that has the same hash.
	// So when we sent that hash for other data already, this one gets another hash.
	function distinctHash(requestId, hash, answer) {
		let distinct = hash;
		for (let i = 0; i < 9; i++) {
			const name = requestId + '##' + distinct;
			const sent = dup.s[name];
			if (!sent || sent.answer === answer) {
				dup.track(name).answer = answer;
				return distinct;
			}
			distinct = String.hash(answer + '|' + i) || 1;
		}
		return hash;
	}
	// Handle one message: assign or keep its id, drop duplicates (also by ack+hash), record the
	// peer it came from (msg._.via) and the peers it was already sent to ('><'). DAM control
	// messages (msg.dam) go to mesh.hear[dam] handlers; everything else goes to root 'in'.
	// Note that `startedAt` is only used for debug statistics.
	hear.one = function (msg, peer, startedAt) {
		let id;
		let ackHash;
		let debug;
		if (msg.DBG) {
			msg.DBG = debug = { DBG: msg.DBG };
		}
		if (debug) {
			debug.h = startedAt;
		}
		if (debug) {
			debug.hp = Date.now();
		}
		id = msg['#'];
		if (typeof id !== 'string' || !id || !hasOwn.call(msg, '#')) {
			id = msg['#'] = String.random(9);
		}
		if (msg['@'] !== undefined && typeof msg['@'] !== 'string' && hasOwn.call(msg, '@')) {
			delete msg['@'];
		}
		let field = checkDuplicate(id);
		if (field) {
			// Heard before, from another peer. Routing may still want to know that this peer sent it too.
			if (mesh.again) {
				mesh.again(msg, peer);
			}
			return;
		}
		const hash = msg['##'];
		// When C and D both reply to B with the same data their message ids differ, but the hash is
		// the same, so B can drop the second. Also skip a GET whose sender already has this data.
		if (hash && (field = msg['@'] || (msg.get && id)) && dup.check((ackHash = answerId(field, msg)))) {
			return;
		}
		(msg._ = function () {}).via = mesh.leap = peer;
		// Peers it was already sent to.
		field = msg['><'];
		if (typeof field === 'string' && field && hasOwn.call(msg, '><')) {
			// Up to 9 names; the sender lists 7 at most. (Cutting the text at 99 characters, as before, lost
			// most of a list of urls, and the peers in it got the message a second time.)
			field
				.slice(0, 2048)
				.split(',', 9)
				.forEach(
					function (peerId) {
						this[peerId] = 1;
					},
					(msg._.yo = Object.create(null))
				);
		}
		// DAM control message: handled here, never passed on.
		field = msg.dam;
		if (field && hasOwn.call(msg, 'dam')) {
			(trackMessage(id) || {}).via = peer;
			if (
				typeof field === 'string' &&
				typeof (field = mesh.hear[field]) === 'function' &&
				hasOwn.call(mesh.hear, msg.dam)
			) {
				field(msg, peer, root);
			}
			return;
		}
		field = msg.ok;
		if (field) {
			msg._.near = field['/'];
		}
		startedAt = Date.now();
		if (debug) {
			debug.is = startedAt;
		}
		peer.SI = id;
		trackMessage.ed = function (trackedId) {
			if (id !== trackedId) {
				return;
			}
			trackMessage.ed = 0;
			trackedId = dup.s[id];
			if (!trackedId) {
				return;
			}
			trackedId.via = peer;
			if (msg.get) {
				trackedId.it = msg;
			}
		};
		root.on('in', (mesh.last = msg));
		if (mesh.fix && mesh.fix.hear) {
			mesh.fix.hear(msg, peer);
		}
		if (debug) {
			debug.hd = Date.now();
		}
		if (console.STAT) {
			console.STAT(startedAt, Date.now() - startedAt, msg.get ? 'msg get' : msg.put ? 'msg put' : 'msg');
		}
		trackMessage(id); // in case the 'in' handlers did not track it
		if (ackHash) {
			trackMessage(ackHash);
		}
		mesh.leap = mesh.last = null; // WARNING: mesh.leap could be buggy.
	};
	hear.c = hear.d = 0;

	(function () {
		let isBroadcasting;
		let lostAckCount = 0;

		// Hash the message's data (keys sorted, 32KB per turn), store it as '##' and then send the message.
		mesh.hash = function (msg, peer) {
			let fullText;
			let remaining;
			let hashSoFar;
			const startedAt = Date.now();
			stringify(
				msg.put,
				function hashChunk(err, text) {
					if (err) {
						opt.log('DAM JSON stringify error', err);
						return;
					}
					const chunk = (remaining || (remaining = fullText = text || '')).slice(0, 32768); // 32KB
					hashSoFar = String.hash(chunk, hashSoFar);
					remaining = remaining.slice(32768);
					if (remaining) {
						runInTurn(hashChunk, 0);
						return;
					}
					if (console.STAT) {
						console.STAT(startedAt, Date.now() - startedAt, 'say json+hash');
					}
					msg._.$put = fullText;
					msg['##'] = hashSoFar || 1; // 0 would count as not hashed, and never be sent
					mesh.say(msg, peer);
					delete msg._.$put;
				},
				sortKeys
			);
		};
		function sortKeys(key, value) {
			let sorted;
			if (!value || typeof value !== 'object' || Array.isArray(value)) {
				return value;
			}
			Object.keys(value)
				.sort()
				.forEach(copyKey, { to: (sorted = Object.create(null)), on: value });
			return sorted;
		}
		function copyKey(key) {
			this.to[key] = this.on[key];
		}

		// Send a message. Acks carrying data are hashed first (mesh.hash). Acks go back to the peer the
		// request came from (via dup); lost acks are dropped. Serializes once (meta.raw). With no peer,
		// it broadcasts to all opt.peers 9 per turn. It skips a peer that just got it, sent it, or is
		// listed in '><'. Sends the first message straight away, then batches until flush.
		mesh.say = function (msg, peer) {
			let scratch;
			// When called as a listener of root 'out', pass the message on first.
			const nextListener = (this || '').to;
			if (nextListener && nextListener.next) {
				nextListener.next(msg);
			}
			if (!msg) {
				return false;
			}
			let id;
			const ack = msg['@'];
			const meta = msg._ || (msg._ = function () {});
			const debug = msg.DBG;
			let startedAt = Date.now();
			meta.y = meta.y || startedAt;
			if (!peer) {
				if (debug) {
					debug.y = startedAt;
				}
			}
			id = msg['#'];
			if (!id) {
				id = msg['#'] = String.random(9);
			}
			if (!isBroadcasting) {
				const tracked = trackMessage(id);
				if (!meta.via && tracked && mesh.fix && mesh.fix.say) {
					mesh.fix.say(id, msg, tracked, ack);
				}
			}
			// Only answers are hashed, not broadcasts.
			const hash = msg['##'];
			if (!hash && msg.put !== undefined && !meta.via && ack) {
				mesh.hash(msg, peer);
				return;
			}
			// An ack goes back to the peer that asked. WARNING: the mesh.leap fallback could be buggy.
			if (!peer && ack) {
				const asked = dup.s[ack] || '';
				peer = asked.via || ((asked.it || '')._ || '').via;
				if (!peer && ack === (mesh.last || '')['#']) {
					peer = mesh.leap;
				}
			}
			if (!peer && ack) {
				// Still no peer, so the route back got lost.
				// We asked this ourselves: nothing to send.
				if (dup.s[ack]) {
					return;
				}
				if (console.STAT) {
					console.STAT(Date.now(), ++lostAckCount, 'total no peer to ack to');
				}
				return false;
				// Sending it to all peers would waste bandwidth. Dropping it makes the sender ask again. (Strictly
				// speaking that is wrong for a mesh.)
			}
			// Our "not found" is useless if a relay already had data.
			if (ack && !msg.put && !hash && ((dup.s[ack] || '').it || '')['##']) {
				return false;
			}
			if (!peer && mesh.way) {
				return mesh.way(msg);
			}
			if (debug) {
				debug.yh = Date.now();
			}
			const raw = meta.raw;
			if (!raw) {
				mesh.raw(msg, peer);
				return;
			}
			if (debug) {
				debug.yr = Date.now();
			}
			if (!peer || !peer.id) {
				if (!Object.plain(peer || opt.peers)) {
					return false;
				}
				startedAt = Date.now();
				const allPeers = opt.peers;
				let peerKeys = Object.keys(peer || opt.peers || {});
				if (console.STAT) {
					console.STAT(startedAt, Date.now() - startedAt, 'peer keys');
				}
				(function sayNext() {
					const turnStartedAt = Date.now();
					isBroadcasting = 1;
					const previousRaw = meta.raw;
					meta.raw = raw; // PERF: reuse the serialized text for every peer
					let index = 0;
					let target;
					while (index < 9 && (target = (peerKeys || '')[index++])) {
						target = allPeers[target] || (peer || '')[target];
						if (!target) {
							continue;
						}
						mesh.say(msg, target);
					}
					meta.raw = previousRaw;
					isBroadcasting = 0;
					peerKeys = peerKeys.slice(index); // slicing after is faster than shifting during.
					if (console.STAT) {
						console.STAT(turnStartedAt, Date.now() - turnStartedAt, 'say loop');
					}
					if (!peerKeys.length) {
						return;
					}
					runInTurn(sayNext, 0);
					if (ack) {
						trackMessage(ack);
					} // keep the route back alive
				})();
				return;
			}
			// From here on there is one peer to send to.
			if (!peer.wire && mesh.wire) {
				mesh.wire(peer);
			}
			// just sent to this peer
			if (id === peer.last) {
				return;
			}
			peer.last = id;
			// never send a message back to where it came from
			if (peer === meta.via) {
				return false;
			}
			scratch = meta.yo;
			if (scratch && (scratch[peer.url] || scratch[peer.pid] || scratch[peer.id])) {
				return false;
			}
			if (console.STAT) {
				console.STAT(startedAt, ((debug || meta).yp = Date.now()) - (meta.y || startedAt), 'say prep');
			}
			if (!isBroadcasting && ack) {
				trackMessage(ack);
			} // a long streamed reply must keep its request alive
			if (peer.batch) {
				peer.tail = (scratch = peer.tail || 0) + raw.length;
				if (peer.tail <= opt.pack) {
					peer.batch += (scratch ? ',' : '') + raw;
					return;
				}
				flush(peer);
			}
			peer.batch = '['; // marks the batch as open
			const batchedAt = Date.now();
			setTimeout(() => {
				if (console.STAT) {
					console.STAT(batchedAt, Date.now() - batchedAt, '0ms TO');
				}
				flush(peer);
			}, opt.gap); // the first message goes out at once, only those right after it wait
			send(raw, peer);
			if (console.STAT && ack === peer.SI) {
				console.STAT(startedAt, Date.now() - peer.SH, 'say ack');
			}
		};
		mesh.say.c = mesh.say.d = 0;
		// WARNING: the text of a very large message once caused an out-of-memory crash here.
		// Serialize msg to JSON (cached in meta.raw), then call say again. Drops duplicate acks by hash,
		// adds a '><' list of up to 7 peers for broadcasts and lowers the ok['@'] hop count.
		// If the put was already stringified it is spliced in rather than encoded again.
		mesh.raw = function (msg, peer) {
			let scratch;
			if (!msg) {
				return '';
			}
			const meta = msg._ || {};
			scratch = meta.raw;
			if (scratch) {
				return scratch;
			}
			if (typeof msg === 'string') {
				return msg;
			}
			const hash = msg['##'];
			const ack = msg['@'];
			if (hash && ack) {
				// Memory and storage may both answer the same request: drop the duplicate. Not for messages
				// from other peers, because those were already tracked when they were heard.
				const answer = answerId(ack, msg);
				if (!meta.via && checkDuplicate(answer)) {
					return false;
				}
				const asked = dup.s[ack] || '';
				scratch = asked.it;
				if (scratch) {
					// The asker already has this exact data.
					if (hash === scratch['##'] && (!asked.first || asked.first === answer)) {
						return false;
					}
					// Tell later repliers what was already answered. NOTE: only works for the first chunk of a
					// streamed reply; later chunks are still sent and deduplicated by the receiver.
					if (!scratch['##']) {
						scratch['##'] = hash;
						asked.first = answer;
					}
				}
				msg['##'] = distinctHash(ack, hash, answer);
			}
			// Name the peers that get this message now, so that they do not send it to each other. Only
			// those: one that is offline, or that routing (mesh.way) left out, still has to get it from them.
			const receivers = peer && peer.id ? undefined : peer || opt.peers;
			if (receivers && !msg.dam && !msg['@']) {
				const names = [];
				for (const key in receivers) {
					const receiver = opt.peers[key] || receivers[key];
					if (receiver && receiver.met) {
						names.push(receiver.url || receiver.pid || receiver.id);
					}
					if (names.length > 6) {
						break;
					}
				}
				if (names.length > 1) {
					msg['><'] = names.join();
				}
			}
			if (msg.put && (scratch = msg.ok)) {
				msg.ok = {
					'@': (scratch['@'] || 1) - 1,
					'/': scratch['/'] == msg._.near ? mesh.near : scratch['/']
				};
			}
			const putText = meta.$put;
			if (putText) {
				scratch = Object.create(null);
				Object.keys(msg).forEach((key) => {
					if (key !== 'put') {
						scratch[key] = msg[key];
					}
				});
				stringify(scratch, (err, raw) => {
					if (err) {
						opt.log('DAM JSON stringify error', err);
						return;
					}
					const startedAt = Date.now();
					onSerialized(
						undefined,
						(raw =
							raw === '{}' ? '{"put":' + putText + '}' : raw.slice(0, -1) + ',"put":' + putText + '}')
					);
					if (console.STAT) {
						console.STAT(startedAt, Date.now() - startedAt, 'say slice');
					}
				});
				return;
			}
			stringify(msg, onSerialized);
			function onSerialized(err, raw) {
				if (err) {
					opt.log('DAM JSON stringify error', err);
					return;
				}
				meta.raw = raw;
				mesh.say(msg, peer);
			}
		};
	})();

	// Send any batched messages for this peer as one JSON array.
	function flush(peer) {
		let batch = peer.batch;
		const isText = typeof batch === 'string';
		if (isText) {
			batch += ']';
		}
		peer.batch = peer.tail = null;
		if (!batch) {
			return;
		}
		if (isText ? batch.length < 3 : !batch.length) {
			return;
		}
		if (!isText) {
			try {
				batch = batch.length === 1 ? batch[0] : JSON.stringify(batch);
			} catch (e) {
				return opt.log('DAM JSON stringify error', e);
			}
		}
		if (!batch) {
			return;
		}
		send(batch, peer);
	}
	// Hand the text to the transport, or queue it until the peer is connected.
	function send(raw, peer) {
		try {
			const wire = peer.wire;
			if (peer.say) {
				peer.say(raw);
			} else if (wire.send) {
				wire.send(raw);
			}
			mesh.say.d += raw.length || 0;
			++mesh.say.c; // statistics
		} catch (e) {
			// Not connected: keep it for mesh.hi(). A peer that never comes back must not fill the memory,
			// so the oldest messages go first. lib/resync.js sends writes again that were lost this way.
			const queue = peer.queue || (peer.queue = []);
			queue.push(raw);
			if (queue.length > (opt.queue || 9999)) {
				queue.shift();
			}
		}
	}

	mesh.near = 0;
	// Peer connected (or opening): register it in opt.peers, do the DAM '?' pid handshake for
	// peers without an id, emit root 'hi' on first connect and send any queued messages.
	mesh.hi = function (peer) {
		const wire = peer.wire;
		let pending;
		if (!wire) {
			mesh.wire((peer.length && { url: peer, id: peer }) || peer);
			return;
		}
		if (peer.url && mesh.fix && mesh.fix.up) {
			mesh.fix.up();
		}
		if (peer.id) {
			opt.peers[peer.url || peer.id] = peer;
		} else {
			pending = peer.id = peer.id || peer.url || String.random(9);
			mesh.say({ dam: '?', pid: root.opt.pid }, (opt.peers[pending] = peer));
			delete dup.s[peer.last]; // see https://gun.eco/docs/DAM#self
		}
		if (!peer.met) {
			mesh.near++;
			peer.met = Date.now();
			root.on('hi', peer);
		}
		// Send what was queued while the peer was offline.
		pending = peer.queue;
		peer.queue = [];
		scheduler.each(
			pending || [],
			(msg) => {
				send(msg, peer);
			},
			0,
			9
		);
	};
	// Peer disconnected.
	mesh.bye = function (peer) {
		const metAt = peer.met;
		delete peer.met;
		if (metAt) {
			--mesh.near;
			// Running average of how long peers stay connected, for lib/stats.js.
			const connectedMs = Date.now() - metAt;
			mesh.bye.time = ((mesh.bye.time || connectedMs) + connectedMs) / 2;
		}
		root.on('bye', peer);
	};
	// Built-in DAM control handlers: '!' logs a remote error, '?' exchanges peer ids (pid),
	// 'mob' asks us to move to another relay (a relay itself ignores it, see lib/axe.js).
	mesh.hear['!'] = function (msg) {
		opt.log('Error:', msg.err);
	};
	mesh.hear['?'] = function (msg, peer) {
		if (msg.pid) {
			if (!peer.pid) {
				peer.pid = msg.pid;
			}
			if (msg['@']) {
				return;
			}
		}
		mesh.say({ dam: '?', pid: opt.pid, '@': msg['#'] }, peer);
		delete dup.s[peer.last]; // see https://gun.eco/docs/DAM#self
	};
	// A relay that is full tells us which other relays to use, and closes our connection.
	// Only a relay that we dialed can send us on. We leave it for good, or we would come back to it at
	// once; when the new relay cannot be reached, we return to it.
	const MOB_MEMORY = 1000 * 60;
	const movedFrom = Object.create(null); // url -> time that it sent us on, or could not be reached
	mesh.hear.mob = function (msg, peer) {
		if (!peer.url || !Object.plain(msg.peers) || opt.peers[peer.url] !== peer) {
			return;
		}
		const now = Date.now();
		movedFrom[peer.url] = now;
		const choices = Object.keys(msg.peers)
			.slice(0, 99)
			.filter(
				(url) =>
					/^(https?|wss?):\/\/[^\s/]+/i.test(url) &&
					url.length < 2048 &&
					!hasOwn.call(opt.peers, url) &&
					!(now - movedFrom[url] < MOB_MEMORY) &&
					!(opt.fence && opt.fence({ url }))
			);
		const chosenUrl = choices[(Math.random() * choices.length) >> 0];
		if (!chosenUrl) {
			// Every relay that we know of is full. Ask this one again, less and less often.
			peer.wait = Math.min((peer.wait || 999) * 2, MOB_MEMORY);
			peer.waitSince = now;
			return;
		}
		const backUrl = peer.url;
		peer.moved = chosenUrl; // gun/axe.js: do not look for another relay
		delete opt.peers[backUrl];
		mesh.bye(peer);
		const chosen = (opt.peers[chosenUrl] = { id: chosenUrl, url: chosenUrl });
		mesh.hi(chosen);
		setTimeout(() => {
			if (chosen.met || opt.peers[chosenUrl] !== chosen) {
				return;
			}
			// The new relay does not answer: return, and ask for another one.
			movedFrom[chosenUrl] = Date.now();
			delete opt.peers[chosenUrl];
			mesh.bye(chosen);
			if (!hasOwn.call(opt.peers, backUrl)) {
				mesh.hi({ id: backUrl, url: backUrl });
			}
		}, opt.lack || 9000);
	};

	root.on('create', function (createdRoot) {
		createdRoot.opt.pid = createdRoot.opt.pid || String.random(9);
		this.to.next(createdRoot);
		mesh.say.savesNothing = true; // without peers
		createdRoot.on('out', mesh.say);
	});

	root.on('bye', function (peer, wire) {
		peer = opt.peers[peer.id || peer] || peer;
		this.to.next(peer);
		if (peer.bye) {
			peer.bye();
		} else {
			wire = peer.wire;
			if (wire && wire.close) {
				wire.close();
			}
		}
		if (!peer.url) {
			delete opt.peers[peer.id];
		}
		peer.wire = null;
	});

	const recentlyLeft = {};
	root.on('bye', function (peer, value) {
		this.to.next(peer);
		value = console.STAT;
		if (value) {
			value.peers = mesh.near;
		}
		value = peer.url;
		if (!value) {
			return;
		}
		recentlyLeft[value] = true;
		setTimeout(() => {
			delete recentlyLeft[value];
		}, opt.lack || 9000);
	});
	// On a new connection, re-send GETs for every live subscription (root.next) so the new peer
	// streams back current data (skipped when opt.super, i.e. relay servers).
	root.on('hi', function (peer, stats) {
		this.to.next(peer);
		stats = console.STAT;
		if (stats) {
			stats.peers = mesh.near;
		}
		if (mesh.fix && mesh.fix.sync) {
			mesh.fix.sync(peer);
		}
		// A relay does not ask the clients that connect to it.
		if (opt.super && !peer.url) {
			return;
		}
		const souls = Object.keys(root.next || '');
		if (souls.length > 9999 && !console.SUBS) {
			console.log(
				(console.SUBS =
					'Warning: You have more than 10K live GETs, which might use more bandwidth than your screen can show - consider `.off()`.')
			);
		}
		scheduler.each(souls, (soul) => {
			const node = root.next[soul];
			if ((node.ask || '')['']) {
				mesh.say({ get: { '#': soul } }, peer);
				return;
			}
			scheduler.each(Object.keys(node.ask || ''), (key) => {
				if (!key) {
					return;
				}
				mesh.say({ get: { '#': soul, '.': key } }, peer);
			});
		});
	});

	return mesh;
}
hasOwn = Object.prototype.hasOwnProperty;
noop = function () {};

try {
	module.exports = Mesh;
} catch (e) {}
	
}());