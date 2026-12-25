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
//        -> root 'in' {'@': id, put: graph, '%': more?1, err, _: faith}.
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
// The 4th radisk() argument `false && id` is always false: it would let the
// fields of one message share a single ack, but that is switched off.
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
	const emptyObject = Object.create(null);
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
	const esc = String.fromCharCode(27);
	// Scratch value for the console.STAT timings below.
	let elapsed = 0;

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
					root.on('in', { '@': id, err, DBG });
					return;
				}
				root.on('in', { '@': id, ok, DBG });
			},
			false && id,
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
	// Then: skip the disk entirely if the field/node is already in memory
	// (root.graph has the atom, or the node chain is flagged `.rad`).
	root.on('get', function (msg) {
		let visitedCount;
		let key;
		let graph;
		let options;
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
		options = {};
		let found;
		let isPrefix;
		if (typeof soul === 'string') {
			key = soul;
		} else if (soul && typeof soul === 'object') {
			found = own(soul, '*');
			if (found !== undefined) {
				options.limit = isPrefix = 1;
			}
			found = own(soul, '>');
			if (found !== undefined) {
				options.start = found;
			}
			found = own(soul, '<');
			if (found !== undefined) {
				options.end = found;
			}
			found = isPrefix
				? typeof own(soul, '*') === 'string'
					? soul['*']
					: ''
				: typeof own(soul, '*') === 'string'
					? soul['*']
					: typeof own(soul, '=') === 'string'
						? soul['=']
						: undefined;
			key = found;
			isPrefix = null;
		}
		if (key && !options.limit) {
			// A field lookup needs one soul; it does not apply to a soul* scan.
			if (typeof field === 'string') {
				key = key + esc + (options.atom = field);
			} else if (field && typeof field === 'object') {
				found = own(field, '>');
				if (found !== undefined) {
					options.start = found;
					options.limit = 1;
				}
				found = own(field, '<');
				if (found !== undefined) {
					options.end = found;
					options.limit = 1;
				}
				found = own(field, '*');
				if (found !== undefined) {
					options.limit = isPrefix = 1;
				}
				found = isPrefix
					? typeof found === 'string'
						? found
						: ''
					: typeof found === 'string'
						? found
						: (options.atom = typeof own(field, '=') === 'string' ? field['='] : '');
				if (key) {
					key = key + esc + (found || '');
				}
			}
		}
		found = own(get, '%');
		if (found || options.limit) {
			options.limit = found <= (options.pack || 1000 * 100) ? found : 1;
		}
		if (own(field, '-') || own(soul, '-') || own(get, '-')) {
			options.reverse = true;
		}
		if (typeof soul === 'string' && (found = (root.next || emptyObject)[soul]) && found.put) {
			if (typeof options.atom === 'string') {
				found = (found.next || emptyObject)[options.atom];
				if (
					found &&
					found.root &&
					found.root.graph &&
					found.root.graph[soul] &&
					found.root.graph[soul][options.atom]
				) {
					return;
				}
			} else if (found && found.rad) {
				return;
			}
		}
		const now = Gun.state();
		let startedAt = Date.now();
		visitedCount = 0;
		let totalPrepTime = 0;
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
			key || '',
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
					const keyParts = key.split(esc);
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
									radisk.corrupt(key.split(esc)[0], 'Skipped corrupted stored property: ' + options.atom, {
										keep: true
									});
								}
							}
							data = undefined;
						} else {
							Radix.map(data, each, options); // data is a plain tree here, not a Radix function
						}
					}
					if (!graph && data) {
						each(data, '');
					}
					// TODO: !has what about soul lookups?
					if (!options.atom && !field && typeof soul === 'string' && !options.limit && !options.more) {
						root.$.get(soul)._.rad = now;
					}
				}
				if (DBG) {
					DBG.sgp = Date.now();
				}
				// TODO: PERF: preparing a reply once took about 0.2s. Can it be cached,
				// or the first start date be reused?
				if (console.STAT && (elapsed = Date.now() - startedAt) > 9) {
					console.STAT(startedAt, elapsed, 'got prep time');
					console.STAT(startedAt, visitedCount, 'got prep #');
				}
				totalPrepTime += elapsed;
				visitedCount = 0;
				startedAt = Date.now();
				// PERF: `faith` marks data read from our own disk, so it can skip going through security again.
				// TODO: this should be audited.
				const faith = function () {};
				faith.faith = true;
				faith.rad = get;
				root.on('in', {
					'@': id,
					put: graph,
					'%': info.more ? 1 : undefined,
					err: err || undefined,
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
		function each(record, field, segment, path) {
			// TODO: PERF: this runs for every stored field and needs to be faster.
			visitedCount++;
			if (!record) {
				return;
			}
			field = (key + field).split(esc);
			if (field.length < 2) {
				return;
			}
			const soul = field.slice(0, 1)[0];
			field = field.slice(-1)[0];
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
