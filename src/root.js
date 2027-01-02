;(function(){

const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
let logger;
let setState;
let getState;
let EMPTY;
let runInTurn;
let isValid;
let hasOwn;
let randomText;
let objectHas;

// new Gun(options), Gun(options), or Gun(gunInstance) for an empty chain object.
function Gun(options) {
	if (options instanceof Gun) {
		return (this._ = { $: this }).$;
	}
	if (!(this instanceof Gun)) {
		return new Gun(options);
	}
	return Gun.create((this._ = { $: this, opt: options }));
}

// Is this a gun chain?
Gun.is = function (candidate) {
	return candidate instanceof Gun || (candidate && candidate._ && candidate === candidate._.$) || false;
};

Gun.version = 0.202;

// Methods added to Gun.chain are available on every chain; this is the plugin API.
Gun.chain = Gun.prototype;
// Chains are circular, so JSON.stringify must skip them.
Gun.chain.toJSON = function () {};

require('./shim');
Gun.valid = require('./valid');
Gun.state = require('./state');
Gun.on = require('./onto');
Gun.dup = require('./dup');
Gun.ask = require('./ask');

(function () {
	let warnIfFlooded;
	let stringify;
	let MAX_TIMEOUT;
	let State;
	let recordsMerged;
	let excerpt;
	let INVALID_GRAPH;
	let countStartedAt;
	// Initialize a root context: graph (in-memory nodes by soul), next (child soul chains),
	// event emitter, ask and dup. Applies options via .opt(), then wires the root 'in'/'out'
	// events to universe() and 'put' to map(), and fires the global and local 'create' hooks.
	Gun.create = function (rootContext) {
		rootContext.root = rootContext.root || rootContext;
		rootContext.graph = rootContext.graph || Object.create(null);
		rootContext.next = rootContext.next || Object.create(null);
		rootContext.on = rootContext.on || Gun.on;
		rootContext.ask = rootContext.ask || Gun.ask();
		rootContext.dup = rootContext.dup || Gun.dup();
		const gun = rootContext.$.opt(rootContext.opt);
		if (!rootContext.once) {
			rootContext.on('in', universe, rootContext);
			rootContext.on('out', universe, rootContext);
			rootContext.on('put', map, rootContext);
			Gun.on('create', rootContext);
			rootContext.on('create', rootContext);
		}
		rootContext.once = 1;
		return gun;
	};
	// Root handler for every 'in' and 'out' message. Gives the message an id and drops
	// duplicates (dup). Acks ('@') go to the waiting ask() callback. Puts go to put() (HAM
	// merge, which relays when done); gets go to Gun.on.get. Other messages pass to the next
	// listener and are then relayed on 'out' (to the mesh), tagged msg.out = universe so
	// the root does not process them twice.
	function universe(msg) {
		if (!msg) {
			return;
		}
		if (msg.out === universe) {
			this.to.next(msg);
			return;
		}
		const listener = this;
		const listenerContext = listener.as;
		const rootContext = listenerContext.at || listenerContext;
		const gun = rootContext.$;
		const dup = rootContext.dup;
		let field;
		const debug = msg.DBG;
		field = msg['#'];
		if (typeof field !== 'string' || !field || !objectHas(msg, '#')) {
			field = msg['#'] = randomText(9);
		}
		if (dup.check(field)) {
			return;
		}
		dup.track(field);
		field = msg._;
		msg._ = typeof field === 'function' ? field : function () {};
		if (!(msg.$ && msg.$ === (msg.$._ || '').$)) {
			msg.$ = gun;
		}
		field = msg.put;
		const incomingGraph = field && hasOwn.call(msg, 'put') && field;
		if (!incomingGraph && msg['@'] && hasOwn.call(msg, '@')) {
			ack(msg);
		}
		field = msg['@'];
		if (!(field && hasOwn.call(msg, '@') && rootContext.ask(field, msg))) {
			// Not a reply that this machine was waiting for.
			if (debug) {
				debug.u = Date.now();
			}
			if (incomingGraph) {
				put(msg);
				return;
			} else if (msg.get && hasOwn.call(msg, 'get')) {
				Gun.on.get(msg, gun);
			}
		}
		if (debug) {
			debug.uc = Date.now();
		}
		listener.to.next(msg);
		if (debug) {
			debug.ua = Date.now();
		}
		// Old versions still send time sync messages. Do not spread them.
		if (msg.nts || msg.NTS) {
			return;
		}
		msg.out = universe;
		rootContext.on('out', msg);
		if (debug) {
			debug.ue = Date.now();
		}
	}
	// Why a node of an incoming graph is refused, or undefined when it has the right form.
	function invalidNode(soul, node) {
		if (!soul) {
			return INVALID_GRAPH + ' 0 length soul.';
		}
		if (!node || !Object.plain(node)) {
			return INVALID_GRAPH + excerpt(soul) + 'no node.';
		}
		const meta = node._;
		if (!meta || !objectHas(node, '_') || !Object.plain(meta)) {
			return INVALID_GRAPH + excerpt(soul) + 'no meta.';
		}
		if (soul !== meta['#'] || !objectHas(meta, '#')) {
			return INVALID_GRAPH + excerpt(soul) + 'soul not same.';
		}
		if (!meta['>'] || !objectHas(meta, '>') || !Object.plain(meta['>'])) {
			return INVALID_GRAPH + excerpt(soul) + 'no state.';
		}
	}
	// Incoming graph write. Validates each node (meta, soul, state map) and each field
	// (numeric state, valid value), dropping bad parts and reporting an error ack. Valid fields
	// go to ham() one at a time, 9 per turn. ctx.stun counts outstanding work; fire(ctx)
	// completes the batch once it reaches 0. Large graphs continue in later turns.
	function put(msg) {
		let firstError;
		let invalidCount = 0;
		let states;
		let node;
		let soul;
		let keys;
		let startedIndex;
		if (!msg) {
			return;
		}
		const ctx = msg._ || '';
		ctx.$ = msg.$ || '';
		const root = (ctx.root = (ctx.$._ || '').root);
		if (
			msg['@'] &&
			ctx.faith &&
			!ctx.via &&
			!ctx.miss &&
			objectHas(msg, '@') &&
			objectHas(ctx, 'faith')
		) {
			// A trusted local reply was already validated: only relay it.
			msg.out = universe;
			root.on('out', msg);
			return;
		}
		const graphUpdate = msg.put;
		if (!Object.plain(graphUpdate)) {
			return;
		}
		// Peers send graphs. An update of a single field is only used inside, between ham() and storage.
		// Return before the batch below begins.
		if (graphUpdate['#'] && graphUpdate['.']) {
			return;
		}
		ctx.latch = root.hatch;
		ctx.match = root.hatch = [];
		const debug = (ctx.DBG = msg.DBG);
		const startedAt = Date.now();
		countStartedAt = countStartedAt || startedAt;
		if (debug) {
			debug.p = startedAt;
		}
		ctx['#'] = msg['#'];
		ctx.msg = msg;
		ctx.all = 0;
		ctx.lag = 0;
		ctx.stun = 1;
		// PERF: Object.keys is unbounded work for very large graphs.
		const souls = Object.keys(graphUpdate);
		if (console.STAT) {
			console.STAT(startedAt, ((debug || ctx).pk = Date.now()) - startedAt, 'put sort');
		}
		let soulIndex = 0;
		(function processNext(fieldsThisTurn) {
			if (startedIndex != soulIndex) {
				startedIndex = soulIndex;
				if (soulIndex >= souls.length) {
					if (console.STAT) {
						console.STAT(startedAt, ((debug || ctx).pd = Date.now()) - startedAt, 'put');
					}
					if (firstError) {
						delete msg['##'];
						if (!ctx.all) {
							msg.err = firstError;
						}
						root.on('in', { '@': ctx['#'], err: firstError });
					}
					fire(ctx);
					return;
				}
				soul = souls[soulIndex];
				node = graphUpdate[soul];
				const error = invalidNode(soul, node);
				if (error) {
					firstError = firstError || error;
					ctx.cut = 1;
					delete graphUpdate[soul];
					++soulIndex;
					// Take turns when there are many of them.
					if (++invalidCount % 99) {
						processNext(fieldsThisTurn);
					} else {
						runInTurn(processNext);
					}
					return;
				}
				states = node._['>'];
				keys = Object.keys(node); // PERF: slow for a very large node
			}
			let keyIndex = 0;
			fieldsThisTurn = fieldsThisTurn || 0;
			while (fieldsThisTurn++ < 9 && keyIndex < keys.length) {
				const key = keys[keyIndex++];
				if (key === '_') {
					continue;
				}
				if (!key) {
					firstError = firstError || INVALID_GRAPH + ' 0 length key on' + excerpt(soul) + '.';
					delete node[key];
					delete states[key];
					continue;
				}
				const value = node[key];
				const state = states[key];
				if (typeof state !== 'number' || state - state !== 0 || !hasOwn.call(states, key)) {
					firstError = firstError || INVALID_GRAPH + excerpt(key) + 'on' + excerpt(soul) + 'no state.';
					delete node[key];
					delete states[key];
					continue;
				}
				if (!isValid(value)) {
					// The value is not quoted: turning one that is not valid into text can throw.
					firstError =
						firstError || INVALID_GRAPH + excerpt(key) + 'on' + excerpt(soul) + 'bad ' + typeof value;
					delete node[key];
					delete states[key];
					continue;
				}
				ham(value, key, soul, state, msg);
				++recordsMerged; // only used for the "syncing 1K+ records a second" warning
			}
			if (keyIndex < keys.length) {
				keys = keys.slice(keyIndex);
				runInTurn(processNext);
				return;
			}
			++soulIndex;
			keys = null;
			processNext(fieldsThisTurn);
		})();
	}
	Gun.on.put = put;
	// These listen for writes, but neither save them nor acknowledge them. See isAlone() in put.
	universe.savesNothing = map.savesNothing = true;
	// Counts graph changes, so that map() can tell whether anything changed since ham() checked.
	let graphGeneration = 0;
	// HAM conflict resolution for one field (the CRDT core):
	//  - state in the future: defer and retry when the clock reaches it (max ~24.8 days).
	//  - state older than ours: ignore it (and let mesh.fix push our newer value back to that peer).
	//  - same state: ignore unless the value wins the tie-break (larger JSON.stringify string).
	// Otherwise emit root 'put' with a single-field update {'#', '.', ':', '>'} for map() and storage.
	function ham(value, key, soul, state, msg) {
		const ctx = msg._ || '';
		const root = ctx.root;
		const graph = root.graph;
		const currentNode = graph[soul] || EMPTY;
		const currentState = getState(currentNode, key, 1);
		let scratch = currentNode[key];
		const currentValue = scratch !== undefined && hasOwn.call(currentNode, key) ? scratch : undefined;

		const debug = ctx.DBG;
		scratch = console.STAT;
		if (scratch) {
			if (!graph[soul] || !currentValue) {
				scratch.has = (scratch.has || 0) + 1;
			}
		}

		const now = State();
		if (state > now) {
			// SEA has not checked this write yet: it does so on 'put', after the delay. Until then the message
			// is passed on as it is, and the peers that get it do their own checks.
			ctx.lag++;
			ctx.waiting = (ctx.waiting || 0) + 1;
			const delay = state - now;
			setTimeout(
				() => {
					ctx.waiting--;
					ham(value, key, soul, state, msg);
					ackSuperseded(ctx); // a newer write can have arrived meanwhile
				},
				Math.min(delay, MAX_TIMEOUT)
			);
			if (console.STAT) {
				console.STAT(((debug || ctx).Hf = Date.now()), delay, 'future');
			}
			return;
		}
		if (state < currentState) {
			if (ctx.via && msg['@'] && ctx.via.url && root.opt.mesh && root.opt.mesh.fix) {
				root.opt.mesh.fix(soul, key, currentState, currentValue, ctx.via, msg['@']);
			}
			if (!ctx.via && !msg['@']) {
				removeField(ctx, soul, key); // SEA never signs a skipped field, so it must not be sent
			}
			ctx.superseded = 1;
			return;
		}
		let unwritten = false;
		if (state === currentState && !(ctx.faith && objectHas(ctx, 'faith'))) {
			// Same state: only a larger value wins, except for cache misses, which must still be delivered.
			if (value === currentValue || stringify(value) <= stringify(currentValue)) {
				if (!(ctx.miss && objectHas(ctx, 'miss'))) {
					unwritten = isUnwritten(value, currentValue, key, soul, state, msg);
					if (!unwritten) {
						return;
					}
				}
			}
		}
		// SEA's 'forget' feature depends on this counter. Change both together.
		ctx.stun++;
		// An id object that turns into a string when sent, but still leads back to ctx for local acks.
		const ackId = msg['#'] + ctx.all++;
		const id = {
			toString: function () {
				return ackId;
			},
			_: ctx
		};
		id.toJSON = id.toString;
		root.dup.track(id)['#'] = msg['#']; // so that acks for RPC-style messages (such as WebRTC) find the original message
		if (debug) {
			debug.ph = debug.ph || Date.now();
		}
		root.on('put', {
			'#': id,
			'@': msg['@'],
			put: { '#': soul, '.': key, ':': value, '>': state },
			unwritten, // see isUnwritten()
			raw: value, // `put` can be changed on the way, by SEA for example
			ok: msg.ok,
			_: ctx,
			g: state === currentState ? -1 : graphGeneration
		});
	}
	// The answer to a read, or a repair (mesh.fix), can overtake the write that it comes from. The write then
	// has nothing new, but it still has to be saved, passed on and acknowledged, or the writer never hears
	// of it. So remember for a while which fields came without a request for an acknowledgement. Only the
	// first write of such a field counts: more of them would travel around between relays for ever.
	// `unacked` holds the newest ones and `unackedOld` those before. Deleting single old ones would be slow.
	const UNACKED_MAX = 9999;
	function rememberUnacked(root, soul, key, state, value, raw) {
		const now = Date.now();
		if (
			!root.unacked ||
			root.unacked.size >= UNACKED_MAX ||
			now - root.unackedSince > (root.opt.lack || 9000)
		) {
			root.unackedOld = root.unacked;
			root.unacked = new Map();
			root.unackedSince = now;
		}
		root.unacked.set(JSON.stringify([soul, key]), { state, value, raw });
	}
	function isUnwritten(value, currentValue, key, soul, state, msg) {
		const root = msg._.root;
		if (!root.unacked || msg['@'] || !msg.ok || !msg._.via) {
			return false;
		}
		const id = JSON.stringify([soul, key]);
		const from = root.unacked.has(id) ? root.unacked : root.unackedOld;
		const answer = from && from.get(id);
		if (!answer || answer.state !== state || stringify(answer.value) !== stringify(currentValue)) {
			return false;
		}
		if (stringify(value) !== stringify(answer.raw) && stringify(value) !== stringify(currentValue)) {
			return false;
		}
		return from.delete(id);
	}
	// Root 'put' listener: applies an accepted field to root.graph. If the graph changed since
	// ham() checked it (gen counter), re-checks staleness first. Also updates the outgoing message
	// copy, notifies the soul's chain (root.next[soul]) with 'in', then passes on to storage adapters.
	function map(msg) {
		const debug = (msg._ || '').DBG;
		if (debug) {
			debug.pa = Date.now();
			debug.pm = debug.pm || Date.now();
		}
		const listener = this;
		const root = listener.as;
		const graph = root.graph;
		const ctx = msg._;
		const put = msg.put;
		const soul = put['#'];
		const key = put['.'];
		const value = put[':'];
		const state = put['>'];
		const isOurs =
			msg.unwritten &&
			state === getState(graph[soul], key) &&
			stringify(value) === stringify(graph[soul][key]);
		if (msg.g !== graphGeneration && !isOurs && dropIfStale(ctx, graph, soul, key, value, state)) {
			return fire(ctx);
		}
		// Needed so that outgoing messages contain SEA's transformed values.
		let target = nodeInMessage(ctx, soul);
		if (
			target &&
			(target[key] !== value ||
				!target._ ||
				!target._['>'] ||
				target._['>'][key] !== state ||
				!hasOwn.call(target, key))
		) {
			setState(target, key, state, value, soul);
		}
		const previous = objectHas(graph[soul], key) ? graph[soul][key] : undefined;
		const previousState = getState(graph[soul], key);
		const link = isValid(value);
		const sameValue = previous === value || (typeof link === 'string' && link === isValid(previous));
		graph[soul] = setState(graph[soul], key, state, value, soul);
		++graphGeneration;
		if (ctx.via && (msg['@'] || !msg.ok) && previousState !== state) {
			rememberUnacked(root, soul, key, state, value, msg.raw);
		}
		target = (root.next || EMPTY)[soul];
		if (target) {
			// `tick` tells the on() listeners whether the node changed since they were called (see get).
			// Data that we have already, such as the answer to a read, does not count, and neither does a link
			// that is written again: an answer that comes after it would call them for nothing.
			const sameLink = typeof link === 'string' && sameValue;
			if (!sameLink && (!sameValue || previousState !== state)) {
				target.tick = graphGeneration;
			}
			// A put below a node writes the link to that node again, with a new state. It leads to the same
			// node as before, so the listeners of this node have nothing new to see: they would be called
			// once for every such put. (An answer to a read, `miss`, is always passed on.)
			if (sameLink && !(ctx.miss && objectHas(ctx, 'miss'))) {
				if (target.put) {
					setState(target.put, key, state, value, soul);
				}
			} else {
				target.on('in', msg);
			}
		}
		fire(ctx);
		listener.to.next(msg);
	}
	// Replace the fields of a message by what we have. ham() skipped them, so ours are the same or newer,
	// and unlike those in the message they have been checked (by SEA, for example).
	function useOwnData(msg, graph) {
		Object.keys(msg.put).forEach((soul) => {
			const theirs = msg.put[soul];
			const node = graph[soul];
			let ours;
			Object.keys(theirs).forEach((key) => {
				if (key === '_' || !node || !objectHas(node, key)) {
					return;
				}
				if (node[key] !== theirs[key] || getState(node, key) !== getState(theirs, key)) {
					delete msg['##']; // the hash of their data
				}
				ours = setState(ours, key, getState(node, key), node[key], soul);
			});
			if (ours) {
				msg.put[soul] = ours;
			} else {
				delete msg.put[soul];
			}
		});
	}
	// Called as each unit of put work finishes; acts only when ctx.stun reaches 0 (or on error).
	// Then runs the batch-end "hatch" callbacks queued by readers and relays the
	// original put on 'out' to peers, unless it errored or nothing new was accepted.
	function fire(ctx, msg) {
		if (ctx.stop) {
			// A field that ham() had postponed is done. Without this, its write is never acknowledged.
			if (!ctx.err && ctx.stun > 0) {
				ctx.stun--;
			}
			ackSuperseded(ctx);
			return;
		}
		// SEA's 'forget' feature depends on this counter. Change both together.
		if (!ctx.err && --ctx.stun > 0) {
			return;
		}
		ctx.stop = 1;
		const root = ctx.root;
		if (!root) {
			return;
		}
		const batch = ctx.match;
		batch.end = 1;
		if (batch === root.hatch) {
			const previousBatch = ctx.latch;
			if (!previousBatch || previousBatch.end) {
				delete root.hatch;
			} else {
				root.hatch = previousBatch;
			}
		}
		if (ctx.hatch) {
			ctx.hatch();
		} // set by put(), see ran()
		scheduler.each(ctx.match, (callback) => {
			if (callback) {
				callback();
			}
		});
		msg = ctx.msg;
		if (!msg || ctx.err || msg.err) {
			return;
		}
		ackSuperseded(ctx);
		if (ctx.cut && msg.put && Object.empty(msg.put)) {
			return;
		}
		if (!ctx.all && !ctx.lag) {
			// Nothing new, so do not pass it on. But an answer has to reach the peer that asked: two peers
			// can ask for the same data, and then the second answer is not new here.
			if (!msg['@']) {
				return;
			}
			useOwnData(msg, root.graph);
			if (Object.empty(msg.put)) {
				return;
			}
		}
		msg.out = universe;
		ctx.root.on('out', msg);

		warnIfFlooded();
	}
	// Collects acks for the per-field ids that ham() created. sendCombinedAck(ctx) sends one
	// ack ('@' = original put id) once all fields are acked and no work is pending.
	function ack(msg) {
		const ackedId = msg['@'];
		const id = (ackedId && hasOwn.call(msg, '@') && ackedId) || '';
		const ctx = id._;
		if (!ctx) {
			if (typeof id !== 'string') {
				return;
			}
			const tracked = msg.$._.root.dup.check(id);
			if (!tracked) {
				return;
			}
			// The id of one field as text (see ham()): answer the write that it belongs to.
			msg['@'] = tracked['#'] || msg['@'];
			return;
		}
		ctx.acks = (ctx.acks || 0) + 1;
		ctx.err = msg.err;
		if (ctx.err) {
			msg['@'] = ctx['#'];
			// One refused field ends the whole batch, as if all of it was malicious: when it is still
			// being checked, it is not passed on. Fields that were accepted before stay in the graph.
			fire(ctx);
		}
		ctx.ok = msg.ok || ctx.ok;
		// Storage may ack synchronously, before the put loop has counted its fields. In that case
		// check again once, at the end of the loop.
		if (!ctx.stop && !ctx.crack) {
			ctx.crack =
				ctx.match &&
				ctx.match.push(() => {
					sendCombinedAck(ctx);
				});
		}
		sendCombinedAck(ctx);
	}
	// A write that arrives after a newer one of the same fields has nothing to save, so no storage answers it.
	// Tell the writer that it is dealt with, or it gets "No ACK yet". Only a peer with a disk does so.
	function ackSuperseded(ctx) {
		const msg = ctx.msg;
		const store = ctx.root && ctx.root.opt.store;
		if (!ctx.stop || ctx.waiting || !ctx.superseded || !ctx.via || !store || !store.stats) {
			return; // fire(), or the timer of ham(), calls this again
		}
		if (!msg || !msg.ok || msg['@'] || ctx.err) {
			return;
		}
		if (ctx.all > (ctx.dropped || 0)) {
			sendCombinedAck(ctx); // storage answers for the other fields, if it has not yet
			return;
		}
		ctx.superseded = 0;
		ctx.root.on('in', { '@': ctx['#'], ok: msg.ok });
	}
	function sendCombinedAck(ctx) {
		if (!ctx || !ctx.root) {
			return;
		}
		if (ctx.stun || ctx.acks !== ctx.all) {
			return;
		}
		ctx.root.on('in', { '@': ctx['#'], err: ctx.err, ok: ctx.err ? undefined : ctx.ok || { '': 1 } });
	}

	// The node with this soul in the message being processed, if any.
	function nodeInMessage(ctx, soul) {
		const graph = ctx.msg && hasOwn.call(ctx, 'msg') && ctx.msg.put;
		return graph && hasOwn.call(graph, soul) && graph[soul];
	}
	// Drop a rejected field from the message, so that it is not relayed.
	function removeField(ctx, soul, key) {
		const node = nodeInMessage(ctx, soul);
		if (!node) {
			return;
		}
		delete node[key];
		if (node._ && node._['>']) {
			delete node._['>'][key];
		}
		if (Object.keys(node).length <= 1) {
			ctx.cut = 1;
			delete ctx.msg.put[soul];
		}
	}
	// Same rules as ham(). Removes the field from the message and returns true if it lost.
	function dropIfStale(ctx, graph, soul, key, value, state) {
		const currentNode = graph[soul] || EMPTY;
		const currentState = getState(currentNode, key, 1);
		const storedValue = currentNode[key];
		const currentValue =
			storedValue !== undefined && hasOwn.call(currentNode, key) ? storedValue : undefined;
		if (
			state < currentState ||
			(state === currentState &&
				!(ctx.faith && objectHas(ctx, 'faith')) &&
				(value === currentValue || stringify(value) <= stringify(currentValue)) &&
				!(ctx.miss && objectHas(ctx, 'miss')))
		) {
			removeField(ctx, soul, key);
			ctx.dropped = (ctx.dropped || 0) + 1;
			ctx.acks = (ctx.acks || 0) + 1; // storage will not answer for this field
			if (state < currentState) {
				ctx.superseded = 1;
			}
			return true;
		}
	}

	INVALID_GRAPH = 'Error: Invalid graph!';
	excerpt = function (value) {
		return " '" + ('' + value).slice(0, 9) + "...' ";
	};
	stringify = JSON.stringify;
	MAX_TIMEOUT = 2147483647; // setTimeout only supports 32-bit delays
	State = Gun.state;
	recordsMerged = 0;
	// Warn once when records come in faster than 1000 a second in a browser.
	warnIfFlooded = function () {
		if (recordsMerged <= 999) {
			return;
		}
		const now = Date.now();
		const perMillisecond = recordsMerged / (now - countStartedAt);
		countStartedAt = now;
		recordsMerged = 0;
		if (perMillisecond <= 1) {
			return;
		}
		if (Gun.window) {
			console.log(
				"Warning: You're syncing 1K+ records a second, faster than DOM can update - consider limiting query."
			);
		}
		warnIfFlooded = function () {
			recordsMerged = 0;
		};
	};
})();

(function () {
	// Answer a GET from the in-memory graph. If the node (or requested field) is in memory,
	// reply via ack(). In every case also emit root 'get' so storage adapters and peers can
	// respond, because what is in memory may only be a local, unmerged copy.
	Gun.on.get = function (msg, gun) {
		const root = gun._;
		const query = msg.get;
		if (!Object.plain(query)) {
			return;
		}
		const soul = query['#'];
		const key = query['.'];
		if (typeof soul !== 'string') {
			return root.on('get', msg);
		}
		let node = root.graph[soul];
		const next = root.next || (root.next = Object.create(null));
		const soulContext = next[soul];

		// The graph and the caches of the chains (root.next) are separate, and can disagree.

		// Concurrent GETs for the same data are not combined. One peer has been seen asking 12 times for
		// the same soul and getting 12 replies with the same hash, not deduplicated because each GET had
		// its own id. AXE works around some of this.
		const ctx = msg._ || {};
		const debug = (ctx.DBG = msg.DBG);
		if (debug) {
			debug.g = Date.now();
		}
		if (!node) {
			return root.on('get', msg);
		}
		let hasField;
		if (key) {
			hasField = typeof key === 'string' && node[key] !== undefined && objectHas(node, key);
			if (!hasField) {
				if (typeof key !== 'string' || !((soulContext || EMPTY).next || EMPTY)[key]) {
					root.on('get', msg);
					return;
				}
			}
			node = setState(
				{},
				key,
				hasField ? getState(node, key) : undefined,
				hasField ? node[key] : undefined,
				soul
			);
			// Even with the field in memory a request must go out, because the local copy may be a
			// local write that still has to be merged with the peers' data.
		}
		if (node) {
			ack(msg, node, !key || hasField);
		}
		root.on('get', msg);
	};
	// Stream a node back as 'in' replies to a GET, 9 fields per turn. '%' marks that more
	// chunks follow. Replies from RAM carry a `faith` flag so they can skip re-validation.
	// Gun.on.get.ack is the public form used by storage adapters (e.g. localStorage below).
	function ack(msg, node, fromMemory) {
		let startedAt = Date.now();
		const ctx = msg._ || {};
		const debug = (ctx.DBG = msg.DBG);
		const requestId = msg['#'];
		let replyId = randomText(9);
		let keys = Object.keys(node || '').sort();
		if (String.match.reversed(msg.get)) {
			keys.reverse();
		}
		const soul = ((node || '')._ || '')['#'];
		const root = msg.$._.root;
		const isTrusted = fromMemory || node === root.graph[soul];
		if (console.STAT) {
			console.STAT(startedAt, ((debug || ctx).gk = Date.now()) - startedAt, 'got keys');
		}
		if (node) {
			(function sendChunk() {
				startedAt = Date.now();
				let chunk = 0;
				let key;
				let fields = {};
				while (chunk < 9 && (key = keys[chunk++])) {
					setState(fields, key, getState(node, key), node[key], soul);
				}
				keys = keys.slice(chunk);
				const keysLeft = keys.length;
				chunk = Object.create(null);
				chunk[soul] = fields;
				fields = chunk;
				// PERF: data from RAM skips the security checks. This should be audited.
				let faith;
				if (isTrusted) {
					faith = function () {};
					faith.ram = faith.faith = true;
				}
				if (console.STAT) {
					const copiedAt = Date.now();
					console.STAT(startedAt, copiedAt - startedAt, 'got copied some');
					startedAt = copiedAt;
				}
				if (debug) {
					debug.ga = Date.now();
				}
				root.on('in', {
					'@': requestId,
					'#': replyId,
					put: fields,
					'%': keysLeft ? (replyId = randomText(9)) : undefined,
					$: root.$,
					_: faith,
					DBG: debug
				});
				if (console.STAT) {
					console.STAT(startedAt, Date.now() - startedAt, 'got in');
				}
				if (!keysLeft) {
					return;
				}
				scheduler.turn(sendChunk);
			})();
		}
		// "Not found". An adapter must only say so when it is sure, not after a read error.
		if (!node) {
			root.on('in', { '@': msg['#'] });
		}
	}
	Gun.on.get.ack = function (msg, node) {
		return ack(msg, node);
	};
})();

(function () {
	// Merge options into root.opt: new values replace old ones. Peers are added to the ones that are
	// there, as a url, an array of urls, or a map of urls, {url: {}}. They end up in opt.peers, a map
	// by url. Fires the global Gun.on('opt') hook, where plugins (websocket, server, ...) attach
	// themselves, and sets a default opt.uuid soul generator.
	Gun.chain.opt = function (opt) {
		opt = opt || {};
		const gun = this;
		const context = gun._;
		let peers = opt.peers || opt;
		if (!Object.plain(opt)) {
			opt = {};
		}
		if (!Object.plain(context.opt)) {
			context.opt = opt;
		}
		if (typeof peers === 'string') {
			peers = [peers];
		}
		if (!Object.plain(context.opt.peers)) {
			context.opt.peers = Object.create(null);
		}
		if (peers instanceof Array) {
			opt.peers = Object.create(null);
			peers.forEach((url) => {
				if (!url) {
					return;
				}
				opt.peers[url] = addPeer(context.opt, url, {});
			});
		} else if (Object.plain(opt.peers)) {
			Object.keys(opt.peers).forEach((url) => {
				if (opt.peers[url] && typeof opt.peers[url] === 'object') {
					addPeer(context.opt, url, opt.peers[url]);
				}
			});
		}
		if (context.opt !== opt) {
			Object.keys(opt).forEach((key) => {
				if (key !== 'peers') {
					context.opt[key] = opt[key];
				}
			});
		}
		context.opt.from = opt;
		Gun.on('opt', context);
		context.opt.uuid =
			context.opt.uuid ||
			function uuid(length) {
				return Gun.state().toString(36).replace('.', '') + '-' + String.random(length || 12);
			};
		return gun;
	};
	// Add a peer, unless there is one with this url. Returns the one that is in use.
	function addPeer(opt, url, peer) {
		peer = opt.peers[url] = opt.peers[url] || peer;
		if (!peer.id && !peer.url && !peer.wire) {
			peer.id = peer.url = url;
		}
		if (opt.mesh && opt.mesh.fix && opt.mesh.fix.up) {
			opt.mesh.fix.up();
		}
		return peer;
	}
})();

hasOwn = Object.prototype.hasOwnProperty;
objectHas = Object.has;
randomText = String.random;
runInTurn = scheduler.turn;
isValid = Gun.valid;
getState = Gun.state.is;
setState = Gun.state.ify;
EMPTY = Object.create(null);

// Gun.log(...): console.log unless Gun.log.off is set; returns the message text.
// Gun.log.once(topic, message): log a message only the first time.
Gun.log = function () {
	if (!Gun.log.off) {
		logger.log.apply(logger, arguments);
	}
	return [].slice.call(arguments).join(' ');
};
Gun.log.once = function (topic, message, counts) {
	counts = Gun.log.once;
	counts[topic] = counts[topic] || 0;
	return counts[topic]++ || Gun.log(message);
};

if (typeof window !== 'undefined') {
	(window.GUN = window.Gun = Gun).window = window;
}
try {
	if (typeof moduleRef !== 'undefined') {
		moduleRef.exports = Gun;
	}
} catch (e) {}
module.exports = Gun;

(Gun.window || {}).console = (Gun.window || {}).console || { log: function () {} };
logger = console;
// Debug helper: logs only while console.only.i equals `level`, which then goes up by one.
logger.only = function (level, result) {
	return (
		logger.only.i &&
		level === logger.only.i &&
		logger.only.i++ &&
		(logger.log.apply(logger, arguments) || result)
	);
};

('Please do not remove welcome log unless you are paying for a monthly sponsorship, thanks!');
Gun.log.once(
	'welcome',
	'Hello wonderful person! :) Thanks for using GUN, please ask for help on http://chat.gun.eco if anything takes you longer than 5min to figure out!'
);
	
}());