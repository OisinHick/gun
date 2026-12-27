// gun/lib/radisk.js — RAD: Radix-tree storage engine (chunked, sorted KV).
//
// Radisk(opt) returns `radisk`, a single read/write function over a sorted key
// space, persisted as many small JSON "chunk" files through a pluggable
// blob store (opt.store: {get, put, list?}; lib/rfs.js on Node,
// lib/rindexed.js / lib/ropfs.js etc. in browsers, lib/rs3.js for S3):
//   radisk(key, value, cb)   write (batched, acked after the file write)
//   radisk(key, cb, options) read one key, or a range/prefix via options
// It knows nothing about GUN nodes; lib/store.js maps GUN onto it with keys
// "soul\x1bfield" and values {':': value, '>': state}. Merging is done by
// GUN (HAM) before the write; radisk itself just overwrites, unless an
// opt.compare(old, new, key, file) hook is supplied.
//
// ON-DISK LAYOUT (inside the store's directory, default `radata/`):
//   - every file holds one contiguous range of keys, as JSON of the radix
//     tree's internal object (`rad.$`): nested prefix-compressed keys with
//     the value at '' — e.g. keys "soul1\x1bname", "soul1\x1bnick" become
//     {"soul":{"1\u001bn":{"ame":{"":{...}},"ick":{"":{...}}}}}.
//   - a file is NAMED after the first (lowest) key of its range, encoded by
//     Radisk.enc. The first chunk is always opt.code.from = '!' and also
//     catches every key that sorts below the next boundary.
//   - the directory file, name String.fromCharCode(28) (on disk "%1C"), is
//     itself a radix chunk mapping boundary key -> 1 (0 = removed). To find
//     a key's file, radisk.find takes the greatest boundary <= key.
//   - when a chunk's JSON exceeds opt.chunk (default 1MB) radisk.write.split
//     halves it at the median key (recursively), writes the new upper
//     halves, adds their boundaries to the directory, then rewrites the
//     original file with the lower half. No single file may reach opt.max.
//   - files not starting with '{' are the legacy pre-JSON "RAD" text
//     format; they are decoded by Radisk.radec from lib/radmigtmp.js.
//   - a split whose last step (rewriting the original file) failed or was cut off leaves old
//     copies of the moved keys there: staleUpperHalf and migration.flush take them out.
//   - corrupt chunks may be copied to '.corrupt.<enc(file)>' (quarantine;
//     opt.corruptQuarantine === false disables) and the chunk is dropped
//     from the directory. A missing/corrupt directory is rebuilt from
//     opt.store.list() (rebuild), decoding boundary keys from file names.
// File names (Radisk.enc): keys matching /^[a-z0-9_~!-]{1,128}$/ (and not a
// Windows reserved name) are used verbatim; otherwise encodeURIComponent,
// then uppercase A-Z -> ',a'..',z' (safe on case-insensitive filesystems),
// '*' -> %2A, leading/trailing '.' and a '.tmp' suffix escaped, lone
// surrogates -> ',_d8xx'. Names over 128 chars become a 16-char prefix +
// ',~' + 32 hex chars of sha256(key); those cannot be decoded, so
// boundary() reads the file and takes its smallest key instead.
//
// WRITE PATH: .save puts the pair in the in-memory batch .batch (a Radix)
// and queues the callback. The batch flushes after opt.until ms (default
// 250, alias opt.wait) or at once when it reaches opt.batch entries
// (default 10000). .flush walks the batch in key order, one target file
// range at a time (.find.range): load the file (cache .disk or .parse),
// apply the batch entries, .write it; when all ranges are done every
// queued callback gets (err) or (undefined, 1). Only one flush runs at a
// time (`flushingBatch`); writes arriving meanwhile start a new batch.
// READ PATH: .read finds the file for the key (or range start), parses it
// (deduplicated per file via `parses`, cached in .disk with a size-capped
// pool: opt.cache or max(16 * opt.chunk, min(opt.max, 64MB))), slices it
// with .range, and for range/prefix reads continues into following files
// (options.more / .next), calling back once per chunk until .limit bytes have
// been parsed. Unflushed batch data is overlaid (collectPending/overlayPending) so reads see
// their own pending writes.
//
// Loading: required by lib/store.js (Node) or taken from window.Radisk;
// tests require it directly (test/rad/*, test/panic/radisk_split_failure.js).
// Exports: module.exports = Radisk, window.Radisk (browser), plus statics
// Radisk.enc / dec / hash / sha256 / Radix / ackError and, once lib/radmigtmp.js is
// present, Radisk.migrate / encode / decode / radec / radfirst.
// Radisk(opt) is memoized per opt.file in Radisk.has.
// Migration hook: unless opt.migrate === false, Radisk.migrate /
// window.RadiskMigrate / require('./radmigtmp') is called as
// fn(radisk, opt, api) and the returned `migration` object can intercept parse, save,
// miss, corrupt, flush, heal, init and file-name matching. Every
// `migration && migration.x && ...` check below is that optional hook.
// Gotchas: several variables (`noop`, `Gun`, `Radix`, WINDOWS_RESERVED) are
// declared at the top but only assigned further down, before first use.
// `opt.jsonify` is forced to true and not read in this file. The DBG objects
// passed around collect timestamps for performance debugging.
(function () {
	let nodeCrypto;
	let Gun;
	let Radix;

	let WINDOWS_RESERVED;
	const hasOwn = Object.prototype.hasOwnProperty;

	function Radisk(opt) {
		let noop;
		let cacheLimit;
		let cacheUsed;
		let cachePool;
		let cacheEntries;
		let locks;
		let flushPending;
		let flushingBatch;
		let liveParses;
		let radisk;
		let defer;
		let migration;
		let decodeName;
		let encodeName;

		opt = opt || {};
		opt.log = opt.log || console.log;
		opt.file = String(opt.file || 'radata');
		const existing = (Radisk.has || (Radisk.has = Object.create(null)))[opt.file];
		if (existing) {
			return existing;
		}

		// Defaults. opt.max mirrors gun.js Mesh()'s message cap (~90MB): no
		// chunk file may be that big. opt.code.from '!' is the name of the
		// first chunk file (and lower bound for split points, see canSplitAt).
		opt.max = opt.max || (opt.memory ? opt.memory * 999 * 999 : 300000000) * 0.3;
		opt.until = opt.until || opt.wait || 250;
		opt.batch = opt.batch || 10 * 1000;
		opt.chunk = opt.chunk || 1024 * 1024 * 1; // 1MB
		opt.code = opt.code || {};
		opt.code.from = opt.code.from || '!';
		opt.jsonify = true;

		const reservedNames = WINDOWS_RESERVED;
		encodeName = Radisk.enc;
		decodeName = Radisk.dec;
		// Boundary recovery helpers (used by the directory rebuild). smallestKey() walks
		// a parsed chunk's JSON tree in sorted order and returns its smallest
		// key; boundaryFromContent() gets that from a file's content (JSON or legacy RAD via
		// radfirst) and accepts it only if it re-encodes to the file name;
		// boundary() decodes the name directly unless it is a hashed ',~' name,
		// in which case it must read the file.
		function smallestKey(root) {
			if (!root || typeof root !== 'object' || Array.isArray(root)) {
				return '';
			}
			const stack = [[root, '', Object.keys(root).sort(), 0]];
			while (stack.length) {
				const frame = stack[stack.length - 1];
				const node = frame[0];
				const prefix = frame[1];
				const childKeys = frame[2];
				if (frame[3] >= childKeys.length) {
					stack.pop();
					continue;
				}
				const segment = childKeys[frame[3]++];
				if (segment === '') {
					return prefix;
				}
				const child = node[segment];
				if (!child || typeof child !== 'object' || Array.isArray(child)) {
					return prefix + segment;
				}
				stack.push([child, prefix + segment, Object.keys(child).sort(), 0]);
			}
			return undefined;
		}
		function boundaryFromContent(file, data) {
			let key = undefined;
			try {
				const text = typeof data === 'string' ? data : data && data.toString ? data.toString() : '';
				if (text) {
					if (text[0] === '{') {
						key = smallestKey(JSON.parse(text));
					} else if (String.fromCharCode(31) === text[0]) {
						const readFirstKey = (migration && migration.radfirst) || Radisk.radfirst;
						if (readFirstKey) {
							key = readFirstKey(text);
						}
					}
				}
			} catch (e) {
				key = undefined;
			}
			if (
				typeof key === 'string' &&
				(encodeName(key) === file || (migration && migration.match && migration.match(key, file)))
			) {
				return key;
			}
			if (file.indexOf(',~') >= 0) {
				return undefined;
			}
			const decodedKey = decodeName(file);
			if (
				typeof decodedKey === 'string' &&
				(encodeName(decodedKey) === file ||
					(migration && migration.match && migration.match(decodedKey, file)))
			) {
				return decodedKey;
			}
			return undefined;
		}
		function boundary(file, callback) {
			if (file.indexOf(',~') < 0) {
				const key = decodeName(file);
				if (
					typeof key === 'string' &&
					(encodeName(key) === file || (migration && migration.match && migration.match(key, file)))
				) {
					callback(key);
					return;
				}
				let oldKey;
				if (migration) {
					try {
						oldKey = decodeURIComponent(file);
					} catch (e) {} // not a name that RAD made
				}
				callback(oldKey);
				return;
			}
			if (!opt.store || !opt.store.get) {
				callback(undefined);
				return;
			}
			opt.store.get(file, (err, data) => {
				callback(boundaryFromContent(file, data));
			});
		}
		// A chunk may only start at a key >= opt.code.from, the name of the first file.
		function canSplitAt(key) {
			return opt.code.from <= key;
		}
		// The valid split key closest to the middle of a tree with `total` keys; undefined if there is none.
		function nearestBoundary(tree, total) {
			let position = 0;
			const middle = total / 2;
			let bestKey = undefined;
			let bestDistance = Infinity;
			Radix.map(tree, (value, key) => {
				const index = position++;
				if (index < 1 || !canSplitAt(key)) {
					return;
				}
				let distance = index - middle;
				if (distance < 0) {
					distance = -distance;
				}
				if (distance < bestDistance) {
					bestDistance = distance;
					bestKey = key;
				}
			});
			return bestKey;
		}
		// True for a plain value, false for undefined and for trees/objects.
		function isAtomic(value) {
			return value !== undefined && (!value || typeof value !== 'object');
		}
		defer = 'undefined' === typeof setImmediate ? setTimeout : setImmediate;
		const yieldTurn = setTimeout.turn || defer;
		const eachProp = Radix.object;
		let elapsed = 0;

		if (!opt.store) {
			return opt.log('ERROR: Radisk needs `opt.store` interface with `{get: fn, put: fn (, list: fn)}`!');
		}
		if (!opt.store.put) {
			return opt.log('ERROR: Radisk needs `store.put` interface with `(file, data, cb)`!');
		}
		if (!opt.store.get) {
			return opt.log('ERROR: Radisk needs `store.get` interface with `(file, cb)`!');
		}

		if ('undefined' !== typeof require) {
			require('./yson');
		}
		// JSON.parse with a callback(err, data); uses JSON.parseAsync (lib/yson.js) if installed.
		function parseJson(text, callback, reviver) {
			if (JSON.parseAsync) {
				return JSON.parseAsync(text, callback, reviver);
			}
			let parsed;
			try {
				parsed = JSON.parse(text, reviver);
			} catch (e) {
				return callback(e);
			}
			callback(undefined, parsed);
		}

		// The instance: radisk(key, cb, options) reads (a function as 2nd arg), anything
		// else is a write radisk(key, value, cb, tag, DBG). `tag` lets several writes
		// share one callback per batch (batch.tags); lib/store.js passes false.
		radisk = function (key, data, callback, tag, DBG) {
			if (typeof data === 'function') {
				const options = callback || {};
				radisk.read(key, isolate(data), options, DBG || tag);
				return;
			}
			radisk.save(key, data, isolate(callback), tag, DBG);
		};
		// An error thrown by a caller's callback must not stop the engine halfway: the other callbacks of
		// the batch would never run, and no later write would be saved. Throw it on a turn of its own.
		function isolate(callback) {
			if (typeof callback !== 'function') {
				return callback;
			}
			return function (err, data, options) {
				try {
					callback(err, data, options);
				} catch (e) {
					setTimeout(() => {
						throw e;
					}, 0);
				}
			};
		}
		migration = null;
		radisk.corrupt = function (file, reason, info) {
			return migration && migration.corrupt && migration.corrupt(file, reason, info);
		};
		// parses[file]: callbacks waiting on an in-progress parse of that file.
		// liveParses[file]: info objects of parses in flight; markStale(file) marks them
		// stale after a write so readers re-parse / use radisk.disk instead.
		const parses = Object.create(null);
		liveParses = Object.create(null);
		function markStale(file) {
			const infos = liveParses[file];
			if (!infos) {
				return;
			}
			for (let i = 0; i < infos.length; i++) {
				infos[i].stale = true;
			}
			delete liveParses[file];
		}
		flushingBatch = null;
		flushPending = false;
		// Files whose upper half was moved to new files by a split, but that could not be written again
		// themselves. On disk they still hold old copies of those keys, which parse() leaves out.
		const staleUpperHalf = Object.create(null);
		// Pending writes: rad = the entries, Q = callbacks, tags = one callback per
		// tag, count = writes so far, to = flush timer.
		function newBatch() {
			return { rad: Radix(), Q: [], tags: Object.create(null), count: 0, to: null, DBG: null };
		}
		// Flush right away when the batch is full, else after opt.until ms.
		function scheduleFlush(batch) {
			if (batch.count >= opt.batch) {
				if (batch.to) {
					clearTimeout(batch.to);
					batch.to = null;
				}
				if (flushingBatch) {
					flushPending = true;
					return;
				}
				defer(radisk.flush, 0);
				return;
			}
			if (!batch.to) {
				batch.to = setTimeout(radisk.flush, opt.until);
			}
		}
		// Write the current batch to disk, one file range at a time:
		// flushFrom(cursor) takes the first batch key >= cursor, asks .find.range
		// for the file covering it and the next boundary, collects the batch
		// entries below that boundary, merges them into the file's tree
		// and .write()s it, then recurses from the next boundary. A file that
		// the directory lists but which is missing/corrupt is dropped from the
		// directory (.find.bad) and the range is retried, so its keys fall
		// into the preceding file.
		radisk.flush = function () {
			let batchError;
			if (flushingBatch) {
				flushPending = true;
				return;
			}
			const batch = radisk.batch;
			if (!batch || !batch.count) {
				return;
			}
			flushingBatch = batch;
			radisk.batch = null;
			flushPending = false;
			if (batch.to) {
				clearTimeout(batch.to);
				batch.to = null;
			}

			// Batch done: call every queued callback, then start the next flush if one is due.
			function finish() {
				flushingBatch = null;
				let tag;
				let i = 0;
				const acks = batch.Q;
				const count = acks.length;
				for (tag in batch.tags) {
					const ack = batch.tags[tag];
					if (ack) {
						ack(batchError, batchError ? undefined : 1);
					}
				}
				for (; i < count; i++) {
					const ack = acks[i];
					if (ack) {
						ack(batchError, batchError ? undefined : 1);
					}
				}
				if (
					!flushingBatch &&
					radisk.batch &&
					radisk.batch.count &&
					(flushPending || radisk.batch.count >= opt.batch)
				) {
					defer(radisk.flush, 0);
				}
			}
			function flushFrom(cursor) {
				let next;
				let entries;
				let end;
				let file;
				let start;

				Radix.map(
					batch.rad,
					(value, key) => {
						start = key;
						return true;
					},
					cursor === undefined ? {} : { start: cursor }
				);
				if (start === undefined) {
					finish();
					return;
				}
				const range = radisk.find.range(start);
				file = range.file;
				end = range.next;
				entries = [];
				next = undefined;
				Radix.map(
					batch.rad,
					(value, key) => {
						if (end !== undefined && key >= end) {
							next = key;
							return true;
						}
						entries.push([key, value]);
					},
					{ start }
				);
				function merge(err, chunk, info) {
					function skipRange() {
						if (next !== undefined) {
							flushFrom(next);
						} else {
							finish();
						}
					}
					// Merge the batch entries into the chunk and write it, then go on with the next range.
					function apply() {
						if (!chunk && file !== opt.code.from) {
							radisk.find.bad(file, () => {
								defer(() => {
									flushFrom(start);
								}, 0);
							});
							return;
						}
						const evicted =
							migration && migration.check && migration.flush && chunk
								? migration.flush(file, chunk, end)
								: null;
						if (evicted) {
							chunk = evicted.disk;
							if (radisk.disk[file]) {
								radisk.disk[file] = chunk;
							}
						}
						chunk = chunk || Radix();
						chunk.file = file;
						let i = 0;
						const count = entries.length;
						let value;
						for (; i < count; i++) {
							const entry = entries[i];
							const key = entry[0];
							value = entry[1];
							if (opt.compare) {
								value = opt.compare(chunk(key), value, key, file);
								if (value === undefined) {
									continue;
								}
							}
							chunk(key, value);
						}
						function nextRange() {
							if (next !== undefined) {
								flushFrom(next);
							} else {
								finish();
							}
						}
						function writeChunk(force) {
							radisk.write(
								file,
								chunk,
								(writeError) => {
									if (writeError && !batchError) {
										batchError = writeError;
									}
									nextRange();
								},
								force,
								batch.DBG
							);
						}
						if (!evicted || !evicted.items.length) {
							writeChunk();
							return;
						}
						// Save the misplaced keys where they belong before this file is written without them, so
						// that a crash in between loses nothing.
						migration.heal(evicted.items, batch.DBG, (healError) => {
							if (healError) {
								migration.putBack(file, chunk, evicted.items);
								batchError = batchError || healError;
							}
							writeChunk(!!healError);
						});
					}
					if (err && info && info.corrupt) {
						const quarantined = migration && migration.corrupt && migration.corrupt(file, err, info);
						if (file !== opt.code.from) {
							radisk.find.bad(file, () => {
								defer(() => {
									flushFrom(start);
								}, 0);
							});
							return;
						}
						if (quarantined) {
							err = undefined;
							chunk = Radix();
							chunk.file = file;
							apply();
							return;
						}
						if (
							opt.corruptQuarantine !== false &&
							typeof info.raw === 'string' &&
							opt.store &&
							opt.store.put
						) {
							opt.store.put('.corrupt.' + encodeName(file), info.raw, (quarantineError) => {
								if (quarantineError) {
									batchError = batchError || err;
									skipRange();
									return;
								}
								err = undefined;
								chunk = Radix();
								chunk.file = file;
								apply();
							});
							return;
						}
						batchError = batchError || err;
						skipRange();
						return;
					}
					if (err) {
						batchError = batchError || err;
						skipRange();
						return;
					}
					apply();
				}
				if (radisk.disk[file]) {
					merge(undefined, radisk.disk[file]);
					return;
				}
				radisk.parse(file, merge, undefined, batch.DBG, true);
			}
			radisk.find.ready((directory, err) => {
				if (err) {
					batchError = batchError || err;
					finish();
					return;
				}
				flushFrom(undefined);
			});
		};
		// Queue one write in the current batch; callback(err) or callback(undefined, 1) after the flush.
		radisk.save = function (key, data, callback, tag, DBG) {
			if (key === '' || key === undefined || key === null) {
				(callback || noop)('No key!');
				return;
			}
			const batch = radisk.batch || (radisk.batch = newBatch());
			batch.rad(key, data);
			batch.count++;
			callback = callback || function () {};
			if (tag) {
				if (!batch.tags[tag]) {
					batch.tags[tag] = callback;
				}
			} else {
				batch.Q.push(callback);
			}
			if (DBG && !batch.DBG) {
				batch.DBG = DBG;
			}
			scheduleFlush(batch);
		};
		// Parsed-chunk cache. radisk.disk[file] = parsed Radix tree. `cacheEntries` + `cachePool`
		// form a FIFO of [file, bytes, tree] entries accounted in `cacheUsed`;
		// evict() drops the oldest until cacheUsed <= cacheLimit. pin()/free() hold a
		// lock count so a file being written is never evicted; free(.., keep = true)
		// moves it back into the cache after a successful write.
		radisk.disk = Object.create(null);
		locks = Object.create(null);
		cacheEntries = Object.create(null);
		cachePool = [];
		cacheUsed = 0;
		cacheLimit = opt.cache || Math.max(opt.chunk * 16, Math.min(opt.max, 64 * 1024 * 1024));
		function evict() {
			let remaining = cachePool.length;
			while (cacheUsed > cacheLimit && cachePool.length > 1 && remaining-- > 0) {
				const entry = cachePool.shift();
				if (cacheEntries[entry[0]] !== entry) {
					continue;
				}
				if (locks[entry[0]]) {
					cachePool.push(entry);
					continue;
				}
				cacheUsed -= entry[1];
				delete cacheEntries[entry[0]];
				if (radisk.disk[entry[0]] === entry[2]) {
					delete radisk.disk[entry[0]];
				}
			}
		}
		function pin(file, tree) {
			locks[file] = (locks[file] || 0) + 1;
			radisk.disk[file] = tree;
		}
		function free(file, tree, keep) {
			let lockCount = locks[file];
			if (lockCount) {
				if (!--lockCount) {
					delete locks[file];
				} else {
					locks[file] = lockCount;
				}
			}
			if (!lockCount && radisk.disk[file] === tree) {
				if (keep) {
					return track(file, tree);
				}
				delete radisk.disk[file];
				const entry = cacheEntries[file];
				if (entry) {
					cacheUsed -= entry[1];
					entry[2] = null;
					delete cacheEntries[file];
				}
			}
		}
		// Add or update the cache entry of a parsed chunk and evict others if the cache is over its limit.
		function track(file, tree, size) {
			const existing = cacheEntries[file];
			const bytes = size || tree.size || opt.chunk;
			if (existing) {
				cacheUsed += bytes - existing[1];
				existing[1] = bytes;
				existing[2] = tree;
				evict();
				return tree;
			}
			const entry = (cacheEntries[file] = [file, bytes, tree]);
			cacheUsed += bytes;
			cachePool.push(entry);
			evict();
			return tree;
		}
		// Cache a chunk that was just read. If another copy is cached already, that one wins and is returned.
		function hold(file, tree, size) {
			const cached = radisk.disk[file];
			if (cached && cacheEntries[file] && cacheEntries[file][2] === cached) {
				return cached;
			}
			if (!cached) {
				radisk.disk[file] = tree;
			} else {
				tree = cached;
			}
			return track(file, tree, size);
		}

		// Serialize one chunk tree and store it under encodeName(file). Too big
		// (> opt.chunk) and more than one key -> .write.split. options.force skips
		// the split check; options.text reuses an already stringified body. After the
		// store ack the file is added to the directory (.find.add — a no-op if
		// already listed), so a new file is only discoverable once its own
		// bytes are durable.
		let writeCount = 0;
		radisk.write = function (file, tree, callback, options, DBG) {
			if (!tree) {
				callback('No radix!');
				return;
			}
			options = typeof options === 'object' ? options : { force: options };
			file = tree.file || (tree.file = file);
			if (!file) {
				callback('What file?');
				return;
			}
			let text = typeof options.text === 'string' ? options.text : '';
			let startedAt = Date.now();
			if (DBG) {
				DBG.w = startedAt;
			}
			if (!text) {
				try {
					text = JSON.stringify(tree.$ || {});
				} catch (e) {
					// Drop the cached tree, or the value that cannot be saved would block every later write.
					if (!locks[file] && radisk.disk[file] === tree) {
						free(file, tree);
					}
					callback('Cannot radisk!');
					return;
				}
			}
			if (DBG) {
				DBG.ws = Date.now();
			}
			if (console.STAT) {
				console.STAT(startedAt, Date.now() - startedAt, 'rad stringified JSON');
			}
			if (!options.force && opt.chunk < text.length) {
				let keyCount = 0;
				Radix.map(tree, () => {
					// more than 1 item
					if (keyCount++) {
						return true;
					}
				});
				if (keyCount > 1) {
					return radisk.write.split(tree, callback, options, DBG);
				}
			}
			if (opt.max && opt.max <= text.length) {
				if (!locks[file] && radisk.disk[file] === tree) {
					free(file, tree);
				}
				callback('Data too big!');
				return;
			}
			tree.size = text.length;
			pin((file = tree.file || file), tree);
			startedAt = Date.now();
			if (DBG) {
				DBG.wd = startedAt;
			}
			opt.store.put(encodeName(file), text, (err, ok) => {
				if (DBG) {
					DBG.wp = Date.now();
				}
				if (console.STAT) {
					console.STAT(
						startedAt,
						(elapsed = Date.now() - startedAt),
						'wrote disk',
						JSON.stringify(file),
						++writeCount,
						'total all writes.'
					);
				}
				if (err) {
					free(file, tree);
					callback(err, ok);
					return;
				}
				delete staleUpperHalf[file];
				radisk.find.add(file, (directoryError) => {
					if (DBG) {
						DBG.wa = Date.now();
					}
					markStale(file);
					delete parses[file];
					if (migration && migration.wrote) {
						migration.wrote(file);
					}
					if (directoryError) {
						free(file, tree);
						callback(directoryError);
						return;
					}
					callback(undefined, ok || 1);
					free(file, tree, true);
				});
			});
		};

		// Split an oversized chunk. Using an explicit stack, each tree whose
		// JSON exceeds opt.chunk is cut at its median key `splitKey` (keys >= splitKey go
		// to a new tree named after it, the rest stay under the current name);
		// if the median is not a valid split point (canSplitAt) the closest valid
		// one (nearestBoundary) is used. Output order: parts[0] is the original file name.
		// The new files parts[1..] are written first (max 2 in parallel), then
		// added to the directory in one write, and only then is parts[0]
		// rewritten — so until the very last step the original file still
		// holds every key, and new files only become reachable once all of
		// them are written and listed.
		radisk.write.split = function (source, callback, options, DBG) {
			let pumping;
			let finished;
			let newFiles;
			let writtenParts;
			let inFlight;
			let nextPart;
			let lowerTree;
			let splitKey;
			let upperTree;
			let moved;
			let upperCount;
			let keyCount;
			let text;
			function fail(message) {
				if (!locks[source.file] && radisk.disk[source.file] === source) {
					free(source.file, source);
				}
				callback(message);
				return true;
			}
			const parts = [];
			const stack = [[source.file, source]];
			while (stack.length) {
				const frame = stack.pop();
				const name = frame[0];
				const tree = frame[1];
				try {
					text = JSON.stringify(tree.$ || {});
				} catch (e) {
					return fail('Cannot radisk!');
				}
				if (text.length <= opt.chunk) {
					if (opt.max && opt.max <= text.length) {
						return fail('Data too big!');
					}
					tree.file = name;
					parts.push({ file: name, rad: tree, text: text });
					continue;
				}
				keyCount = 0;
				Radix.map(tree, () => {
					keyCount++;
				});
				if (keyCount <= 1) {
					if (opt.max && opt.max <= text.length) {
						return fail('Data too big!');
					}
					tree.file = name;
					parts.push({ file: name, rad: tree, text: text });
					continue;
				}
				upperCount = Math.ceil(keyCount / 2);
				moved = 0;
				upperTree = Radix();
				splitKey = undefined;
				Radix.map(
					tree,
					(value, key) => {
						upperTree((splitKey = key), value);
						if (upperCount <= ++moved) {
							return true;
						}
					},
					{ reverse: 1 }
				);
				if (!splitKey || splitKey === name) {
					if (opt.max && opt.max <= text.length) {
						return fail('Data too big!');
					}
					tree.file = name;
					parts.push({ file: name, rad: tree, text: text });
					continue;
				}
				if (!canSplitAt(splitKey)) {
					// The median sorts below the first file's name: split at the nearest valid boundary instead.
					splitKey = nearestBoundary(tree, keyCount);
					if (splitKey === undefined || splitKey === name) {
						if (opt.max && opt.max <= text.length) {
							return fail('Data too big!');
						}
						tree.file = name;
						parts.push({ file: name, rad: tree, text: text });
						continue;
					}
					upperTree = Radix();
					Radix.map(tree, (value, key) => {
						if (key >= splitKey) {
							upperTree(key, value);
						}
					});
				}
				lowerTree = Radix();
				Radix.map(tree, (value, key) => {
					if (key >= splitKey) {
						return true;
					}
					lowerTree(key, value);
				});
				stack.push([splitKey, upperTree]);
				stack.push([name, lowerTree]);
			}
			if (parts.length <= 1) {
				radisk.write(
					source.file,
					source,
					callback,
					{ force: true, text: parts[0] ? parts[0].text : undefined },
					DBG
				);
				return true;
			}
			nextPart = parts.length - 1;
			inFlight = 0;
			let writeError; // the first one
			writtenParts = [];
			newFiles = [];
			finished = false;
			pumping = false;
			function releaseParts(keepCached) {
				for (let j = 0; j < writtenParts.length; j++) {
					free(writtenParts[j].file, writtenParts[j].rad, keepCached);
				}
			}
			// The split failed and the source file still holds everything. Delete the new files that are not
			// listed: after a restart they would be found, and answer with old data.
			function abandon(err) {
				releaseParts();
				if (!locks[source.file] && radisk.disk[source.file] === source) {
					free(source.file, source);
				}
				const leftovers = writtenParts.filter((part) => !radisk.find.listed(part.file));
				(function removeNext() {
					const part = leftovers.pop();
					if (!part || !opt.store.del) {
						callback(err);
						return;
					}
					opt.store.del(encodeName(part.file), removeNext);
				})();
			}
			// All new files are written, or one failed: see the order described above.
			function done() {
				if (finished) {
					return;
				}
				finished = true;
				if (writeError) {
					abandon(writeError);
					return;
				}
				radisk.find.add(newFiles, (addError) => {
					if (addError) {
						abandon(addError);
						return;
					}
					releaseParts(true);
					staleUpperHalf[parts[0].file] = true;
					radisk.write(parts[0].file, parts[0].rad, callback, { force: true, text: parts[0].text }, DBG);
				});
			}
			// Store one of the new files and pin it in the cache until the split is done.
			function writePart(part) {
				part.rad.size = part.text.length;
				pin(part.file, part.rad);
				opt.store.put(encodeName(part.file), part.text, (err) => {
					inFlight--;
					if (err) {
						free(part.file, part.rad);
						if (!writeError) {
							writeError = err;
						}
					} else {
						markStale(part.file);
						delete parses[part.file];
						if (migration && migration.wrote) {
							migration.wrote(part.file);
						}
						writtenParts.push(part);
						newFiles.push(part.file);
					}
					if (!pumping) {
						pump();
					}
				});
			}
			// Start writes while fewer than 2 are running; `pumping` guards against synchronous store callbacks.
			function pump() {
				if (pumping) {
					return;
				}
				pumping = true;
				while (!writeError && inFlight < 2 && nextPart >= 1) {
					inFlight++;
					writePart(parts[nextPart--]);
				}
				pumping = false;
				if (inFlight === 0 && (writeError || nextPart < 1)) {
					done();
				}
			}
			pump();
			return true;
		};

		// Restrict a subtree to options.start..end (inclusive, lexical). Returns
		// the tree unchanged without bounds, an atomic value as-is.
		radisk.range = function (tree, options) {
			if (tree === undefined || !options) {
				return;
			}
			if (options.start === undefined && options.end === undefined) {
				return tree;
			}
			if (isAtomic(tree)) {
				return tree;
			}
			const selected = Radix();
			Radix.map(
				tree,
				(value, key) => {
					selected(key, value);
				},
				options
			);
			return selected('');
		};

		(function () {
			// Merge what one batch holds for `key` into `result`, which is null,
			// {unit: 1, val} for a single value, or {unit: 0, rad} for a subtree.
			function mergeFrom(result, batchTree, key, options) {
				const pendingValue = batchTree(key);
				const isUnit = batchTree.unit;
				if (pendingValue === undefined) {
					return result;
				}
				if (isUnit) {
					if (result && result.unit && opt.compare) {
						const winner = opt.compare(result.val, pendingValue, key);
						return winner !== undefined ? { unit: 1, val: winner } : result;
					}
					return { unit: 1, val: pendingValue };
				}
				// Only longer keys are waiting here. The value of the key itself comes first, as in a Radix.
				if (result && result.unit) {
					return result;
				}
				const subtree = radisk.range(pendingValue, options);
				if (!subtree || isAtomic(subtree)) {
					return result;
				}
				let added = false;
				Radix.map(subtree, (value, suffix) => {
					if (!result) {
						result = { unit: 0, rad: Radix() };
					}
					let merged = value;
					if (opt.compare) {
						merged = opt.compare(result.rad(suffix), merged, key + suffix);
						if (merged === undefined) {
							return;
						}
					}
					result.rad(suffix, merged);
					added = true;
				});
				if (!added && result && !result.unit && !result.rad('')) {
					result = null;
				}
				return result;
			}
			// Read-your-writes: collectPending() collects whatever the in-flight batch
			// (`flushingBatch`) and the pending batch (radisk.batch) hold for `key`
			// (mergeFrom() merges both, honouring opt.compare); overlayPending() overlays that
			// onto the data read from `file`, limited to keys that belong to
			// this file's range (lowerBound..upperBound) so multi-file reads don't duplicate.
			function collectPending(key, options) {
				let pending = null;
				let batchTree;
				if (flushingBatch && (batchTree = flushingBatch.rad)) {
					pending = mergeFrom(pending, batchTree, key, options);
				}
				if (radisk.batch && (batchTree = radisk.batch.rad)) {
					pending = mergeFrom(pending, batchTree, key, options);
				}
				return pending;
			}
			function overlayPending(data, key, options, file, previousFile, pending) {
				let value;
				if (!pending) {
					return data;
				}
				const lowerBound = options.reverse
					? options.more && options.next
						? file
						: undefined
					: file === opt.code.from
						? undefined
						: file;
				const upperBound = options.reverse
					? previousFile
					: options.more && options.next
						? options.next
						: undefined;
				const isUnit = options.unit;
				if (pending.unit) {
					if (
						(lowerBound === undefined || key >= lowerBound) &&
						(upperBound === undefined || key < upperBound)
					) {
						if (opt.compare && isUnit && data !== undefined) {
							const winner = opt.compare(data, pending.val, key, file);
							if (winner !== undefined) {
								data = winner;
							}
						} else {
							data = pending.val;
						}
						options.unit = 1;
					}
					return data;
				}
				if (isUnit && data !== undefined) {
					return data; // only longer keys are waiting, and the key itself has a value
				}
				const overlay = [];
				Radix.map(pending.rad, (value, suffix) => {
					const fullKey = key + suffix;
					if (
						(lowerBound === undefined || fullKey >= lowerBound) &&
						(upperBound === undefined || fullKey < upperBound)
					) {
						overlay.push([suffix, value, fullKey]);
					}
				});
				if (!overlay.length) {
					return data;
				}
				const tree = Radix();
				if (data && !isUnit && !isAtomic(data)) {
					Radix.map(data, (value, suffix) => {
						tree(suffix, value);
					});
				}
				for (let i = 0; i < overlay.length; i++) {
					const entry = overlay[i];
					value = entry[1];
					if (opt.compare) {
						value = opt.compare(tree(entry[0]), value, entry[2], file);
						if (value === undefined) {
							continue;
						}
					}
					tree(entry[0], value);
				}
				options.unit = 0;
				return tree('');
			}
			// callback(err, data, options) may fire several times for one read. Fields set on
			// `options` for the caller: unit (1 = data is a single value, else a
			// Radix subtree), chunks, parsed (bytes so far), more (1 = more
			// files follow and the callback will fire again), next (next file).
			// Inputs: start / end / reverse / limit (stop once parsed
			// >= limit). Continuation stops when the next file can no longer
			// contain keys with this prefix or within end / start.
			// request.get retries a stale parse up to 3 times and gives up with
			// "No file!" after 8 directory repairs (options.bad).
			radisk.read = function (key, callback, options, DBG) {
				options = options || {};
				const request = { key };
				const pending = flushingBatch || radisk.batch ? collectPending(key, options) : null;
				request.find = function (file, err) {
					if (err) {
						callback(err);
						return;
					}
					request.file = file || (file = opt.code.from);
					request.retries = 0;
					if (DBG) {
						DBG = DBG[file] = DBG[file] || {};
					}
					if (DBG) {
						DBG.rf = DBG.rf || Date.now();
					}
					const cached = radisk.disk[(request.file = file)];
					if (cached) {
						request.get(undefined, cached);
						return;
					}
					radisk.parse(file, request.get, undefined, DBG);
				};
				request.get = function (err, chunk, info) {
					let healed;
					if (DBG) {
						DBG.rgl = Date.now();
					}
					if (DBG) {
						DBG.rg = DBG.rg || Date.now();
					}
					healed = false;
					// Answer with this chunk's data, then continue with the next file if the range goes on.
					function proceed() {
						if ((request.err = err || request.err)) {
							callback(err);
							return;
						}
						const file = (request.file = (chunk || '').file || request.file);
						if (info && info.stale) {
							if (radisk.disk[file]) {
								chunk = radisk.disk[file];
							} else if ((request.retries = (request.retries || 0) + 1) <= 3) {
								radisk.parse(file, request.get, undefined, DBG);
								return;
							}
						} else if (chunk && !healed) {
							chunk = hold(file, chunk, info && info.parsed);
						}
						if (!chunk && file !== opt.code.from) {
							if ((options.bad = (options.bad || 0) + 1) > 8) {
								callback('No file!');
								return;
							}
							radisk.find.bad(file, () => {
								radisk.read(key, callback, options);
							});
							return;
						}
						if (!chunk) {
							if (file === opt.code.from && pending) {
								chunk = Radix();
								chunk.file = file;
							} else {
								callback(file === opt.code.from ? undefined : 'No file!');
								return;
							}
						}
						if (!chunk.file) {
							chunk.file = file;
						}
						let data = radisk.range(chunk(key), options);
						if (DBG) {
							DBG.rr = Date.now();
						}
						options.unit = chunk.unit;
						options.chunks = (options.chunks || 0) + 1;
						// A file that was still in memory has no size here: count it as a full one. (This used to
						// add the size of all files so far again for each such file, so that a read of files in
						// memory stopped long before its byte limit.)
						options.parsed = (options.parsed || 0) + ((info || '').parsed || opt.chunk);
						options.more = 1;
						options.next = undefined;
						Radix.map(
							radisk.list,
							(isListed, candidate) => {
								if (!isListed || file === candidate) {
									return;
								}
								options.next = candidate;
								return 1;
							},
							options.reverse ? { reverse: 1, end: file } : { start: file }
						);
						if (DBG) {
							DBG.rl = Date.now();
						}
						if (!options.next) {
							options.more = 0;
						}
						if (options.next) {
							// options.start and options.end are counted from `key`. A file holds the keys from
							// its own name up to the name of the file after it.
							if (
								!options.reverse &&
								((key < options.next && options.next.indexOf(key) != 0) ||
									(options.end && key + options.end < options.next))
							) {
								options.more = 0;
							}
							if (options.reverse && file <= key + (options.start || '')) {
								options.more = 0;
							}
						}
						if (pending) {
							data = overlayPending(data, key, options, file, request.prev, pending);
						}
						if (!options.more) {
							callback(request.err, data, options);
							return;
						}
						if (data !== undefined) {
							callback(request.err, data, options);
						}
						// Without data there was no callback yet, so the limit cannot end the read here.
						if (data !== undefined && options.parsed >= options.limit) {
							return;
						}
						const startedAt = Date.now();
						if (DBG) {
							DBG.rm = startedAt;
						}
						const nextFile = options.next;
						const previousFile = file;
						defer(() => {
							if (console.STAT) {
								console.STAT(startedAt, Date.now() - startedAt, 'rad more');
							}
							request.prev = previousFile;
							request.file = nextFile;
							request.retries = 0;
							const cached = radisk.disk[nextFile];
							if (cached) {
								request.get(undefined, cached);
								return;
							}
							radisk.parse(nextFile, request.get, undefined, DBG);
						}, 0);
					}
					if (err && info && info.corrupt) {
						const badFile = (chunk || '').file || request.file;
						if (!info.done) {
							info.done = true;
							if (migration && migration.corrupt) {
								migration.corrupt(badFile, err, info);
							}
						}
						err = undefined;
						chunk = Radix();
						chunk.file = badFile;
						info = { file: badFile, parsed: info.parsed || 0 };
						healed = true;
						if (badFile && badFile !== opt.code.from) {
							radisk.find.bad(badFile, proceed);
							return;
						}
					}
					proceed();
				};
				// Begin in the file of the first key that can match: the lowest one, or for a reverse read the
				// highest one, which is the end of the range or else the last key that begins with `key`.
				radisk.find(
					options.reverse ? key + (options.end || '\uffff') : key + (options.start || ''),
					request.find
				);
			};
		})();

		(function () {
			let parseCount = 0;
			// A parse has finished: remove its info from liveParses.
			function forgetParse(file, info) {
				const infos = liveParses[file];
				if (!infos) {
					return;
				}
				const index = infos.indexOf(info);
				if (index >= 0) {
					infos.splice(index, 1);
				}
				if (!infos.length) {
					delete liveParses[file];
				}
			}
			// Copy of a chunk without the keys that belong to the next file, see staleUpperHalf.
			function lowerHalf(file, tree) {
				const end = radisk.find.range(file).next;
				const lower = Radix();
				lower.file = file;
				lower.$ = Object.create(null);
				lower.size = tree.size;
				Radix.map(tree, (value, key) => {
					if (end !== undefined && key >= end) {
						return true;
					}
					lower(key, value);
				});
				return lower;
			}
			// Keep the raw content of a corrupt chunk for the quarantine, unless it is too big.
			function keepRaw(info, data) {
				const maxRaw = typeof opt.quarantineMax === 'number' ? opt.quarantineMax : 1048576;
				if (typeof data === 'string' && data.length <= maxRaw) {
					info.raw = data;
				}
			}
			// Load and parse one chunk file -> callback(err, tree, info). Concurrent
			// parses of the same file share one store.get (parses[file] queue)
			// unless `fresh` (used by flush, which needs its own copy to mutate).
			// Content starting with '{' is JSON (sync JSON.parse up to 1MB, else
			// parseJson(): JSON.parseAsync from lib/yson.js when installed, falling
			// back to JSON.parse); anything else is handed to the
			// legacy decoder Radisk.radec / migration.decode. Failures set
			// info.corrupt (with info.raw kept up to opt.quarantineMax, default
			// 1MB) so callers can quarantine. Waiting callbacks are answered 9
			// per turn (job.map) to avoid blocking.
			// `givenText` parses that text instead of reading the store.
			radisk.parse = function (file, callback, givenText, DBG, fresh) {
				let startedAt;
				let waiting;
				if (!file) {
					return callback();
				}
				if (!fresh) {
					waiting = parses[file];
					if (waiting) {
						waiting.push(callback);
						return;
					}
					waiting = parses[file] = [callback];
				}
				const job = function Parse() {};
				const info = { file, stale: false };
				(liveParses[file] || (liveParses[file] = [])).push(info);
				(job.disk = Radix()).file = file;
				job.check = function (text) {
					if (migration && migration.save && migration.save(file, text, info, job)) {
						return;
					}
					job.done();
				};
				job.read = function (err, data) {
					if (DBG) {
						DBG.rpg = Date.now();
					}
					if (console.STAT) {
						console.STAT(
							startedAt,
							Date.now() - startedAt,
							'read disk',
							JSON.stringify(file),
							++parseCount,
							'total all parses.'
						);
					}
					if ((job.err = err) || (job.not = data === undefined || data === null || data === false)) {
						if (migration && migration.miss && migration.miss(file, job, info)) {
							return;
						}
						if (!fresh && parses[file] === waiting) {
							delete parses[file];
						}
						job.done();
						return;
					}
					if (typeof data !== 'string') {
						try {
							if (opt.max <= data.length) {
								job.err = 'Chunk too big!';
								info.corrupt = true;
								info.bytes = data.length;
							} else {
								data = data.toString();
							}
						} catch (e) {
							job.err = e;
							info.corrupt = true;
						}
					} else if (opt.max <= data.length) {
						job.err = 'Chunk too big!';
						info.corrupt = true;
						info.bytes = data.length;
					}
					if (job.err) {
						if (!fresh && parses[file] === waiting) {
							delete parses[file];
						}
						job.done();
						return;
					}
					info.parsed = data.length;
					if (DBG) {
						DBG.rpl = info.parsed;
					}
					if (DBG) {
						DBG.rpa = fresh ? 1 : waiting.length;
					}
					startedAt = Date.now();
					if (data[0] !== '{') {
						if (!fresh && parses[file] === waiting) {
							delete parses[file];
						}
						keepRaw(info, data); // in case it cannot be decoded
						const legacyDecode = (migration && migration.decode) || Radisk.radec;
						if (legacyDecode) {
							legacyDecode(file, data, job, info, migration);
							return;
						}
						job.err = 'Invalid JSON radix root!';
						info.corrupt = true;
						info.bytes = data.length;
						info.sample = data.slice(0, 120);
						job.done();
						return;
					}
					// Handle the JSON result. Over 1MB, retry with the native parser in case parseAsync was at fault.
					function onParsed(err, tree) {
						if (err && data.length > 1048576) {
							try {
								tree = JSON.parse(data);
								err = undefined;
							} catch (e) {} // reported below, as the first error
						}
						if (!fresh && parses[file] === waiting) {
							delete parses[file];
						}
						if (!err) {
							if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
								job.err = 'Invalid JSON radix root!';
								info.corrupt = true;
								info.bytes = data.length;
								info.sample = data.slice(0, 120);
								keepRaw(info, data);
								job.done();
								return;
							}
							if (migration && migration.check && migration.parse) {
								migration.parse(file, tree);
							}
							job.disk.$ = tree;
							job.disk.size = data.length;
							if (staleUpperHalf[file]) {
								job.disk = lowerHalf(file, job.disk);
							}
							if (console.STAT && (elapsed = Date.now() - startedAt) > 9) {
								console.STAT(startedAt, elapsed, 'rad parsed JSON');
							}
							if (DBG) {
								DBG.rpd = Date.now();
							}
							job.check(data);
							return;
						}
						job.err = err || 'JSON error!';
						info.corrupt = true;
						info.bytes = data.length;
						info.sample = data.slice(0, 120);
						keepRaw(info, data);
						job.done();
					}
					let end = data.length;
					while (end > 0 && ' \t\r\n'.indexOf(data[end - 1]) !== -1) {
						end--;
					}
					if (data[end - 1] !== '}') {
						onParsed('JSON error!');
						return;
					}
					if (data.length <= 1048576) {
						let tree;
						let parseError;
						try {
							tree = JSON.parse(data);
						} catch (e) {
							parseError = e || 'JSON error!';
						}
						onParsed(parseError, tree);
						return;
					}
					parseJson(data, onParsed);
				};
				// Answer the caller(s): a fresh parse has exactly one, otherwise everyone in `waiting`.
				job.done = function () {
					if (fresh) {
						forgetParse(file, info);
						job.ack(callback);
						return;
					}
					job.map();
				};
				job.map = function () {
					if (!waiting || !waiting.length) {
						forgetParse(file, info);
						return;
					}
					const startedAt = Date.now();
					const err = job.err;
					const data = job.err || job.not ? undefined : job.disk;
					let answered = 0;
					let ack;
					while (answered < 9 && (ack = waiting[answered++])) {
						ack(err, data, info);
					}
					if (console.STAT) {
						console.STAT(startedAt, Date.now() - startedAt, 'rad packs', encodeName(file));
					}
					if (console.STAT) {
						console.STAT(startedAt, answered, 'rad packs #', encodeName(file));
					}
					waiting = waiting.slice(answered);
					if (!waiting.length) {
						forgetParse(file, info);
						return;
					}
					yieldTurn(job.map, 0);
				};
				job.ack = function (callback) {
					if (!callback) {
						return;
					}
					if (job.err || job.not) {
						callback(job.err, undefined, info);
						return;
					}
					callback(undefined, job.disk, info);
				};
				startedAt = Date.now();
				if (DBG) {
					DBG.rp = startedAt;
				}
				if (givenText) {
					return yieldTurn(() => {
						job.read(undefined, givenText);
					}, 0);
				}
				opt.store.get(encodeName(file), job.read);
			};
		})();

		(function () {
			let tries;
			let waitingFinds;
			let dirFile;
			let directory;
			// DIRECTORY. `directory` is the parsed directory chunk (dirFile = '\x1c',
			// "%1C" on disk): a Radix of boundaryKey -> 1, also exposed as
			// radisk.list. Until it is loaded, .find calls queue in waitingFinds and the first
			// one triggers .parse(dirFile, onDirectoryRead): directory parsed -> use it;
			// missing -> rebuild from opt.store.list() if available; corrupt or 4
			// failed reads -> rebuild and report via migration.corrupt.
			//   .find(key, cb)        cb(file whose range holds key) — greatest
			//                         listed boundary <= key, else '!'
			//   .find.range(start)    {file, next}: covering file + next boundary
			//   .find.listed(file)    is this exact name in the directory?
			//   .find.add(file|list)  list new boundaries and rewrite directory
			//   .find.bad(file)       unlist a missing/corrupt file
			//   .find.ready(cb)       run cb once the directory is loaded
			dirFile = String.fromCharCode(28);
			radisk.find = function (key, callback) {
				if (!directory || waitingFinds) {
					if (waitingFinds) {
						waitingFinds.push([key, callback]);
						return;
					}
					waitingFinds = [[key, callback]];
					radisk.parse(dirFile, onDirectoryRead);
					return;
				}
				radisk.list = directory;
				if (key === '') {
					// Everything: begin in the first file. (To Radix.map an empty `end` means no bound.)
					callback(opt.code.from);
					return;
				}
				if (
					!Radix.map(
						directory,
						(isListed, key) => {
							if (!isListed) {
								return;
							}
							return callback(key) || true;
						},
						{ reverse: 1, end: key }
					)
				) {
					callback(opt.code.from);
				}
			};
			radisk.find.ready = function (callback) {
				if (directory && !waitingFinds) {
					callback(directory);
					return;
				}
				radisk.find(opt.code.from, (file, err) => {
					callback(directory, err);
				});
			};
			radisk.find.range = function (start) {
				let next;
				let file;

				radisk.list = directory;
				Radix.map(
					directory,
					(isListed, key) => {
						if (!isListed) {
							return;
						}
						file = key;
						return true;
					},
					{ reverse: 1, end: start }
				);
				file = file && file >= opt.code.from ? file : opt.code.from;
				Radix.map(
					directory,
					(isListed, key) => {
						if (!isListed || key === file) {
							return;
						}
						if (key <= start || key <= file) {
							return;
						}
						next = key;
						return true;
					},
					{ start: start > file ? start : file }
				);
				return { file, next };
			};
			// Is this exact name in the directory? A name that others begin with reads as a subtree, which
			// does not count.
			radisk.find.listed = function (name) {
				return isListedIn(directory, name);
			};
			function isListedIn(tree, name) {
				const entry = tree && tree(name);
				return !!(entry && tree.unit);
			}
			radisk.find.add = function (file, callback) {
				callback = callback || noop;
				if (!directory) {
					radisk.find.ready((loaded, err) => {
						if (err) {
							callback(err);
							return;
						}
						radisk.find.add(file, callback);
					});
					return;
				}
				radisk.list = directory;
				if (typeof file === 'string' && (!file || file === dirFile || isListedIn(directory, file))) {
					callback(undefined, 1);
					return;
				}
				const list = Array.isArray(file) ? file : [file];
				const added = [];
				let i = 0;
				for (; i < list.length; i++) {
					const name = list[i];
					if (!name || name === dirFile || isListedIn(directory, name)) {
						continue;
					}
					directory(name, 1);
					added.push(name);
				}
				if (!added.length) {
					callback(undefined, 1);
					return;
				}
				radisk.write(
					dirFile,
					directory,
					(err) => {
						if (err) {
							for (let j = 0; j < added.length; j++) {
								directory(added[j], 0);
							}
							callback(err);
							return;
						}
						callback(undefined, 1);
					},
					true
				);
			};
			radisk.find.bad = function (file, callback) {
				if (!directory) {
					return (callback || noop)();
				}
				radisk.list = directory;
				if (!isListedIn(directory, file)) {
					return (callback || noop)();
				}
				directory(file, 0);
				radisk.write(dirFile, directory, callback || noop, true);
			};
			tries = 0;
			// Build the directory from the names in opt.store.list(). Plain names decode
			// to their boundary key, hashed ones need the file to be read (boundary()).
			// done(hadFiles, err); isRepair = the old directory was unusable, so write
			// the result even if empty.
			function rebuild(done, isRepair) {
				let listTimeout;
				let listTimer;
				let fileNames;
				let settled;
				let added;
				let newDirectory;
				newDirectory = Radix();
				newDirectory.$ = {};
				newDirectory.file = dirFile;
				if (!opt.store.list) {
					directory = newDirectory;
					radisk.list = directory;
					radisk.write(
						dirFile,
						directory,
						() => {
							done();
						},
						true
					);
					return;
				}
				added = 0;
				settled = false;
				fileNames = [];
				listTimer = null;
				listTimeout = opt.store.list && opt.store.list.wait;
				// (Re)start the timeout for stores whose list() may never finish (list.wait ms).
				function armTimer() {
					if (!listTimeout) {
						return;
					}
					if (listTimer) {
						clearTimeout(listTimer);
					}
					listTimer = setTimeout(() => {
						if (settled) {
							return;
						}
						settled = true;
						done(false, 'list.timeout');
					}, listTimeout);
				}
				armTimer();
				function saveDirectory() {
					directory = newDirectory;
					radisk.list = directory;
					if (!added) {
						if (isRepair) {
							radisk.write(
								dirFile,
								directory,
								() => {
									done();
								},
								true
							);
						} else {
							done();
						}
						return;
					}
					radisk.write(
						dirFile,
						directory,
						() => {
							if (isRepair && migration && migration.fix) {
								migration.fix(dirFile, 'Rebuilt directory from store.list', added);
							}
							done(added > 0);
						},
						true
					);
				}
				function collectKeys() {
					try {
						const hashed = [];
						let hashedIndex = 0;
						let key;
						for (let j = 0; j < fileNames.length; j++) {
							const file = fileNames[j];
							if (file.indexOf(',~') >= 0) {
								hashed.push(file);
								continue;
							}
							key = decodeName(file);
							if (
								key === undefined ||
								(encodeName(key) !== file && !(migration && migration.match && migration.match(key, file)))
							) {
								if (migration) {
									try {
										key = decodeURIComponent(file);
									} catch (e) {
										key = undefined;
									}
								} else {
									key = undefined;
								}
							}
							if (key === undefined) {
								if (migration && migration.corrupt) {
									migration.corrupt(file, 'Invalid URI encoding in directory filename', { keep: true });
								}
							} else if (!isListedIn(newDirectory, key)) {
								newDirectory(key, 1);
								added++;
							}
						}
						if (!hashed.length) {
							saveDirectory();
							return;
						}
						function step() {
							if (hashedIndex >= hashed.length) {
								saveDirectory();
								return;
							}
							const hashedFile = hashed[hashedIndex++];
							boundary(hashedFile, (boundaryKey) => {
								if (boundaryKey === undefined) {
									if (migration && migration.corrupt) {
										migration.corrupt(hashedFile, 'Could not derive boundary from file', { keep: true });
									}
								} else if (!isListedIn(newDirectory, boundaryKey)) {
									newDirectory(boundaryKey, 1);
									added++;
								}
								defer(step, 0);
							});
						}
						step();
					} catch (e) {
						done(false, e || 'list.error');
					}
				}
				// store.list callback: a name per file, then no arguments at the end; a non-number 2nd argument is an error.
				function onFile(file, err) {
					if (settled) {
						return;
					}
					if (err && (!file || typeof err !== 'number')) {
						settled = true;
						if (listTimer) {
							clearTimeout(listTimer);
						}
						done(false, err);
						return;
					}
					if (!file) {
						settled = true;
						if (listTimer) {
							clearTimeout(listTimer);
						}
						collectKeys();
						return;
					}
					armTimer();
					if (file === dirFile || file === encodeName(dirFile)) {
						return;
					}
					if (file[0] === '.' || file.slice(-4) === '.tmp') {
						return;
					}
					fileNames.push(file);
				}
				try {
					opt.store.list(onFile);
				} catch (e) {
					if (!settled) {
						settled = true;
						if (listTimer) {
							clearTimeout(listTimer);
						}
						done(false, e || 'list.error');
					}
				}
			}
			// Give up loading the directory: pass the error to all queued finds.
			function failWaiting(err) {
				directory = null;
				radisk.list = null;
				const waiting = waitingFinds;
				waitingFinds = null;
				if (!waiting) {
					return;
				}
				for (let i = 0; i < waiting.length; i++) {
					waiting[i][1](undefined, err);
				}
			}
			function onDirectoryRead(err, chunk, info) {
				if (err) {
					opt.log('list', err);
					if ((info && info.corrupt) || ++tries > 3) {
						if (migration && migration.corrupt) {
							migration.corrupt(dirFile, err, info);
						}
						tries = 0;
						rebuild((hadFiles, rebuildError) => {
							if (rebuildError) {
								failWaiting(rebuildError);
								return;
							}
							useDirectory(directory, undefined, hadFiles);
						}, true);
						return;
					}
					setTimeout(() => {
						radisk.parse(dirFile, onDirectoryRead);
					}, 250);
					return;
				}
				tries = 0;
				if (chunk) {
					useDirectory(chunk, undefined, true);
					return;
				}
				if (!opt.store.list) {
					directory = directory || Radix();
					useDirectory(directory, undefined, false);
					return;
				}
				rebuild((hadFiles, rebuildError) => {
					if (rebuildError) {
						failWaiting(rebuildError);
						return;
					}
					useDirectory(directory, undefined, hadFiles);
				}, false);
			}
			// Install the loaded directory, let the migration hook look at it, then run the queued finds.
			function useDirectory(tree, waiting, existed) {
				directory = directory || tree;
				directory.file = dirFile;
				radisk.list = directory;
				function runWaiting() {
					if (!waitingFinds) {
						return;
					}
					waiting = waitingFinds;
					waitingFinds = null;
					eachProp(waiting, (queued) => {
						radisk.find(queued[0], queued[1]);
					});
				}
				if (migration && migration.init) {
					migration.init(directory, !!existed, runWaiting);
					return;
				}
				runWaiting();
			}
		})();

		// Optional legacy-format/migration plugin (lib/radmigtmp.js in Node,
		// window.RadiskMigrate in browsers); see the header. `api` is what it
		// gets to work with. RAD also works without it.
		radisk.enc = encodeName;
		radisk.boundary = boundary;
		const api = { enc: encodeName, dec: decodeName, scrub, ban: reservedNames, Radix, Gun };
		if (opt.migrate !== false) {
			let migrateFn = Radisk.migrate || (Gun.window && Gun.window.RadiskMigrate);
			if (!migrateFn && !Gun.window && 'undefined' !== typeof require) {
				try {
					migrateFn = require('./radmigtmp');
				} catch (e) {} // optional
			}
			if (typeof migrateFn === 'function') {
				if (!Radisk.encode && migrateFn.encode) {
					Radisk.encode = migrateFn.encode;
				}
				if (!Radisk.decode && migrateFn.decode) {
					Radisk.decode = migrateFn.decode;
				}
				if (!Radisk.radec && migrateFn.radec) {
					Radisk.radec = migrateFn.radec;
				}
				if (!Radisk.radfirst && migrateFn.radfirst) {
					Radisk.radfirst = migrateFn.radfirst;
				}
				try {
					migration = migrateFn(radisk, opt, api);
				} catch (e) {
					opt.log('RAD migration and repair are off:', e);
				}
			}
		}
		if (migration) {
			radisk.mig = migration;
		}

		noop = function () {};
		Radisk.has[opt.file] = radisk;
		return radisk;
	}

	// SHA-256 for hashed file names (Radisk.enc) and Radisk.hash. Uses Node
	// crypto when available; the pure-JS fallback (browsers, and strings with
	// unpaired surrogates, which it encodes as WTF-8 so they never collide
	// with U+FFFD) must produce identical names on every platform.
	try {
		nodeCrypto = (typeof window === 'undefined' || !window.document) && require('crypto');
	} catch (e) {} // there is a JS version below
	const SHA256_K = [
		0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
		0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
		0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
		0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
		0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
		0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
		0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
		0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
	];
	// Rotate a 32-bit word right.
	function rotr(word, bits) {
		return (word >>> bits) | (word << (32 - bits));
	}
	// True if the text has a surrogate that is not part of a pair (encodeURIComponent and UTF-8 cannot represent it).
	function hasLoneSurrogate(text) {
		for (let i = 0, length = text.length; i < length; i++) {
			const code = text.charCodeAt(i);
			if ((code & 0xf800) === 0xd800) {
				if ((code & 0xfc00) === 0xd800 && i + 1 < length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
					i++;
					continue;
				}
				return true;
			}
		}
		return false;
	}
	// Hex SHA-256 of a string; pure = true forces the JS version. Names inside follow the FIPS 180-4 standard.
	function sha256(text, pure) {
		let h;
		let g;
		let f;
		let e;
		let d;
		let c;
		let b;
		let a;
		let round;
		text = '' + text;
		// The regex is a cheap first check. Fall back to WTF-8 pure JS when unpaired surrogates exist so they never collide with U+FFFD
		if (
			!pure &&
			nodeCrypto &&
			nodeCrypto.createHash &&
			(!/[\uD800-\uDFFF]/.test(text) || !hasLoneSurrogate(text))
		) {
			return nodeCrypto.createHash('sha256').update(text, 'utf8').digest('hex');
		}
		const bytes = [];
		let i = 0;
		let code;
		const length = text.length;
		for (; i < length; i++) {
			code = text.charCodeAt(i);
			if (code < 128) {
				bytes.push(code);
			} else if (code < 2048) {
				bytes.push((code >> 6) | 192, (code & 63) | 128);
			} else if (
				(code & 0xfc00) === 0xd800 &&
				i + 1 < length &&
				(text.charCodeAt(i + 1) & 0xfc00) === 0xdc00
			) {
				code = 0x10000 + ((code & 0x3ff) << 10) + (text.charCodeAt(++i) & 0x3ff);
				bytes.push(
					(code >> 18) | 240,
					((code >> 12) & 63) | 128,
					((code >> 6) & 63) | 128,
					(code & 63) | 128
				);
			} else {
				bytes.push((code >> 12) | 224, ((code >> 6) & 63) | 128, (code & 63) | 128);
			}
		}
		const bits = bytes.length * 8;
		const highBits = Math.floor(bits / 0x100000000);
		const lowBits = bits >>> 0;
		bytes.push(0x80);
		while ((bytes.length & 63) !== 56) {
			bytes.push(0);
		}
		bytes.push(
			(highBits >>> 24) & 255,
			(highBits >>> 16) & 255,
			(highBits >>> 8) & 255,
			highBits & 255,
			(lowBits >>> 24) & 255,
			(lowBits >>> 16) & 255,
			(lowBits >>> 8) & 255,
			lowBits & 255
		);
		const hash = [
			0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
		];
		const words = new Array(64);
		for (i = 0; i < bytes.length; i += 64) {
			for (round = 0; round < 16; round++) {
				const offset = i + (round << 2);
				words[round] =
					(bytes[offset] << 24) |
					(bytes[offset + 1] << 16) |
					(bytes[offset + 2] << 8) |
					bytes[offset + 3] |
					0;
			}
			for (; round < 64; round++) {
				const w15 = words[round - 15];
				const w2 = words[round - 2];
				const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
				const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
				words[round] = (words[round - 16] + s0 + words[round - 7] + s1) | 0;
			}
			a = hash[0];
			b = hash[1];
			c = hash[2];
			d = hash[3];
			e = hash[4];
			f = hash[5];
			g = hash[6];
			h = hash[7];
			for (round = 0; round < 64; round++) {
				const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
				const ch = (e & f) ^ (~e & g);
				const t1 = (h + S1 + ch + SHA256_K[round] + words[round]) | 0;
				const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
				const maj = (a & b) ^ (a & c) ^ (b & c);
				const t2 = (S0 + maj) | 0;
				h = g;
				g = f;
				f = e;
				e = (d + t1) | 0;
				d = c;
				c = b;
				b = a;
				a = (t1 + t2) | 0;
			}
			hash[0] = (hash[0] + a) | 0;
			hash[1] = (hash[1] + b) | 0;
			hash[2] = (hash[2] + c) | 0;
			hash[3] = (hash[3] + d) | 0;
			hash[4] = (hash[4] + e) | 0;
			hash[5] = (hash[5] + f) | 0;
			hash[6] = (hash[6] + g) | 0;
			hash[7] = (hash[7] + h) | 0;
		}
		let hex = '';
		for (i = 0; i < 8; i++) {
			hex += ('00000000' + (hash[i] >>> 0).toString(16)).slice(-8);
		}
		return hex;
	}

	Gun = typeof window !== 'undefined' && window.Gun ? window.Gun : require('../gun');
	Radix = typeof window !== 'undefined' && window.Radix ? window.Radix : require('./radix');

	// MAXNAME <= 128 leaves >120 bytes of headroom for rfs temp suffixes on 255-byte FS (ext4/APFS/HFS+/NTFS); enc is ASCII so .length == bytes.
	WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i; // safe: anchored fixed literals, O(1)
	// safe: single bounded class, O(n)
	const SIMPLE_NAME = /^[a-z0-9_~!-]{1,128}$/;
	// Key -> file name; the rules are in the header.
	Radisk.enc = function enc(key) {
		if (typeof key === 'string' && SIMPLE_NAME.test(key) && !WINDOWS_RESERVED.test(key)) {
			return key;
		}
		const raw = '' + key;
		let encoded = raw
			.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]?|[\uDC00-\uDFFF]|[^\uD800-\uDFFF]+/g, (run) => {
				// safe: disjoint 1-2 unit surrogate vs non-surrogate runs, O(n)
				if (run.length === 1) {
					const code = run.charCodeAt(0);
					if (code >= 0xd800 && code <= 0xdfff) {
						return ',_' + code.toString(16);
					}
				}
				return encodeURIComponent(run);
			})
			.replace(/(%[0-9A-F]{2})|([A-Z])|\*/g, (match, escape, upper) => {
				// safe: disjoint alternatives on escaped ASCII, O(n)
				return escape || (upper ? ',' + upper.toLowerCase() : '%2A');
			})
			.replace(/^\./, '%2E')
			.replace(/\.$/, '%2E')
			.replace(/\.tmp$/i, '%2Etmp'); // safe: anchored single/suffix literals, O(n)
		if (WINDOWS_RESERVED.test(encoded)) {
			encoded = '%' + encoded.charCodeAt(0).toString(16).toUpperCase() + encoded.slice(1);
		}
		if (encoded.length > 128) {
			// safe: anchored <=2 char suffix on <=16B pre, O(1)
			const prefix = encoded
				.slice(0, 16)
				.replace(/%[0-9A-Fa-f]{0,1}$/, '')
				.replace(/,$/, '');
			encoded = prefix + ',~' + sha256(raw).slice(0, 32);
		}
		return encoded;
	};
	// Inverse of enc for non-hashed names: unfold ',x' -> 'X' and ',_d8xx'
	// surrogates, then decodeURIComponent; falls back to a plain
	// decodeURIComponent for legacy names written before the ',' folding.
	Radisk.dec = function dec(name) {
		// Undefined if the name is hashed or invalid.
		if (typeof name !== 'string' || name.indexOf(',~') >= 0) {
			return;
		}
		// safe: fixed 2-char and 6-char hex matches, O(n)
		const folded = name
			.replace(/,([a-z])/g, (_, letter) => {
				return letter.toUpperCase();
			})
			.replace(/,_([dD][89a-fA-F][0-9a-fA-F]{2})/g, (_, hex) => {
				return String.fromCharCode(parseInt(hex, 16));
			});
		let key;
		try {
			key = decodeURIComponent(folded);
		} catch (e) {
			return;
		}
		if (Radisk.enc(key) === name) {
			return key;
		}
		if (folded !== name) {
			try {
				return decodeURIComponent(name);
			} catch (e) {
				return;
			}
		}
		return key;
	};

	// safe: fixed 1-2 unit match, O(n)
	// Replace lone surrogates by U+FFFD.
	function scrub(text) {
		return ('' + text).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]?|[\uDC00-\uDFFF]/g, (match) => {
			return match.length === 2 ? match : '\uFFFD';
		});
	}
	// Prepares the error of a store for an ack. Callers in this process get the error itself, while JSON,
	// so what other peers get, has only a short text: an Error would become {}, and its message can
	// contain local paths. An error is given to log() once, though a whole batch may share it.
	Radisk.ackError = function (err, log) {
		if (!err || typeof err !== 'object' || (hasOwn.call(err, 'toJSON') && err.toJSON.isAckText)) {
			return err || undefined;
		}
		(log || console.log)('Storage error:', err);
		const text = describeError(err);
		const toJSON = () => text;
		toJSON.isAckText = true;
		try {
			Object.defineProperty(err, 'toJSON', { value: toJSON, configurable: true });
		} catch (e) {
			return text; // a frozen object
		}
		return err;
	};
	// The message up to the first thing that may be a path or a name: a quote, or a word with a slash.
	function describeError(err) {
		// IndexedDB gives an event, which has the error in its target.
		const cause = (err.target && err.target.error) || err;
		const message = typeof cause.message === 'string' ? cause.message : '';
		const words = message.slice(0, 200).split(/\s+/);
		const unsafe = words.findIndex((word) => /[\\/]|^[^a-z0-9]*["'`]/i.test(word));
		const text = (unsafe < 0 ? words : words.slice(0, unsafe)).join(' ').trim();
		const code = typeof cause.code === 'string' && /^\w{1,40}$/.test(cause.code) ? cause.code : '';
		return text || (code ? 'Storage error: ' + code : 'Storage error');
	}
	Radisk.Radix = Radix;
	Radisk.sha256 = sha256;
	// First 32 hex characters of the SHA-256.
	Radisk.hash = function (text) {
		return sha256('' + text).slice(0, 32);
	};
	// lib/radmigtmp.js may have been loaded before this file: pick up its functions.
	const migrator = Radisk.migrate || (typeof window !== 'undefined' && window.RadiskMigrate) || null;
	if (migrator) {
		Radisk.migrate = migrator;
		if (!Radisk.encode && migrator.encode) {
			Radisk.encode = migrator.encode;
		}
		if (!Radisk.decode && migrator.decode) {
			Radisk.decode = migrator.decode;
		}
		if (!Radisk.radec && migrator.radec) {
			Radisk.radec = migrator.radec;
		}
		if (!Radisk.radfirst && migrator.radfirst) {
			Radisk.radfirst = migrator.radfirst;
		}
	}
	try {
		module.exports = Radisk;
	} catch (e) {} // a <script> has no `module`
	if (typeof window !== 'undefined') {
		window.Radisk = window.Radisk || Radisk;
	}
})();
