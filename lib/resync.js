(function () {
	// gun/lib/resync.js — "mesh.fix": durable repair of writes that peers missed.
	//
	// Problem: a put sent while a peer is offline (or acked by nobody) is only
	// in local memory/storage; a peer that later replies to a GET with older
	// data (or "not found") would otherwise never learn the newer value.
	// This plugin replaces the minimal mesh.fix defined in gun.js's websocket
	// SECTION with a fuller one:
	//   - outgoing puts (fix.say -> fix.put) record every [soul, key] in a
	//     pending set fix.map (capped at fix.cap = 2000 entries), persisted
	//     to localStorage (or opt.localStorage) under key
	//     (opt.prefix || opt.file || 'gun/') + 'sync', debounced 50ms;
	//   - a peer's ack ({'@': putId, ok}) clears those entries (fix.hear);
	//   - when a peer answers one of our GETs with nothing, or with an older
	//     state than root.graph holds, we push our field back to it
	//     (fix.send: deduped per peer/soul/key/state via root.dup, queued and
	//     sent 9 per turn as {put: {soul: State.ify(...)}});
	//   - on every peer 'hi' (gun.js calls mesh.fix.sync(peer)) each pending
	//     field is re-read locally (fix.pull, via root.ask + root.on('get'))
	//     and re-offered to the peer with a GET; the reply then flows through
	//     fix.hear as above.
	// Only peers with a `url` (i.e. outbound connections we dialed) take part.
	//
	// Loading: required by lib/server.js (on by default in Node); browsers
	// must load it themselves.
	// opt.resync === false disables it. Exports module.exports = mount(root);
	// the real wiring is the Gun.on('opt') hook, which sets opt.mesh.fix:
	//   mesh.fix(soul, key, state, value, peer, getId) = fix.send — called by gun.js ham()
	//                       when an ack carries an older state than ours
	//   mesh.fix.up()     marks "peers exist" (gun.js calls it when url peers
	//                       are added / connect) so puts start being tracked
	//   mesh.fix.say / mesh.fix.hear / mesh.fix.sync — called by gun.js mesh.
	// mount() is idempotent per mesh (returns early if mesh.fix.sync exists).
	//
	// Other fields of `fix`: any = there are url peers; len = number of pending
	// fields; out = put id -> its fields, until acked or timed out; que/run =
	// send queue and whether it is being worked on; box = storage; tmr = save timer.
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
	if (!Gun) {
		return;
	}
	const State = Gun.state;
	const hasOwn = Object.prototype.hasOwnProperty;
	const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
	const schedule = scheduler.turn || setTimeout;

	Gun.on('opt', function (root) {
		this.to.next(root);
		mount(root);
	});

	// Installs the full mesh.fix on root's mesh, creating the mesh if WebSockets are available.
	function mount(root) {
		const opt = root.opt || {};
		if (opt.resync === false) {
			return;
		}
		const env = Gun.window || {};
		const WebSocketImpl = opt.WebSocket || env.WebSocket || env.webkitWebSocket || env.mozWebSocket;
		const mesh = opt.mesh || (opt.WebSocket !== false && WebSocketImpl ? (opt.mesh = Gun.Mesh(root)) : null);
		if (!mesh || (mesh.fix && mesh.fix.sync)) {
			return;
		}
		const dup = root.dup;
		const fix = Object.create(null);
		fix.key = (opt.prefix || opt.file || 'gun/') + 'sync';
		fix.map = Object.create(null);
		fix.out = Object.create(null);
		fix.que = [];
		fix.len = fix.run = fix.tmr = fix.any = 0;
		fix.cap = 2000;
		fix.up = function () {
			fix.any = 1;
		};
		if (opt.peers) {
			Object.keys(opt.peers).forEach((key) => {
				if (opt.peers[key] && opt.peers[key].url) {
					fix.any = 1;
				}
			});
		}
		// Storage for the pending set: opt.localStorage, else the browser's, else none.
		fix.box = (function () {
			const storage = opt.localStorage;
			if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
				return storage;
			}
			if (storage !== false) {
				try {
					if (typeof localStorage !== 'undefined' && localStorage) {
						return localStorage;
					}
				} catch (error) {}
			}
			return null;
		})();
		// Restores the pending set from storage.
		fix.load = function () {
			try {
				if (!fix.box) {
					return;
				}
				const raw = fix.box.getItem(fix.key);
				const saved = raw && JSON.parse(raw);
				if (!saved || typeof saved !== 'object') {
					return;
				}
				Object.keys(saved).forEach((soul) => {
					const keys = saved[soul];
					if (!keys || typeof keys !== 'object') {
						return;
					}
					Object.keys(keys).forEach((key) => {
						if (fix.len >= fix.cap) {
							return;
						}
						(fix.map[soul] || (fix.map[soul] = Object.create(null)))[key] = 1;
						fix.len++;
					});
				});
			} catch (error) {}
		};
		fix.load();
		// Schedules a flush (write to storage) in 50ms.
		fix.save = function () {
			if (!fix.box || fix.tmr) {
				return;
			}
			fix.tmr = setTimeout(fix.flush, 50);
			if (fix.tmr && fix.tmr.unref) {
				fix.tmr.unref();
			}
		};
		fix.flush = function () {
			fix.tmr = 0;
			try {
				if (fix.len > 0) {
					fix.box.setItem(fix.key, JSON.stringify(fix.map));
				} else if (fix.box.removeItem) {
					fix.box.removeItem(fix.key);
				} else {
					fix.box.setItem(fix.key, '');
				}
			} catch (error) {}
		};
		// Adds a field to the pending set / removes it.
		fix.add = function (soul, key) {
			if (!soul || !key || key === '_') {
				return;
			}
			const keys = fix.map[soul];
			if ((keys && keys[key]) || fix.len >= fix.cap) {
				return;
			}
			(fix.map[soul] || (fix.map[soul] = Object.create(null)))[key] = 1;
			fix.len++;
			fix.save();
		};
		fix.del = function (soul, key) {
			const keys = fix.map[soul];
			if (!keys || !keys[key]) {
				return;
			}
			delete keys[key];
			fix.len--;
			if (!Object.keys(keys).length) {
				delete fix.map[soul];
			}
			fix.save();
		};
		// Called for every outgoing message: remembers GETs in their dup entry and tracks PUTs.
		fix.say = function (putId, msg, dupEntry, ack) {
			if (msg.get && typeof msg.get['#'] === 'string') {
				dupEntry.ask = msg.get;
			} else if (!ack && msg.put && fix.any && Object.plain(msg.put)) {
				fix.put(putId, msg.put);
			}
		};
		// Tracks every field of an outgoing put until it is acked. Without an ack within opt.lack
		// ms the fields simply stay in the pending set.
		fix.put = function (putId, put) {
			const fields = [];
			Object.keys(put).forEach((soul) => {
				const node = put[soul];
				if (!node || !Object.plain(node)) {
					return;
				}
				Object.keys(node).forEach((key) => {
					if (key === '_') {
						return;
					}
					fix.add(soul, key);
					fields.push([soul, key]);
				});
			});
			if (!fields.length) {
				return;
			}
			fix.out[putId] = fields;
			const timer = setTimeout(() => {
				delete fix.out[putId];
			}, opt.lack || 9000);
			if (timer && timer.unref) {
				timer.unref();
			}
		};
		// Queues one field to be pushed to a peer, once per connection (the peer can come back without its
		// data), field and state. With `getId`, only if that GET asked for this field.
		fix.send = function (soul, key, state, value, peer, getId) {
			if (!peer || !peer.url || value === undefined || typeof state !== 'number') {
				return;
			}
			if (getId) {
				const ask = (dup.s[getId] || '').ask;
				if (!ask || ask['#'] !== soul || (typeof ask['.'] === 'string' && ask['.'] !== key)) {
					return;
				}
			}
			const dupKey = ['h', peer.id || peer.url, peer.met, soul, key, state].join('|');
			if (dup.check(dupKey)) {
				return;
			}
			dup.track(dupKey);
			fix.que.push({ s: soul, k: key, w: state, v: value, p: peer });
			if (fix.run) {
				return;
			}
			fix.run = 1;
			schedule(fix.step, 0);
		};
		// Sends up to 9 queued fields, then yields.
		fix.step = function () {
			let i = 0;
			let job;
			while (i++ < 9 && (job = fix.que.shift())) {
				const graph = Object.create(null);
				graph[job.s] = State.ify({}, job.k, job.w, job.v, job.s);
				mesh.say({ put: graph }, job.p);
			}
			if (fix.que.length) {
				schedule(fix.step, 0);
			} else {
				fix.run = 0;
			}
		};
		// Inbound ack from a url peer. Three cases:
		//   1. plain ok-ack for one of our tracked puts -> clear those fields;
		//   2. empty reply (no put/err/ok) to a GET we sent (dup.s[replyTo].ask, set
		//      by fix.say) -> push our in-memory field(s) to that peer;
		//   3. reply with data -> per field, if theirs is at least as new, clear
		//      it from the pending set; if they lack it, push ours. Partial
		//      replies (msg['%'], more chunks coming) skip whole-node checks.
		fix.hear = function (msg, peer) {
			let theirNode;
			const replyTo = msg['@'];
			if (!replyTo || !peer || !peer.url || typeof replyTo !== 'string' || !hasOwn.call(msg, '@')) {
				return;
			}
			if (msg.put === undefined && !msg.err && (msg.ok || msg.ok === 0) && fix.out[replyTo]) {
				const done = fix.out[replyTo];
				let i = 0;
				delete fix.out[replyTo];
				for (; i < done.length; i++) {
					fix.del(done[i][0], done[i][1]);
				}
				return;
			}
			const ask = (dup.s[replyTo] || '').ask;
			if (!ask || typeof ask['#'] !== 'string') {
				return;
			}
			const soul = ask['#'];
			const key = ask['.'];
			const ourNode = root.graph && root.graph[soul];
			if (msg.put === undefined && !msg.err && msg.ok === undefined) {
				if (!ourNode) {
					return;
				}
				if (typeof key === 'string') {
					if (hasOwn.call(ourNode, key) && ourNode[key] !== undefined) {
						fix.send(soul, key, State.is(ourNode, key), ourNode[key], peer, replyTo);
					}
					return;
				}
				scheduler.each(
					Object.keys(ourNode),
					(field) => {
						if (field !== '_' && hasOwn.call(ourNode, field) && ourNode[field] !== undefined) {
							fix.send(soul, field, State.is(ourNode, field), ourNode[field], peer, replyTo);
						}
					},
					0,
					9
				);
				return;
			}
			if (!msg.put || !Object.plain(msg.put)) {
				return;
			}
			theirNode = msg.put[soul];
			if (theirNode && !Object.plain(theirNode)) {
				theirNode = undefined;
			}
			if (typeof key === 'string') {
				if (theirNode && hasOwn.call(theirNode, key)) {
					let ourState = ourNode ? State.is(ourNode, key) : undefined;
					ourState = typeof ourState === 'number' ? ourState : -Infinity;
					if (State.is(theirNode, key) >= ourState) {
						fix.del(soul, key);
					}
				} else if (ourNode && hasOwn.call(ourNode, key) && ourNode[key] !== undefined) {
					fix.send(soul, key, State.is(ourNode, key), ourNode[key], peer, replyTo);
				}
				return;
			}
			if (msg['%'] || !ourNode) {
				return;
			}
			scheduler.each(
				Object.keys(ourNode),
				(field) => {
					if (field !== '_' && hasOwn.call(ourNode, field) && ourNode[field] !== undefined) {
						if (!theirNode || !hasOwn.call(theirNode, field)) {
							fix.send(soul, field, State.is(ourNode, field), ourNode[field], peer, replyTo);
						} else if (State.is(theirNode, field) >= State.is(ourNode, field)) {
							fix.del(soul, field);
						}
					}
				},
				0,
				9
			);
		};
		// Offers all pending fields to a peer that just connected.
		fix.sync = function (peer) {
			if (!peer || !peer.url || !fix.len) {
				return;
			}
			const fields = [];
			Object.keys(fix.map).forEach((soul) => {
				const keys = fix.map[soul];
				if (keys) {
					Object.keys(keys).forEach((key) => {
						fields.push([soul, key]);
					});
				}
			});
			scheduler.each(
				fields,
				(field) => {
					fix.pull(field[0], field[1], peer);
				},
				0,
				9
			);
		};
		// Ensure the field is in root.graph (loading it from local storage via a
		// root 'get' if needed, waiting up to ~50ms), then GET it from the peer so
		// fix.hear can compare. If it cannot be found locally, drop it from the
		// pending set — nothing to repair.
		fix.pull = function (soul, key, peer) {
			let timer;
			let finished;
			const node = root.graph && root.graph[soul];
			if (node && hasOwn.call(node, key) && node[key] !== undefined) {
				mesh.say({ get: { '#': soul, '.': key } }, peer);
				return;
			}
			finished = 0;
			function finish() {
				if (finished) {
					return;
				}
				finished = 1;
				clearTimeout(timer);
				const current = root.graph && root.graph[soul];
				if (current && hasOwn.call(current, key) && current[key] !== undefined) {
					mesh.say({ get: { '#': soul, '.': key } }, peer);
				} else {
					fix.del(soul, key);
				}
			}
			const askId = root.ask((ack) => {
				if (finished) {
					return;
				}
				const found = ack && ack.put && ack.put[soul];
				if (found && hasOwn.call(found, key) && found[key] !== undefined) {
					const foundState = State.is(found, key);
					const current = root.graph[soul];
					const currentState = current ? State.is(current, key) : undefined;
					if (
						typeof foundState === 'number' &&
						(typeof currentState !== 'number' || foundState > currentState)
					) {
						root.graph[soul] = State.ify(current, key, foundState, found[key], soul);
					}
					finish();
					return;
				}
				if (!timer) {
					timer = setTimeout(finish, 50);
					if (timer && timer.unref) {
						timer.unref();
					}
				}
			});
			root.on('get', { '#': askId, get: { '#': soul, '.': key }, $: root.$, _: function () {} });
			if (!finished && !timer) {
				timer = setTimeout(finish, 50);
				if (timer && timer.unref) {
					timer.unref();
				}
			}
		};

		const api = (mesh.fix = fix.send);
		api.up = fix.up;
		api.say = fix.say;
		api.hear = fix.hear;
		api.sync = fix.sync;
	}
	try {
		module.exports = mount;
	} catch (error) {}
})();
