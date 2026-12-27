// gun/lib/store.js — the bridge between GUN's in-memory graph and RAD
// (Radix Storage Engine, lib/radisk.js).
//
// What it does NOT do: CRDT conflict resolution. HAM (state-vs-state merge,
// "newer state wins, ties broken by value") lives in gun.js's root put
// pipeline (ham()/map()). By the time a root 'put' event reaches this file,
// the field has already won the merge and been applied to root.graph; this
// file only persists it and later serves it back.
//
// Data flow (`radisk` = Radisk(opt), this instance's read/write function):
//   PUT  gun.js emits one root 'put' per accepted FIELD:
//          {'#': id, put: {'#': soul, '.': key, ':': value, '>': state}, _: ctx}
//        -> stored with radisk(soul + ESC + key, {':': value, '>': state})
//          (ESC = '\x1b' separates soul and field in the radix key space),
//        -> on disk-ack, root 'in' {'@': id, ok} (or {'@': id, err}).
//   GET  root 'get' {'#': id, get: LEX} is translated into a radix key or
//        key range plus `options` (see below) -> radisk(key, cb, options)
//        -> every stored field is turned back into a node via
//          Gun.state.ify(node, key, state, value, soul) (state + value
//          restored in node._['>'])
//        -> root 'in' {'@': id, put: graph, '%': more?1, err, _: faith}, where '%'
//          means that the store has more: in a next answer, or left out by the limit.
//        `faith` is a function flagged .faith = true (lets SEA skip
//        re-verifying data we already stored, when opt.faith is on —
//        lib/server.js defaults it on) and .rad = the GET; gun.js passes
//        that `_` through as the ctx of the resulting 'put' events, which is
//        why the put handler bails on own(msg._, 'rad'): data just read
//        from disk is not written back.
//
// Loading: required by lib/server.js (default in Node) and directly by
// test/common.js, test/rad/*.js, test/sea/sea.js and test/bug/*.js. In a
// browser it uses window.Radisk (load lib/radisk.js first, plus a store
// adapter such as lib/rindexed.js). Exports nothing; side effect is a
// Gun.on('create') hook per instance. Disable with opt.rad === false,
// opt.radisk === false, or env RAD=false. Gun.TESTING forces
// opt.file = 'radatatest'.
// The storage adapter comes from opt.store (set by lib/rfs.js in Node).
//
// Gotchas: `own(object, key)` is a safe own-property getter used instead of
// object[key], to avoid prototype keys like "__proto__" coming off the wire.
// msg._.DBG, where present, collects timestamps for performance debugging.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

Gun.on('create', function (root) {
	let isValidValue;
	let getStatIndex;
	let hasOwn;
	if (Gun.TESTING) {
		root.opt.file = 'radatatest';
	}
	this.to.next(root);
	const opt = root.opt;
	hasOwn = Object.prototype.hasOwnProperty;
	// Own property value, or undefined for missing and inherited ones.
	function own(object, key) {
		let value;
		return object && (value = object[key]) !== undefined && hasOwn.call(object, key) ? value : undefined;
	}
	if (opt.rad === false || opt.radisk === false) {
		return;
	}
	if (undefined + '' !== typeof process && '' + (process.env || '').RAD === 'false') {
		return;
	}
	const Radisk = (Gun.window && Gun.window.Radisk) || require('./radisk');
	const Radix = Radisk.Radix;
	const radisk = Radisk(opt);
	if (typeof radisk !== 'function') {
		// Radisk has logged what the store lacks (and returns what that log call returned). Typical: a page
		// without a storage adapter, or Node with a global `window` (jsdom, Jest), where lib/rfs.js makes no
		// files unless it is asked to.
		(opt.log || console.log)(
			'RAD is off: there is no usable `opt.store`. In Node with a global `window`, `rfs: true` stores files.'
		);
		return;
	}
	// An older lib/radisk.js, cached by a browser, may not have it.
	const ackError = (err) => (Radisk.ackError ? Radisk.ackError(err, opt.log) : err || undefined);
	const esc = String.fromCharCode(27);
	const LAST = '\uffff'; // sorts after any other character
	// Scratch value for the console.STAT timings below.
	let elapsed = 0;

	// Splits a radix key into [soul, field]. A field may contain ESC itself, a soul may not (see PUT).
	function splitKey(radixKey) {
		const position = radixKey.indexOf(esc);
		return position < 0 ? [radixKey] : [radixKey.slice(0, position), radixKey.slice(position + 1)];
	}

	// PUT: persist one already-merged field (see header). The ack goes back
	// as root 'in' {'@': id, ok|err}, which gun.js routes to the writer's
	// callback (and, via the mesh, to the peer that sent the put).
	root.on('put', function (msg) {
		this.to.next(msg);
		// Don't save what just came from a read.
		if (own(msg._, 'rad')) {
			return;
		}
		const id = msg['#'];
		const put = msg.put;
		const soul = put['#'];
		const key = put['.'];
		const value = put[':'];
		const state = put['>'];
		if (soul.indexOf(esc) >= 0) {
			// It would be read back as a field of the soul before the ESC.
			root.on('in', { '@': id, err: 'A soul with the character ESC (\\x1b) cannot be stored.' });
			return;
		}
		const DBG = (msg._ || '').DBG;
		if (DBG) {
			DBG.sp = DBG.sp || Date.now();
		}
		// RPS: time the first field of this message was handled; its acks are timed from there.
		const startedAt = (msg._ || '').RPS || ((msg._ || '').RPS = Date.now());
		radisk(
			soul + esc + key,
			{ ':': value, '>': state },
			(err, ok) => {
				if (DBG) {
					DBG.spd = DBG.spd || Date.now();
				}
				if (console.STAT) {
					console.STAT(startedAt, Date.now() - startedAt, 'put');
				}
				if (err) {
					root.on('in', { '@': id, err: ackError(err), DBG });
					return;
				}
				root.on('in', { '@': id, ok, DBG });
			},
			undefined,
			DBG && (DBG.r = DBG.r || {})
		);
		if (DBG) {
			DBG.sps = DBG.sps || Date.now();
		}
	});

	// GET: translate the LEX in msg.get into a radisk lookup.
	//   get['#'] string                  -> key = soul (all fields of that node)
	//   get['#'] {'*': prefix}           -> soul-prefix scan (limit forced)
	//   get['#'] {'>': a, '<': b}        -> options.start / .end soul range
	//   get['.'] string (with soul)      -> key = soul+ESC+field, .atom = field
	//   get['.'] {'>','<','*','='}       -> field range/prefix within the soul
	//   get['%'] n                       -> .limit = n if <= 100000 (.pack
	//                                       is never set here), else 1; caps
	//                                       bytes counted in .count by each()
	//   '-' on get, get['#'] or get['.'] -> .reverse
	// Bounds that are not text come from a faulty or hostile peer and are ignored.
	// Then: skip the disk entirely if that one field is already in memory.
	root.on('get', function (msg) {
		let visitedCount;
		let key;
		let graph;
		this.to.next(msg);
		const ctx = msg._ || '';
		const DBG = (ctx.DBG = msg.DBG);
		if (DBG) {
			DBG.sg = Date.now();
		}
		const id = own(msg, '#');
		const get = own(msg, 'get');
		if (!get || typeof get !== 'object') {
			return;
		}
		const soul = own(get, '#');
		const field = own(get, '.') || '';
		const options = {};
		// The conditions mean the same as in String.match (gun.js): '=' goes before all others, and '>' and
		// '<' compare the whole name, also when there is a '*'.
		let isOneSoul = false;
		key = '';
		if (typeof soul === 'string') {
			key = soul;
			isOneSoul = true;
		} else if (soul && typeof soul === 'object') {
			if (typeof own(soul, '=') === 'string') {
				key = soul['='];
				isOneSoul = true;
			} else {
				const upto = own(soul, '<');
				// A radix key is longer than its soul: include every field of the last soul.
				setRange(own(soul, '*'), own(soul, '>'), typeof upto === 'string' ? upto + esc + LAST : undefined);
				if (own(soul, '*') !== undefined) {
					options.limit = 1;
				}
				if (typeof soul['*'] === 'string' && !own(soul, '>') && !own(soul, '<')) {
					// The same range, but without copying it out of the tree.
					key = soul['*'];
					options.start = options.end = undefined;
				}
			}
		}
		// A field lookup needs one soul; it does not apply to a scan of many.
		if (isOneSoul && key) {
			key += esc;
			if (typeof field === 'string') {
				key += options.atom = field;
			} else if (typeof own(field, '=') === 'string') {
				key += options.atom = field['='];
			} else {
				setRange(own(field, '*'), own(field, '>'), own(field, '<'));
				if (own(field, '*') !== undefined || options.start !== undefined || options.end !== undefined) {
					options.limit = 1;
				}
			}
		}
		if (!key && options.start === undefined && options.end === undefined) {
			options.limit = 1; // no condition at all: do not send the whole store
		}
		// Sets options.start and .end, which are counted from `key`, to what has the prefix and is within
		// the bounds. A condition that is not text comes from a faulty or hostile peer and is ignored.
		function setRange(prefix, from, upto) {
			if (typeof prefix === 'string' && prefix) {
				options.start = prefix;
				options.end = prefix + LAST;
			}
			if (typeof from === 'string' && !(from < options.start)) {
				options.start = from;
			}
			if (typeof upto === 'string' && !(upto > options.end)) {
				options.end = upto;
			}
		}
		const maxSize = own(get, '%');
		if (maxSize || options.limit) {
			options.limit = maxSize <= (options.pack || 1000 * 100) ? maxSize : 1;
		}
		if (own(field, '-') || own(soul, '-') || own(get, '-')) {
			options.reverse = true;
		}
		// gun.js answered from memory when one field was asked for by name and it is there. All other
		// queries have to be answered here.
		if (typeof soul === 'string' && field && typeof field === 'string') {
			const chain = own(root.next, soul);
			if (chain && chain.put && own(chain.next, field) && own(own(root.graph, soul), field) !== undefined) {
				return;
			}
		}
		const now = Gun.state();
		let startedAt = Date.now();
		visitedCount = 0;
		if (DBG) {
			DBG.sgm = startedAt;
		}
		// Radisk may call back several times for one GET (chunked reads;
		// info.more marks that more are coming -> '%' in the reply).
		// Result shapes handled below:
		//   info.unit + {':', '>'} object  one field (current format)
		//   a Radix tree                    many fields; walked with each()
		//   a string                        legacy "value>state" encoding,
		//                                   decoded via Radisk.decode (only
		//                                   present once lib/radmigtmp.js
		//                                   is loaded)
		// Bad records are reported to radisk.corrupt (quarantine/migration
		// hook in radisk.js) and skipped rather than failing the whole read.
		// Successful whole-node reads set chain `_.rad = now`, which the
		// in-memory short-circuit above checks on later GETs.
		radisk(
			key,
			(err, data, info) => {
				if (DBG) {
					DBG.sgr = Date.now();
				}
				if (DBG) {
					DBG.sgi = info;
				}
				try {
					opt.store.stats.get.time[getStatIndex % 50] = Date.now() - startedAt;
					++getStatIndex;
					opt.store.stats.get.count++;
					if (err) {
						opt.store.stats.get.err = err;
					}
				} catch (e) {} // statistics must never break a read
				if (console.STAT) {
					console.STAT(startedAt, Date.now() - startedAt, 'got', JSON.stringify(key));
				}
				startedAt = Date.now();
				info = info || '';
				let fieldValue;
				let fieldState;
				let isCutOff = false;
				if (
					info.unit &&
					data &&
					typeof data === 'object' &&
					(fieldValue = own(data, ':')) !== undefined &&
					typeof (fieldState = own(data, '>')) === 'number' &&
					isFinite(fieldState) &&
					isValidValue(fieldValue)
				) {
					// One field, current format.
					const keyParts = splitKey(key);
					const nodeSoul = keyParts[0];
					const fieldName = keyParts[1];
					graph = graph || Object.create(null);
					graph[nodeSoul] = Gun.state.ify(graph[nodeSoul], fieldName, fieldState, fieldValue, nodeSoul);
					root.$.get(nodeSoul).get(fieldName)._.rad = now;
				} else if (data) {
					// A tree of fields, or a legacy string.
					if (typeof data !== 'string') {
						if (options.atom) {
							if (info.unit && typeof data === 'object') {
								if (radisk.corrupt) {
									radisk.corrupt(splitKey(key)[0], 'Skipped corrupted stored property: ' + options.atom, {
										keep: true
									});
								}
							}
							data = undefined;
						} else {
							// `data` is a plain tree here, not a Radix function. each() returns true at the byte limit.
							isCutOff = Radix.map(data, each, options) === true;
						}
					}
					if (!graph && data) {
						each(data, '');
					}
					// The whole node was read, so later reads can be answered from memory (see above).
					if (!options.atom && !field && typeof soul === 'string' && !options.limit && !options.more) {
						root.$.get(soul)._.rad = now;
					}
				}
				if (DBG) {
					DBG.sgp = Date.now();
				}
				// PERF: preparing a large reply once took about 0.2s.
				if (console.STAT && (elapsed = Date.now() - startedAt) > 9) {
					console.STAT(startedAt, elapsed, 'got prep time');
					console.STAT(startedAt, visitedCount, 'got prep #');
				}
				visitedCount = 0;
				startedAt = Date.now();
				// PERF: `faith` marks data read from our own disk, so it can skip going through security again.
				// So whoever can write to the store's files is trusted.
				const faith = function () {};
				faith.faith = true;
				faith.rad = get;
				root.on('in', {
					'@': id,
					put: graph,
					'%': info.more || isCutOff ? 1 : undefined,
					err: ackError(err),
					_: faith,
					DBG
				});
				if (console.STAT && (elapsed = Date.now() - startedAt) > 9) {
					console.STAT(startedAt, elapsed, 'got emit', Object.keys(graph || {}).length);
				}
				graph = undefined; // shared with each(); start empty for the next chunk
			},
			options,
			DBG && (DBG.r = DBG.r || {})
		);
		if (DBG) {
			DBG.sgd = Date.now();
		}
		// PERF: this call was once measured at half a second.
		if (console.STAT && (elapsed = Date.now() - startedAt) > 9) {
			console.STAT(startedAt, elapsed, 'get call');
		}
		// Radix.map visitor: `field` is the key suffix below `key`, so key+field is
		// the full radix key "soul ESC field". Rebuilds graph[soul] one field
		// at a time and returns true (stop) once options.count reaches
		// options.limit.
		// Hoisted function declaration, called from the radisk() callback above.
		function each(record, field) {
			// PERF: this runs for every stored field.
			visitedCount++;
			if (!record) {
				return;
			}
			const keyParts = splitKey(key + field);
			const soul = keyParts[0];
			field = keyParts[1];
			if (!soul || field === undefined) {
				return;
			}
			if (options.limit && options.limit <= options.count) {
				return true;
			}
			let fieldValue;
			let fieldState;
			const nodeSoul = soul;
			const fieldName = field;
			if (typeof record !== 'string') {
				// Current format: {':': value, '>': state}.
				if (
					typeof record !== 'object' ||
					Array.isArray(record) ||
					(fieldValue = own(record, ':')) === undefined ||
					!isValidValue(fieldValue) ||
					typeof (fieldState = own(record, '>')) !== 'number' ||
					!isFinite(fieldState)
				) {
					if (radisk.corrupt) {
						radisk.corrupt(soul, 'Skipped corrupted stored property: ' + fieldName, { keep: true });
					}
					return;
				}
				graph = graph || Object.create(null);
				graph[nodeSoul] = Gun.state.ify(graph[nodeSoul], fieldName, fieldState, fieldValue, nodeSoul);
				options.count = (options.count || 0) + ((fieldValue || '').length || 9);
				return;
			}
			options.count = (options.count || 0) + record.length;
			const separatorIndex = record.lastIndexOf('>');
			if (separatorIndex < 0) {
				if (radisk.corrupt) {
					radisk.corrupt(soul, 'Skipped corrupted RAD property: ' + fieldName, { keep: true });
				}
				return;
			}
			const decode = Radisk.decode;
			if (!decode) {
				if (radisk.corrupt) {
					radisk.corrupt(soul, 'Skipped legacy RAD property (radmigtmp not loaded): ' + fieldName, {
						keep: true
					});
				}
				return;
			}
			const state = decode(record.slice(separatorIndex + 1), null, esc);
			record = decode(record.slice(0, separatorIndex), null, esc);
			if (typeof state !== 'number' || !isFinite(state) || !isValidValue(record)) {
				if (radisk.corrupt) {
					radisk.corrupt(soul, 'Skipped corrupted RAD value/state: ' + fieldName, { keep: true });
				}
				return;
			}
			graph = graph || Object.create(null);
			graph[soul] = Gun.state.ify(graph[soul], field, state, record, soul);
		}
	});
	isValidValue = Gun.valid;
	// Read statistics: the last 50 durations and a counter, filled in by the GET handler.
	(opt.store || {}).stats = { get: { time: {}, count: 0 }, put: { time: {}, count: 0 } };
	getStatIndex = 0;
});
