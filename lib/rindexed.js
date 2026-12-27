// gun/lib/rindexed.js — RAD blob store on IndexedDB, for browsers.
//
// Store(opt) returns {put, get, del} for lib/radisk.js: one database and one
// object store, both named opt.file (default 'radata'), with chunk name -> text.
// There is no list(), so radisk cannot rebuild a lost directory from it.
// Without IndexedDB, or on file: pages, data is only kept in memory.
//
// Loading: as a <script> after gun.js, with lib/radix.js, lib/radisk.js and
// lib/store.js; sets window.RindexedDB. On Gun 'create' it becomes opt.store
// unless one is set or opt.indexedDB === false. In Node it only exports Store
// (for tests, with opt.indexedDB injected).
// Stores are cached per opt.file in Store.stores.
// The second half of this file is an embedded copy of lib/radmigtmp.js.
(function () {
	function Store(opt) {
		let queueTimer;
		let opening;
		let waiting;
		let openError;
		let database;
		let store;
		opt = opt || {};
		opt.file = String(opt.file || 'radata');
		const stores = Store.stores || (Store.stores = Object.create(null));
		store = stores[opt.file];
		database = null;

		if (store) {
			console.log('Warning: reusing same IndexedDB store and options as 1st.');
			return stores[opt.file];
		}
		store = stores[opt.file] = function () {};

		try {
			opt.indexedDB = opt.indexedDB || Store.indexedDB || indexedDB;
		} catch (e) {} // not available: memory only, see below
		try {
			if (!opt.indexedDB || (typeof location !== 'undefined' && location.protocol == 'file:')) {
				const memory = store.d || (store.d = Object.create(null));
				store.put = function (key, data, callback) {
					memory[key] = data;
					setTimeout(() => {
						if (callback) {
							callback(null, 1);
						}
					}, 0);
				};
				store.get = function (key, callback) {
					setTimeout(() => {
						if (callback) {
							callback(null, memory[key]);
						}
					}, 5);
				};
				store.del = function (key, callback) {
					delete memory['' + key];
					setTimeout(() => {
						if (callback) {
							callback(null, 1);
						}
					}, 0);
				};
				console.log('Warning: No indexedDB exists to persist data to!');
				return store;
			}
		} catch (e) {}

		openError = null;
		waiting = null;
		opening = 0;
		queueTimer = null;
		let failedAt = 0; // when openError was set
		// Number of the current open attempt; results of older attempts are ignored.
		let generation = 0;
		// Run all operations that waited for the database, or fail them with err.
		function flushWaiting(err) {
			if (queueTimer) {
				clearTimeout(queueTimer);
				queueTimer = null;
			}
			const callbacks = waiting;
			waiting = null;
			if (!callbacks) {
				return;
			}
			for (let i = 0; i < callbacks.length; i++) {
				callbacks[i](err);
			}
		}
		// Hold an operation until the database is open: run() then, or end(err) if
		// opening fails or takes more than 4 seconds.
		function queueUntilOpen(run, end) {
			// After a failure, answer with the error for a second, then try to open again.
			if (openError && Date.now() - failedAt < 1000) {
				return end(openError);
			}
			(waiting || (waiting = [])).push((err) => {
				if (err) {
					return end(err);
				}
				run();
			});
			if (!opening) {
				store.start();
			}
			if (waiting && !queueTimer) {
				queueTimer = setTimeout(() => {
					queueTimer = null;
					opening = 0;
					flushWaiting(openError || 'indexedDB.unavailable');
				}, 4000);
				if (queueTimer && queueTimer.unref) {
					queueTimer.unref();
				}
			}
		}
		// (Re)open the database, unless that is already in progress.
		store.start = function () {
			if (opening) {
				return;
			}
			opening = 1;
			openError = null;
			const myGeneration = ++generation;
			try {
				const request = opt.indexedDB.open(opt.file, 1);
				request.onupgradeneeded = function (event) {
					event.target.result.createObjectStore(opt.file);
				};
				request.onsuccess = function () {
					if (myGeneration !== generation) {
						try {
							if (request.result) {
								request.result.close();
							}
						} catch (e) {} // it was not going to be used
						return;
					}
					opening = 0;
					database = request.result;
					openError = null;
					if (database) {
						database.onclose = database.onabort = function () {
							database = null;
						};
					}
					flushWaiting(null);
				};
				request.onerror = function (event) {
					if (myGeneration !== generation) {
						return;
					}
					opening = 0;
					database = null;
					openError = event || 'open.error';
					failedAt = Date.now();
					console.log(openError);
					flushWaiting(openError);
				};
			} catch (e) {
				opening = 0;
				database = null;
				openError = e;
				failedAt = Date.now();
				flushWaiting(openError);
			}
		};
		store.start();

		// Wrap a callback so that only its first call counts.
		function once(callback) {
			let called;

			return function (err, data) {
				if (called) {
					return;
				}
				called = 1;
				if (callback) {
					callback(err, data);
				}
			};
		}
		// A transaction could not be started, so the connection is unusable: reopen, and report the error.
		function fail(err, end) {
			database = null;
			store.start();
			end(err);
		}

		store.put = function (key, data, callback) {
			const end = once(callback);
			if (!database || waiting) {
				return queueUntilOpen(() => {
					store.put(key, data, end);
				}, end);
			}
			try {
				const transaction = database.transaction([opt.file], 'readwrite');
				const objectStore = transaction.objectStore(opt.file);
				const request = objectStore.put(data, '' + key);
				// The data is only safe once the whole transaction is complete.
				transaction.oncomplete = function () {
					end(null, 1);
				};
				transaction.onabort = function (event) {
					end(event || 'put.tx.abort');
				};
				request.onerror = transaction.onerror = function (event) {
					end(event || 'put.tx.error');
				};
			} catch (e) {
				fail(e, end);
			}
		};

		// callback(null, text), with undefined text if there is no such chunk.
		store.get = function (key, callback) {
			const end = once(callback);
			if (!database || waiting) {
				return queueUntilOpen(() => {
					store.get(key, end);
				}, end);
			}
			try {
				const transaction = database.transaction([opt.file], 'readonly');
				const objectStore = transaction.objectStore(opt.file);
				const request = objectStore.get('' + key);
				request.onsuccess = function () {
					end(null, request.result);
				};
				request.onabort = function (event) {
					end(event || 4);
				};
				request.onerror = function (event) {
					end(event || 5);
				};
			} catch (e) {
				fail(e, end);
			}
		};
		store.del = function (key, callback) {
			const end = once(callback);
			if (!database || waiting) {
				return queueUntilOpen(() => {
					store.del(key, end);
				}, end);
			}
			try {
				const transaction = database.transaction([opt.file], 'readwrite');
				const objectStore = transaction.objectStore(opt.file);
				const request = objectStore.delete('' + key);
				// The data is only safe once the whole transaction is complete.
				transaction.oncomplete = function () {
					end(null, 1);
				};
				transaction.onabort = function (event) {
					end(event || 'del.tx.abort');
				};
				request.onerror = transaction.onerror = function (event) {
					end(event || 'del.tx.error');
				};
			} catch (e) {
				fail(e, end);
			}
		};
		// Reopen the database every 15 seconds, a workaround for a WebKit bug.
		const reopenTimer = setInterval(() => {
			if (database) {
				try {
					database.close();
				} catch (e) {} // it was closed already
				database = null;
				store.start();
			}
		}, 1000 * 15);
		if (reopenTimer && reopenTimer.unref) {
			reopenTimer.unref();
		}
		return store;
	}

	if (typeof window !== 'undefined') {
		(Store.window = window).RindexedDB = Store;
		Store.indexedDB = window.indexedDB; // needed by a Safari bug
	} else {
		try {
			module.exports = Store;
		} catch (e) {}
	}

	try {
		const Gun = Store.window.Gun || require('../gun');
		Gun.on('create', function (root) {
			this.to.next(root);
			if (root.opt.indexedDB === false) {
				return;
			}
			root.opt.store = root.opt.store || Store(root.opt);
		});
	} catch (e) {} // no window (Node): only the export is used
})();

// ----------------------------------------------------------------------------
// COPY of lib/radmigtmp.js, everything below this line. Do not edit it here:
// change lib/radmigtmp.js and replace this copy before publishing.
// ----------------------------------------------------------------------------
// gun/lib/radmigtmp.js — legacy-format migration and repair for lib/radisk.js.
//
// Radmig(radisk, opt, api) returns a `migration` object whose methods radisk
// calls at fixed points (init, parse, save, miss, flush, wrote, heal, corrupt,
// ...). Together they:
//   - decode the old text format "RAD" (chunks not starting with '{'),
//   - find chunks stored under older file names and move them to current names,
//   - move keys that sit in the wrong chunk to the right one,
//   - recover data from temp files left behind by a crash,
//   - add chunk files missing from the directory,
//   - copy corrupt chunks aside and keep a report of corruption and repairs
//     (Node: old_<file>_corrupted beside the data; browser: localStorage).
// migration.check is true while such work can still be needed.
// The report, the copies and the clean-up of temp files are extras: an error there is ignored
// (the empty catch blocks below), because it must not keep the store itself from working.
//
// Loading: required by lib/radisk.js in Node (disable with opt.migrate ===
// false); in browsers it is embedded at the bottom of lib/rindexed.js and sets
// window.RadiskMigrate. It may load before or after radisk, see attach().
// Exports: Radmig, with statics encode, decode, radec, radfirst.
//
// REMINDER (pre-publish): copy this whole file into the bottom of
// lib/rindexed.js. Edit only this file, never the copy.
(function () {
	let isSafeName;
	let win;
	let SEP;
	// Separator character of the legacy text format.
	SEP = String.fromCharCode(31);
	win =
		typeof window !== 'undefined' && window.document ? window : typeof window !== 'undefined' ? window : null;
	const rfsmix =
		(win && win.RadMix) ||
		(function () {
			try {
				return require('./rfsmix');
			} catch (e) {}
		})();
	// Plain file name check; a fallback when lib/rfsmix.js is not available.
	isSafeName =
		(rfsmix && rfsmix.safe) ||
		function (name) {
			return (
				typeof name === 'string' &&
				name &&
				name !== '.' &&
				name !== '..' &&
				name.indexOf('/') < 0 &&
				name.indexOf('\\') < 0 &&
				name.indexOf('\0') < 0
			);
		};

	// Give an already loaded Radisk the migration function and the legacy
	// encoders, without replacing any it has. Radisk does the same itself when
	// it is loaded second.
	function attach(migrateFn) {
		const targets = [];
		let i;
		if (win && win.Radisk) {
			targets.push(win.Radisk);
		}
		try {
			if (typeof require !== 'undefined' && require.resolve && require.cache) {
				const radiskPath = require.resolve('./radisk');
				if (radiskPath && require.cache[radiskPath] && require.cache[radiskPath].exports) {
					targets.push(require.cache[radiskPath].exports);
				}
			}
		} catch (e) {}
		for (i = 0; i < targets.length; i++) {
			const radisk = targets[i];
			if (!radisk) {
				continue;
			}
			if (!radisk.migrate) {
				radisk.migrate = migrateFn;
			}
			if (!radisk.encode && migrateFn.encode) {
				radisk.encode = migrateFn.encode;
			}
			if (!radisk.decode && migrateFn.decode) {
				radisk.decode = migrateFn.decode;
			}
			if (!radisk.radec && migrateFn.radec) {
				radisk.radec = migrateFn.radec;
			}
			if (!radisk.radfirst && migrateFn.radfirst) {
				radisk.radfirst = migrateFn.radfirst;
			}
		}
	}

	// Loaded twice (e.g. standalone and embedded in rindexed.js): keep the first copy.
	if (win && win.RadiskMigrate && win.RadiskMigrate._loaded) {
		attach(win.RadiskMigrate);
		return;
	}

	// Encode one value in the legacy format: separators, a type character, the
	// body, separators. A string containing n separators gets n+1 of them in
	// front, which is how the decoder knows how many to skip.
	// Types: " string, # link, + number (or true if empty), - false, space null.
	function encodeValue(value, info, separator) {
		separator = separator || SEP;
		const fence = separator;
		if (typeof value === 'string') {
			return encodeText('"', value, separator);
		} else if (value && typeof value['#'] === 'string' && Object.keys(value).length == 1) {
			return encodeText('#', value['#'], separator);
		} else if (typeof value === 'number') {
			return fence + '+' + (value || 0) + fence;
		} else if (value === null) {
			return fence + ' ' + fence;
		} else if (value === true) {
			return fence + '+' + fence;
		} else if (value === false) {
			return fence + '-' + fence;
		}
	}

	function encodeText(type, text, separator) {
		return separator.repeat(text.split(separator).length) + type + text + separator;
	}

	// Inverse of encodeValue, reading at index `start`. Returns undefined if
	// there is no value. If `info` is given, info.i = length consumed and
	// info.unclosed = true when the text ends too early.
	function decodeValue(text, info, separator, start) {
		separator = separator || SEP;
		start = start || 0;
		if (!text || typeof text !== 'string' || separator !== text[start]) {
			return;
		}
		let body = '';
		let index = start - 1;
		let fenceLength = 0;
		let typeIndex;
		while (separator === text[++index]) {
			++fenceLength;
		}
		const type = text[(typeIndex = start + fenceLength)] || true;
		while (--fenceLength >= 0) {
			index = text.indexOf(separator, index + 1);
			if (index == -1) {
				break;
			}
		}
		if (index == -1) {
			if (info) {
				info.unclosed = true;
			}
			index = text.length;
		}
		body = text.slice(typeIndex + 1, index);
		if (info) {
			info.i = index + 1 - start;
		}
		if (type === '"') {
			return body;
		}
		if (type === '#') {
			return { '#': body };
		}
		if (type === '+') {
			return body.length === 0 ? true : parseFloat(body);
		}
		if (type === ' ') {
			return null;
		}
		if (type === '-') {
			return false;
		}
	}

	// Read the next "text, encoded value" pair at `start`. Returns
	// [text before the value, value, index after it] (plus .unclosed), or
	// undefined at the end. A legacy record is: depth, '#' key piece, then
	// '=' or ':' value, or a newline when that key has no value itself.
	function readToken(text, start) {
		if (!text) {
			return;
		}
		start = start || 0;
		const info = {};
		const tokenStart = text.indexOf(SEP, start);
		if (tokenStart < 0 || !text[tokenStart]) {
			return;
		}
		const token = [text.slice(start, tokenStart), decodeValue(text, info, SEP, tokenStart)];
		if (info.unclosed) {
			token.unclosed = true;
		}
		if (!info.i || tokenStart + info.i <= start) {
			return;
		}
		token[2] = tokenStart + info.i;
		return token;
	}

	// True if anything but whitespace follows; false if start is undefined.
	function hasMoreText(text, start) {
		if (!text || start === undefined) {
			return false;
		}
		for (let i = start || 0; i < text.length; i++) {
			const code = text.charCodeAt(i);
			if (
				code !== 32 &&
				code !== 9 &&
				code !== 10 &&
				code !== 13 &&
				code !== 11 &&
				code !== 12 &&
				code !== 160
			) {
				return true;
			}
		}
		return false;
	}

	// Smallest key in a legacy chunk, or undefined. Stops quietly at the first
	// corrupt record and answers from what it read so far.
	function radfirst(text) {
		let token = readToken(text, 0);
		let path = [];
		let smallest = undefined;
		let value;
		if (!token || token[1] !== 0 || token.unclosed) {
			return undefined;
		}
		while (token) {
			const position = token[2];
			const depth = token[1];
			if (typeof depth !== 'number' || !isFinite(depth) || depth < 0 || depth !== (depth | 0)) {
				break;
			}
			token = readToken(text, position) || '';
			if (!token || token.unclosed || token[0] !== '#' || typeof token[1] !== 'string') {
				break;
			}
			const segment = token[1];
			path = path.slice(0, depth);
			if (depth <= path.length) {
				path.push(segment);
			}
			token = readToken(text, token[2]) || '';
			if (token && token.unclosed) {
				break;
			}
			if (token[0] === '\n') {
				if (token[2] <= position) {
					break;
				}
				continue;
			}
			if (token[0] === '=' || token[0] === ':') {
				value = token[1];
			} else {
				break;
			}
			if (value !== undefined) {
				const fullKey = path.join('');
				if (smallest === undefined || fullKey < smallest) {
					smallest = fullKey;
				}
			}
			token = readToken(text, token[2]);
			if (token && (token.unclosed || token[2] <= position)) {
				break;
			}
		}
		return smallest;
	}

	// Decode a legacy chunk into job.disk (a Radix) for radisk.parse. Reports
	// through job.done() on error (job.err, info.corrupt) or job.check(data).
	function radec(file, data, job, info, migration) {
		function fail(message) {
			job.err = message;
			info.corrupt = true;
			info.bytes = data ? data.length : 0;
			info.sample = typeof data === 'string' ? data.slice(0, 120) : '';
		}
		try {
			let token = readToken(data, 0);
			let path = [];
			let value;
			if (!token || token[1] !== 0 || token.unclosed) {
				fail("File '" + file + "' does not have root radix! ");
				job.done();
				return;
			}
			while (token) {
				const position = token[2];
				value = undefined;
				let segment = value;
				const depth = token[1];
				if (typeof depth !== 'number' || !isFinite(depth) || depth < 0 || depth !== (depth | 0)) {
					fail("Corrupt RAD depth in '" + file + "'");
					break;
				}
				const keyStart = token[2];
				token = readToken(data, keyStart) || '';
				if (!token || token.unclosed || token[0] != '#' || typeof token[1] !== 'string') {
					fail("Corrupt RAD key in '" + file + "'");
					break;
				}
				segment = token[1];
				path = path.slice(0, depth);
				if (depth <= path.length) {
					path.push(segment);
				}
				const valueStart = token[2];
				token = readToken(data, valueStart) || '';
				if (token && token.unclosed) {
					fail("Corrupt RAD token in '" + file + "'");
					break;
				}
				if (token[0] == '\n') {
					if (token[2] <= position) {
						fail("Corrupt RAD loop in '" + file + "'");
						break;
					}
					continue;
				}
				if (token[0] == '=' || token[0] == ':') {
					value = token[1];
				} else if (hasMoreText(data, valueStart)) {
					fail("Truncated RAD record in '" + file + "'");
					break;
				}
				if (segment !== undefined && value !== undefined) {
					job.disk(path.join(''), value);
				}
				const nextStart = token[2];
				token = nextStart !== undefined ? readToken(data, nextStart) : undefined;
				if (token && token.unclosed) {
					fail("Corrupt RAD record in '" + file + "'");
					break;
				}
				if (!token && hasMoreText(data, nextStart)) {
					fail("Trailing corrupt RAD bytes in '" + file + "'");
					break;
				}
				if (token && token[2] <= position) {
					fail("Corrupt RAD loop in '" + file + "'");
					break;
				}
			}
		} catch (e) {
			fail(e || 'RAD parse error!');
		}
		if (!job.err && migration && migration.check && migration.parse) {
			migration.parse(file, job.disk.$);
		}
		job.disk.size = data ? data.length : 0;
		if (!job.err) {
			job.check(data);
			return;
		}
		job.done();
	}

	// radisk: the instance being created. api: {enc, dec, scrub, ban, Radix, Gun}
	// from lib/radisk.js. Returns the migration object.
	function Radmig(radisk, opt, api) {
		let startupTmpFiles;
		let startedAt;
		let migration;
		let flushesLeft;
		let parsesLeft;
		let knownFiles;
		let saveTimer;
		let lastSavedAt;
		let report;
		let dirFile;
		let localStore;
		let path;
		let fs;
		let Radix;
		if (!radisk) {
			return;
		}
		opt = opt || {};
		api = api || {};

		const hasOwn = Object.prototype.hasOwnProperty;
		// Copy into an object without prototype; anything but a plain object gives an empty one.
		function copyMap(source) {
			const copy = Object.create(null);
			if (source && typeof source === 'object' && !Array.isArray(source)) {
				const keys = Object.keys(source);
				for (let i = 0; i < keys.length; i++) {
					copy[keys[i]] = source[keys[i]];
				}
			}
			return copy;
		}
		const scrub = api.scrub || String;
		const encodeName = api.enc || String;
		const decodeName = api.dec || String;
		const reservedNames = api.ban;
		// safe: single literal match, O(n)
		function legacyNameBasic(key) {
			return encodeURIComponent(scrub(key)).replace(/\*/g, '%2A');
		}
		// safe: anchored single literals, O(n)
		function legacyNameDots(key) {
			return legacyNameBasic(key)
				.replace(/^\./, '%2E')
				.replace(/\.tmp$/i, '%2Etmp');
		}
		const legacyName = legacyNameBasic;
		// The older file names a key may be stored under, if they differ from the current one.
		function legacyNames(key) {
			const currentName = encodeName(key);
			const dotsName = legacyNameDots(key);
			const basicName = legacyNameBasic(key);
			const names = [];
			if (dotsName !== currentName) {
				names.push(dotsName);
			}
			if (basicName !== currentName && basicName !== dotsName) {
				names.push(basicName);
			}
			return names;
		}
		// File names present in the store (name -> 1), or null until it has been listed.
		let diskNames = null;
		Radix = api.Radix;
		let Gun = api.Gun;
		try {
			if (!Radix) {
				Radix = (typeof window !== 'undefined' && window.Radix) || require('./radix');
			}
		} catch (e) {}
		try {
			if (!Gun) {
				Gun = (typeof window !== 'undefined' && window.Gun) || require('../gun');
			}
		} catch (e) {}

		try {
			if (!(Gun && Gun.window) && 'undefined' !== typeof require) {
				fs = require('fs');
				path = require('path');
			}
		} catch (e) {}

		localStore = null;
		try {
			localStore =
				(Gun && Gun.window && Gun.window.localStorage) ||
				(typeof localStorage !== 'undefined' ? localStorage : null);
		} catch (e) {}

		dirFile = String.fromCharCode(28);
		const MAX_ENTRIES = 200;
		report = null;
		let counted = false;

		// Path of the corruption report: opt.corruptedFile, or
		// old_<dir>_corrupted beside the data. null = no report file.
		function reportPath() {
			if (opt.corruptedFile === false) {
				return null;
			}
			if (typeof opt.corruptedFile === 'string') {
				return opt.corruptedFile;
			}
			if (fs && path) {
				try {
					if (fs.existsSync(opt.file)) {
						const resolved = path.resolve(opt.file);
						return path.join(path.dirname(resolved), 'old_' + path.basename(resolved) + '_corrupted');
					}
				} catch (e) {}
			}
			return null;
		}

		// The report, read once from file or localStorage; an unreadable one starts empty.
		function loadReport() {
			if (report) {
				return report;
			}
			const now = Date.now();
			let data = null;
			const reportFile = reportPath();
			if (reportFile && fs) {
				try {
					if (fs.existsSync(reportFile)) {
						data = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
					}
				} catch (e) {
					data = null;
				}
			} else if (localStore) {
				try {
					const raw = localStore.getItem('old_' + opt.file + '_corrupted');
					if (raw) {
						data = JSON.parse(raw);
					}
				} catch (e) {
					data = null;
				}
			}
			if (!data || typeof data !== 'object' || Array.isArray(data)) {
				data = {};
			}
			report = {
				file: opt.file,
				firstSeen: data.firstSeen || now,
				lastSeen: data.lastSeen || now,
				restarts: data.restarts || 0,
				totalCorrupted: data.totalCorrupted || 0,
				totalRepaired: data.totalRepaired || 0,
				corrupted: copyMap(data.corrupted),
				repaired: copyMap(data.repaired)
			};
			return report;
		}

		lastSavedAt = 0;
		saveTimer = null;
		// Publish the report on radisk and the store, and write it out. Without
		// `persist` it is only written if there was corruption or a report exists.
		// `throttle` limits writes to about one per second.
		function saveReport(summary, persist, throttle) {
			radisk.corrupted = summary;
			if (opt.store) {
				opt.store.corrupted = summary;
			}
			if (throttle && Date.now() - lastSavedAt < 1000) {
				if (!saveTimer) {
					saveTimer = setTimeout(() => {
						saveTimer = null;
						saveReport(report, true, false);
					}, 1000);
					if (saveTimer.unref) {
						saveTimer.unref();
					}
				}
				return;
			}
			if (saveTimer) {
				clearTimeout(saveTimer);
				saveTimer = null;
			}
			const reportFile = reportPath();
			let shouldWrite = !!(persist || (summary && summary.totalCorrupted > 0));
			if (!shouldWrite) {
				if (reportFile && fs) {
					try {
						shouldWrite = fs.existsSync(reportFile);
					} catch (e) {}
				} else if (localStore && opt.corruptedFile !== false) {
					try {
						shouldWrite = !!localStore.getItem('old_' + opt.file + '_corrupted');
					} catch (e) {}
				}
			}
			if (!shouldWrite) {
				return;
			}
			lastSavedAt = Date.now();
			let text;
			try {
				text = JSON.stringify(summary, null, 2);
			} catch (e) {
				return;
			}
			if (reportFile && fs) {
				const tmpFile = reportFile + '.tmp';
				try {
					fs.writeFileSync(tmpFile, text);
					fs.renameSync(tmpFile, reportFile);
				} catch (e) {
					try {
						fs.writeFileSync(reportFile, text);
					} catch (e2) {} // it stays available as store.corrupted
					try {
						if (fs.existsSync(tmpFile)) {
							fs.unlinkSync(tmpFile);
						}
					} catch (e3) {}
				}
			} else if (localStore && opt.corruptedFile !== false) {
				try {
					localStore.setItem('old_' + opt.file + '_corrupted', text);
				} catch (e) {}
			}
		}

		// Copy a corrupt chunk file to <report>.files/. Returns the copy's path, or
		// nothing if there is no such file or the limits (20 files,
		// opt.quarantineMax bytes, default 10MB) are reached. Node only.
		function quarantine(file, now, info) {
			let oldStat;
			let prefix;
			let base;
			if (opt.corruptQuarantine === false || !fs || !path) {
				return;
			}
			const reportFile = reportPath();
			if (!reportFile) {
				return;
			}
			try {
				base = path.resolve(opt.file);
				prefix = base === path.sep ? path.sep : base + path.sep;
				// Full path of a regular file inside the data directory, else an empty string.
				function resolveSafe(name) {
					if (!isSafeName(name)) {
						return '';
					}
					const fullPath = path.resolve(base, name);
					if (fullPath.slice(0, prefix.length) !== prefix) {
						return '';
					}
					try {
						const stat = (fs.lstatSync ? fs.lstatSync : fs.statSync)(fullPath);
						if (!stat || (stat.isSymbolicLink && stat.isSymbolicLink()) || !stat.isFile()) {
							return '';
						}
						if (opt.max && stat.size > opt.max) {
							return '';
						}
						return fullPath;
					} catch (e) {
						return '';
					}
				}
				const encoded = encodeName(file);
				let source = resolveSafe(encoded);
				if (!source) {
					let candidates = [];
					let index;
					if (info && typeof info.old === 'string') {
						candidates.push(info.old);
					}
					candidates = candidates.concat(legacyNames(file));
					for (index = 0; index < candidates.length; index++) {
						source = resolveSafe(candidates[index]);
						if (source) {
							break;
						}
					}
					if (!source) {
						return;
					}
				}
				const quarantineDir = reportFile + '.files';
				try {
					fs.mkdirSync(quarantineDir, { recursive: true });
				} catch (e) {
					try {
						fs.mkdirSync(quarantineDir);
					} catch (e2) {}
				}
				const maxBytes = typeof opt.quarantineMax === 'number' ? opt.quarantineMax : 10 * 1024 * 1024;
				const maxFiles = 20;
				let usedBytes = 0;
				let fileCount = 0;
				try {
					const oldFiles = fs.readdirSync(quarantineDir);
					for (let i = 0; i < oldFiles.length; i++) {
						oldStat = null;
						try {
							oldStat = fs.statSync(path.join(quarantineDir, oldFiles[i]));
						} catch (e) {}
						if (oldStat && oldStat.isFile && oldStat.isFile()) {
							fileCount++;
							usedBytes += oldStat.size || 0;
						}
					}
					const sourceStat = fs.statSync(source);
					if (
						fileCount >= maxFiles ||
						usedBytes + (sourceStat && sourceStat.size ? sourceStat.size : 0) > maxBytes
					) {
						return '';
					}
				} catch (e) {}
				const target = path.join(quarantineDir, encoded + '.' + now);
				if (fs.copyFileSync) {
					fs.copyFileSync(source, target);
				} else {
					fs.writeFileSync(target, fs.readFileSync(source));
				}
				return target;
			} catch (e) {}
		}

		// Remove invalid branches from a parsed tree in place and return how many.
		// Records with a field named "undefined" get it moved to the missing
		// value (':') or state ('>') when that is unambiguous.
		function sanitize(root) {
			let stripped = 0;
			if (!root || typeof root !== 'object' || Array.isArray(root)) {
				return 0;
			}
			const stack = [root];
			while (stack.length) {
				const node = stack.pop();
				const keys = Object.keys(node);
				for (let i = 0; i < keys.length; i++) {
					const key = keys[i];
					if (key === '') {
						const leaf = node[key];
						if (leaf && typeof leaf === 'object' && !Array.isArray(leaf) && hasOwn.call(leaf, 'undefined')) {
							if (
								hasOwn.call(leaf, ':') &&
								leaf[':'] !== undefined &&
								(!hasOwn.call(leaf, '>') || leaf['>'] === undefined) &&
								typeof leaf.undefined === 'number' &&
								isFinite(leaf.undefined)
							) {
								leaf['>'] = leaf.undefined;
							} else if (
								(!hasOwn.call(leaf, ':') || leaf[':'] === undefined) &&
								hasOwn.call(leaf, '>') &&
								typeof leaf['>'] === 'number' &&
								isFinite(leaf['>'])
							) {
								leaf[':'] = leaf.undefined;
							}
							delete leaf.undefined;
							stripped++;
						}
						continue;
					}
					const child = node[key];
					if (!child || typeof child !== 'object' || Array.isArray(child)) {
						delete node[key];
						stripped++;
						continue;
					}
					stack.push(child);
				}
			}
			return stripped;
		}

		knownFiles = null;
		// Files already checked on read / on flush, and how many listed files are left for each.
		const parsedFiles = Object.create(null);
		const flushedFiles = Object.create(null);
		parsesLeft = 0;
		flushesLeft = 0;

		migration = {};
		migration.check = true;

		// Every listed file was checked once: stop looking for legacy data.
		function checkFinished() {
			if (knownFiles && parsesLeft <= 0 && flushesLeft <= 0) {
				migration.check = false;
			}
		}

		// Record a corrupt file in the report and quarantine it (unless info.keep).
		// Returns the path of the quarantined copy, or an empty string.
		migration.corrupt = function (file, reason, info) {
			const now = Date.now();
			const summary = loadReport();
			if (!counted) {
				counted = true;
				summary.restarts = (summary.restarts || 0) + 1;
			}
			summary.lastSeen = now;
			summary.totalCorrupted = (summary.totalCorrupted || 0) + 1;
			const key = String(file || '?');
			let entry = summary.corrupted[key];
			const isNew = !entry;
			let justQuarantined = false;
			let quarantinePath = '';
			if (entry || Object.keys(summary.corrupted).length < MAX_ENTRIES) {
				if (!entry) {
					entry = summary.corrupted[key] = {
						file: key,
						encoded: encodeName(key),
						reason: String(reason || 'corrupt'),
						count: 0,
						firstSeen: now,
						lastSeen: now
					};
				}
				entry.count = (entry.count || 0) + 1;
				entry.lastSeen = now;
				entry.reason = String(reason || entry.reason || 'corrupt');
				if (info && typeof info.bytes === 'number') {
					entry.bytes = info.bytes;
				}
				if (info && typeof info.sample === 'string') {
					entry.sample = info.sample.slice(0, 120);
				}
				quarantinePath = entry.quarantined || '';
				if (quarantinePath && (!fs || !fs.existsSync(quarantinePath))) {
					quarantinePath = '';
				}
				if (!quarantinePath && !(info && info.keep)) {
					quarantinePath = quarantine(key, now, info) || '';
					if (quarantinePath) {
						entry.quarantined = quarantinePath;
						justQuarantined = true;
					}
				}
			}
			saveReport(summary, true, !(isNew || justQuarantined));
			if (console.STAT) {
				console.STAT(now, summary.totalCorrupted, 'rad corrupt');
			}
			return quarantinePath;
		};

		// Record `count` repairs of a file in the report.
		migration.fix = migration.repaired = function (file, reason, count) {
			const now = Date.now();
			const summary = loadReport();
			if (!counted) {
				counted = true;
				summary.restarts = (summary.restarts || 0) + 1;
			}
			summary.lastSeen = now;
			summary.totalRepaired = (summary.totalRepaired || 0) + (count || 1);
			const key = String(file || '?');
			let entry = summary.repaired[key];
			if (entry || Object.keys(summary.repaired).length < MAX_ENTRIES) {
				if (!entry) {
					entry = summary.repaired[key] = { reason: String(reason || 'repaired'), count: 0, lastSeen: now };
				}
				entry.reason = String(reason || entry.reason || 'repaired');
				entry.count = (entry.count || 0) + (count || 1);
				entry.lastSeen = now;
			}
			saveReport(summary, false);
		};

		// A chunk was not found: retry the read under its legacy names, one per
		// call. Returns true if another read was started.
		migration.miss = function (file, job, info) {
			if (job.err && info.old && (info.old === '.' || info.old === '..')) {
				job.err = undefined;
				job.not = true;
			}
			if (job.err) {
				return;
			}
			if (!info.olds) {
				const allNames = legacyNames(file);
				const candidates = [];
				const encoded = encodeName(file);
				let i;
				for (i = 0; i < allNames.length; i++) {
					const name = allNames[i];
					if (!name || name === encoded) {
						continue;
					}
					if (diskNames && name[0] !== '.' && name.slice(-4).toLowerCase() !== '.tmp' && !diskNames[name]) {
						continue;
					}
					candidates.push(name);
				}
				info.olds = candidates;
				info.oldi = 0;
			}
			if (info.oldi < info.olds.length) {
				info.old = info.olds[info.oldi++];
				job.not = false;
				opt.store.get(info.old, job.read);
				return true;
			}
		};

		// A chunk was read under a legacy name: write it under the current one, then
		// delete the old file. Returns true if it will call job.done() itself.
		migration.save = function (file, text, info, job) {
			if (!info.old || info.stale || (radisk.disk && radisk.disk[file])) {
				return;
			}
			const encoded = encodeName(file);
			const oldName = info.old;
			if (typeof text === 'string' && text[0] !== '{' && job && job.disk && job.disk.$) {
				try {
					text = JSON.stringify(job.disk.$);
					job.disk.size = text.length;
				} catch (e) {} // then keep the old text
			}
			opt.store.put(encoded, text, (err) => {
				if (!err) {
					if (diskNames) {
						diskNames[encoded] = 1;
					}
					migration.fix(file, 'Migrated legacy chunk to ' + encoded, 1);
					if (
						opt.store.del &&
						oldName &&
						oldName.toLowerCase() !== encoded.toLowerCase() &&
						oldName !== '.' &&
						oldName !== '..'
					) {
						opt.store.del(oldName, () => {
							if (diskNames) {
								delete diskNames[oldName];
							}
							job.done();
						});
						return;
					}
				}
				job.done();
			});
			return true;
		};

		// List leftover *.tmp files, newest first, from the data directory and its
		// parent (lib/rfs.js uses both). `before` skips files newer than that time,
		// which running writes may still be using.
		function scan(before) {
			const found = [];
			if (!fs || !path) {
				return found;
			}
			try {
				if (!fs.existsSync(opt.file)) {
					return found;
				}
				const base = path.resolve(opt.file);
				const parent = path.dirname(base);
				const baseName = path.basename(base);
				const prefix = baseName + '-';
				const reportTmp = 'old_' + baseName + '_corrupted.tmp';
				let i;
				let stat;
				let mtime;
				let baseFiles;
				let parentFiles;
				try {
					baseFiles = fs.readdirSync(base);
				} catch (e) {
					baseFiles = [];
				}
				for (i = 0; i < baseFiles.length; i++) {
					const name = baseFiles[i];
					if (!name || name.slice(-4) !== '.tmp') {
						continue;
					}
					const fullPath = path.join(base, name);
					stat = null;
					mtime = 0;
					try {
						stat = (fs.lstatSync ? fs.lstatSync : fs.statSync)(fullPath);
					} catch (e) {}
					if (
						!stat ||
						(stat.isSymbolicLink && stat.isSymbolicLink()) ||
						(typeof stat.isDirectory === 'function' && stat.isDirectory())
					) {
						continue;
					}
					if (stat && typeof stat.mtimeMs === 'number' && isFinite(stat.mtimeMs)) {
						mtime = stat.mtimeMs;
					} else if (stat && stat.mtime) {
						mtime = +stat.mtime || 0;
					}
					if (before && mtime > before) {
						continue;
					}
					found.push({ full: fullPath, name: name, base, pre: prefix, ctmp: reportTmp, mtime, loc: true });
				}
				try {
					parentFiles = fs.readdirSync(parent);
				} catch (e) {
					parentFiles = [];
				}
				// With a store `radata-2` beside `radata`, the names of its temp files begin with `radata-` too.
				const siblings = parentFiles.filter((name) => {
					if (!name || name.indexOf(prefix) !== 0 || name.slice(-4) === '.tmp') {
						return false;
					}
					try {
						return fs.statSync(path.join(parent, name)).isDirectory();
					} catch (e) {
						return false; // it is gone
					}
				});
				for (i = 0; i < parentFiles.length; i++) {
					const name = parentFiles[i];
					if (!name || name.slice(-4) !== '.tmp') {
						continue;
					}
					if (name.indexOf(prefix) !== 0 && name !== reportTmp) {
						continue;
					}
					if (siblings.some((sibling) => name.indexOf(sibling + '-') === 0)) {
						continue;
					}
					const fullPath = path.join(parent, name);
					stat = null;
					mtime = 0;
					try {
						stat = (fs.lstatSync ? fs.lstatSync : fs.statSync)(fullPath);
					} catch (e) {}
					if (
						!stat ||
						(stat.isSymbolicLink && stat.isSymbolicLink()) ||
						(typeof stat.isDirectory === 'function' && stat.isDirectory())
					) {
						continue;
					}
					if (stat && typeof stat.mtimeMs === 'number' && isFinite(stat.mtimeMs)) {
						mtime = stat.mtimeMs;
					} else if (stat && stat.mtime) {
						mtime = +stat.mtime || 0;
					}
					if (before && mtime > before) {
						continue;
					}
					found.push({ full: fullPath, name: name, base, pre: prefix, ctmp: reportTmp, mtime, loc: false });
				}
				if (found.length > 1) {
					found.sort((a, b) => {
						return (b.mtime || 0) - (a.mtime || 0);
					});
				}
			} catch (e) {}
			return found;
		}

		// List the temp files now, before this process creates its own.
		startedAt = Date.now();
		startupTmpFiles = scan();

		// Merge the data in leftover temp files back into the store and delete them.
		// A temp file of the directory chunk only contributes entries whose file
		// exists. after(healed) gets the number of entries recovered.
		function recoverTmpFiles(directory, after, atStartup) {
			let encodedDirFile;
			let healed;
			let i;
			let tmpFiles;
			after = after || function () {};
			tmpFiles = atStartup ? startupTmpFiles || scan(startedAt) : scan(startedAt);
			if (atStartup) {
				startupTmpFiles = null;
			}
			if (!tmpFiles.length) {
				after(0);
				return;
			}
			i = 0;
			healed = 0;
			encodedDirFile = encodeName(dirFile);
			function next() {
				let targetName;
				let tmpFile;
				if (i >= tmpFiles.length) {
					after(healed);
					return;
				}
				// Let pending writes go first.
				if ((!atStartup && radisk.batch && radisk.batch.count) || ((setTimeout.turn || '').s || '').length) {
					setTimeout(next, 10);
					return;
				}
				tmpFile = tmpFiles[i++];
				if (tmpFile.loc && directory && directory(tmpFile.name)) {
					next();
					return;
				}
				function remove() {
					try {
						if (fs.existsSync(tmpFile.full)) {
							fs.unlinkSync(tmpFile.full);
						}
					} catch (e) {}
				}
				if (tmpFile.name === tmpFile.ctmp) {
					remove();
					next();
					return;
				}
				let text;
				try {
					text = fs.readFileSync(tmpFile.full, 'utf8');
				} catch (e) {
					next();
					return;
				}
				if (!text || !text.length || !radisk.parse || !Radix) {
					remove();
					next();
					return;
				}
				// Recover the target name: strip the store prefix, ".tmp" and a trailing tag of [0-9a-z].
				const suffix =
					tmpFile.name.indexOf(tmpFile.pre) === 0 ? tmpFile.name.slice(tmpFile.pre.length) : tmpFile.name;
				const body = suffix.slice(0, -4);
				targetName = body;
				const dash = body.lastIndexOf('-');
				const dot = body.lastIndexOf('.');
				const tagStart = dash > dot ? dash : dot;
				if (tagStart > 0 && tagStart + 1 < body.length) {
					let isTag = true;
					for (let j = tagStart + 1; j < body.length; j++) {
						const code = body.charCodeAt(j);
						if (!((code >= 48 && code <= 57) || (code >= 97 && code <= 122))) {
							isTag = false;
							break;
						}
					}
					if (isTag) {
						targetName = body.slice(0, tagStart);
					}
				}
				radisk.parse(
					'~tmp',
					(err, chunk) => {
						if (err || !chunk) {
							remove();
							next();
							return;
						}
						if (directory && (targetName === encodedDirFile || targetName === dirFile)) {
							let added = 0;
							Radix.map(chunk, (value, key) => {
								if (value !== 1 || key === dirFile) {
									return;
								}
								try {
									let found = fs.existsSync(path.join(tmpFile.base, encodeName(key)));
									if (!found) {
										const oldNames = legacyNames(key);
										let j;
										for (j = 0; j < oldNames.length; j++) {
											if (fs.existsSync(path.join(tmpFile.base, oldNames[j]))) {
												found = true;
												break;
											}
										}
									}
									if (found) {
										if (directory(key) === undefined || !directory.unit) {
											directory(key, 1);
											added++;
										}
									}
								} catch (e) {}
							});
							if (!added) {
								remove();
								next();
								return;
							}
							healed += added;
							migration.fix(dirFile, 'Healed directory entries from ' + tmpFile.name, added);
							if (radisk.write) {
								radisk.write(
									dirFile,
									directory,
									(writeError) => {
										if (!writeError) {
											remove();
										}
										next();
									},
									true
								);
							} else {
								remove();
								next();
							}
							return;
						}
						const entries = [];
						Radix.map(chunk, (value, key) => {
							if (value !== undefined) {
								entries.push([key, value]);
							}
						});
						if (!entries.length) {
							remove();
							next();
							return;
						}
						migration.heal(entries, undefined, (healError, count) => {
							if (!healError) {
								if (count > 0) {
									healed += count;
									migration.fix(tmpFile.name, 'Healed data from temporary file', count);
								}
								remove();
							}
							next();
						});
					},
					text,
					undefined,
					true
				);
			}
			next();
		}
		migration.tmps = recoverTmpFiles;

		// Called once when the directory is loaded; done() lets reads and writes
		// begin. existed = the store had data before. Order: fix %1B entries,
		// reconcile with store.list, migrate names, recover temp files, then count
		// the files that still need checking.
		migration.init = function (directory, existed, done) {
			let fileNames;
			let listTimeout;
			let listTimer;
			let encodedDirFile;
			let settled;
			let reconciled;
			let firstFile;
			let defer;
			let dirtyCount;
			done = done || function () {};
			if (!directory) {
				migration.check = false;
				done();
				return;
			}
			dirtyCount = 0;
			if (existed) {
				// v0.2019.x stored directory entries URI-encoded, recognisable by the %1B (ESC) in them.
				const oldEntries = [];
				if (Radix) {
					Radix.map(directory, (value, key) => {
						if (!value) {
							return;
						}
						if (!(key.indexOf('%1B') + 1)) {
							return;
						}
						oldEntries.push([key, value]);
					});
				}
				if (oldEntries.length) {
					(opt.log || console.log)(
						'\n! ! ! WARNING ! ! !\nRAD v0.2020.x has detected OLD v0.2019.x data & automatically migrating. Automatic migration will be turned OFF in future versions! If you are just developing/testing, we recommend you reset your data. Please contact us if you have any concerns.\nThis message should only log once.'
					);
					for (let i = 0; i < oldEntries.length; i++) {
						const oldKey = oldEntries[i][0];
						const value = oldEntries[i][1];
						try {
							directory(decodeURIComponent(oldKey), value);
							directory(oldKey, 0);
							dirtyCount++;
						} catch (e) {
							migration.corrupt(oldKey, 'Invalid URI encoding in directory entry', { keep: true });
						}
					}
				}
			}
			// Count the files left to check, or switch checking off for a new, empty store.
			function ready(healed) {
				if (!existed && !healed) {
					migration.check = false;
					done();
					return;
				}
				knownFiles = Object.create(null);
				parsesLeft = 0;
				flushesLeft = 0;
				if (Radix) {
					Radix.map(directory, (isListed, file) => {
						if (!isListed) {
							return;
						}
						knownFiles[file] = 1;
						if (!parsedFiles[file]) {
							parsesLeft++;
						}
						if (!flushedFiles[file]) {
							flushesLeft++;
						}
					});
				}
				checkFinished();
				done();
			}
			defer = typeof setImmediate !== 'undefined' ? setImmediate : setTimeout;
			firstFile = (opt.code && opt.code.from) || '!';
			// Move chunks from legacy file names to current ones: by store.move where
			// possible, else by reading them (see migration.miss and .save). Then
			// foldLowKeys().
			function migrateNames(after) {
				let pumpState;
				let jobIndex;
				let lowKeys;
				let jobs;
				if (!radisk.parse || !Radix) {
					recoverTmpFiles(directory, after, true);
					return;
				}
				jobs = [];
				lowKeys = [];
				const canMove = !!(opt.store && typeof opt.store.move === 'function' && diskNames);
				Radix.map(directory, (isListed, key) => {
					if (!isListed) {
						return;
					}
					if (key < firstFile && key !== dirFile) {
						lowKeys.push(key);
						return;
					}
					const oldNames = legacyNames(key);
					if (!oldNames.length) {
						return;
					}
					const unsafe =
						key[0] === '.' ||
						key.slice(-1) === '.' ||
						key.slice(-4).toLowerCase() === '.tmp' ||
						reservedNames.test(key);
					if (unsafe) {
						jobs.push({ fk: key, move: false });
						return;
					}
					if (canMove) {
						const encoded = encodeName(key);
						let oldName = '';
						for (let i = 0; i < oldNames.length; i++) {
							if (diskNames[oldNames[i]]) {
								oldName = oldNames[i];
								break;
							}
						}
						if (oldName && !diskNames[encoded]) {
							jobs.push({ fk: key, move: true, alt: oldName, enc: encoded });
						}
					}
				});
				// Chunks named by a key below the first file's name are no longer valid:
				// merge their contents into the right files and delete them. Ends with
				// recoverTmpFiles().
				function foldLowKeys(callback) {
					let healed;
					let lowIndex;
					if (!lowKeys.length) {
						recoverTmpFiles(directory, callback, true);
						return;
					}
					lowIndex = 0;
					healed = 0;
					// Delete a chunk under its current and all legacy names.
					function deleteChunkFiles(key, finished) {
						if (!opt.store || typeof opt.store.del !== 'function') {
							finished();
							return;
						}
						const names = [encodeName(key)].concat(legacyNames(key));
						let nameIndex = 0;
						(function nextDel() {
							if (nameIndex >= names.length) {
								finished();
								return;
							}
							const name = names[nameIndex++];
							if (!name || name === '.' || name === '..') {
								nextDel();
								return;
							}
							opt.store.del(name, () => {
								if (diskNames) {
									delete diskNames[name];
								}
								nextDel();
							});
						})();
					}
					function step() {
						if (lowIndex >= lowKeys.length) {
							recoverTmpFiles(
								directory,
								(tmpHealed) => {
									callback(healed + (tmpHealed || 0));
								},
								true
							);
							return;
						}
						const lowKey = lowKeys[lowIndex++];
						radisk.parse(
							lowKey,
							(err, chunk, info) => {
								let entries;
								if (err && info && info.corrupt) {
									migration.corrupt(lowKey, err, info);
									if (radisk.find && radisk.find.bad) {
										radisk.find.bad(lowKey, () => {
											defer(step, 0);
										});
										return;
									}
									defer(step, 0);
									return;
								}
								if (err) {
									defer(step, 0);
									return;
								}
								entries = [];
								if (chunk) {
									Radix.map(chunk, (value, key) => {
										if (value !== undefined) {
											entries.push([key, value]);
										}
									});
								}
								// The contents are merged: unlist and delete the old chunk, then go on.
								function retire(count) {
									healed += count || 0;
									if (entries.length) {
										migration.fix(
											lowKey,
											'Folded legacy sub-root chunk into ' + firstFile,
											count || entries.length
										);
									}
									if (radisk.find && radisk.find.bad) {
										radisk.find.bad(lowKey, () => {
											deleteChunkFiles(lowKey, () => {
												defer(step, 0);
											});
										});
									} else {
										deleteChunkFiles(lowKey, () => {
											defer(step, 0);
										});
									}
								}
								if (!entries.length) {
									retire(0);
									return;
								}
								migration.heal(entries, undefined, (healError, count) => {
									if (healError) {
										defer(step, 0);
										return;
									}
									retire(count);
								});
							},
							undefined,
							undefined,
							true
						);
					}
					step();
				}
				if (!jobs.length) {
					foldLowKeys(after);
					return;
				}
				jobIndex = 0;
				pumpState = 0;
				// Run the jobs one by one. pumpState: 0 idle, 1 running, 2 the job finished
				// synchronously, so loop on instead of recursing.
				function pump() {
					if (pumpState) {
						pumpState = 2;
						return;
					}
					do {
						pumpState = 1;
						if (jobIndex >= jobs.length) {
							pumpState = 0;
							foldLowKeys(after);
							return;
						}
						const job = jobs[jobIndex++];
						if (job.move) {
							opt.store.move(
								job.alt,
								job.enc,
								(function (moveJob) {
									return function (moveError) {
										if (!moveError) {
											if (diskNames) {
												diskNames[moveJob.enc] = 1;
												delete diskNames[moveJob.alt];
											}
											migration.fix(moveJob.fk, 'Migrated legacy chunk to ' + moveJob.enc, 1);
										}
										next();
									};
								})(job)
							);
						} else {
							radisk.parse(
								job.fk,
								(function (parseJob) {
									return function (err, chunk, info) {
										if (err && info && info.corrupt) {
											migration.corrupt(parseJob.fk, err, info);
											if (radisk.find && radisk.find.bad) {
												radisk.find.bad(parseJob.fk, next);
												return;
											}
										}
										next();
									};
								})(job),
								undefined,
								undefined,
								true
							);
						}
					} while (pumpState === 2);
					pumpState = 0;
				}
				function next() {
					if (pumpState === 1) {
						pumpState = 2;
						return;
					}
					pump();
				}
				pump();
			}
			if (!existed) {
				recoverTmpFiles(directory, ready, true);
				return;
			}
			// Write the directory if entries changed, then go on with the names.
			function start() {
				if (dirtyCount && radisk.write) {
					dirtyCount = 0;
					radisk.write(
						dirFile,
						directory,
						() => {
							migrateNames(ready);
						},
						true
					);
					return;
				}
				migrateNames(ready);
			}
			if (opt.store && opt.store.list && Radix) {
				reconciled = 0;
				settled = false;
				encodedDirFile = encodeName(dirFile);
				listTimer = null;
				listTimeout = opt.store.list.wait;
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
						start();
					}, listTimeout);
				}
				armTimer();
				fileNames = [];
				function finishReconcile() {
					if (reconciled) {
						migration.fix(dirFile, 'Reconciled directory entries from store.list', reconciled);
						dirtyCount += reconciled;
					}
					start();
				}
				function addKey(key) {
					if (key === dirFile) {
						return;
					}
					const existing = directory(key);
					// Never resurrect tombstoned entries (existing === 0 && directory.unit).
					if (existing === undefined || !directory.unit) {
						directory(key, 1);
						reconciled++;
					}
				}
				// Add listed files to the directory; hashed names need the file to be read for their key.
				function reconcile() {
					try {
						const hashed = [];
						let hashedIndex = 0;
						for (let i = 0; i < fileNames.length; i++) {
							const file = fileNames[i];
							if (file.indexOf(',~') >= 0) {
								hashed.push(file);
								continue;
							}
							const key = decodeName(file);
							if (key === undefined) {
								migration.corrupt(file, 'Invalid URI encoding in directory filename', { keep: true });
							} else {
								addKey(key);
							}
						}
						if (!hashed.length) {
							finishReconcile();
							return;
						}
						function step() {
							if (hashedIndex >= hashed.length) {
								finishReconcile();
								return;
							}
							const hashedFile = hashed[hashedIndex++];
							if (radisk.boundary) {
								radisk.boundary(hashedFile, (boundaryKey) => {
									if (boundaryKey === undefined) {
										migration.corrupt(hashedFile, 'Could not derive boundary from hashed chunk', {
											keep: true
										});
									} else {
										addKey(boundaryKey);
									}
									defer(step, 0);
								});
								return;
							}
							migration.corrupt(hashedFile, 'Could not derive boundary from hashed chunk', { keep: true });
							defer(step, 0);
						}
						step();
					} catch (e) {
						finishReconcile();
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
						start();
						return;
					}
					if (!file) {
						settled = true;
						if (listTimer) {
							clearTimeout(listTimer);
						}
						diskNames = diskNames || Object.create(null);
						reconcile();
						return;
					}
					armTimer();
					if (file[0] !== '.' && file.slice(-4) !== '.tmp') {
						(diskNames || (diskNames = Object.create(null)))[file] = 1;
					}
					if (file === dirFile || file === encodedDirFile || file === legacyName(dirFile)) {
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
						start();
					}
				}
				return;
			}
			start();
		};

		// A file was written in the current format: no need to check it any more.
		migration.wrote = function (file) {
			if (file === dirFile) {
				return;
			}
			if (knownFiles && knownFiles[file]) {
				if (!parsedFiles[file]) {
					parsedFiles[file] = 1;
					parsesLeft--;
				}
				checkFinished();
				return;
			}
			parsedFiles[file] = 1;
			flushedFiles[file] = 1;
			checkFinished();
		};

		// Clean a chunk on its first read.
		migration.parse = function (file, tree) {
			if (file === '~tmp') {
				sanitize(tree);
				return;
			}
			if (!migration.check || parsedFiles[file]) {
				return;
			}
			const stripped = sanitize(tree);
			if (stripped) {
				migration.fix(file, 'Sanitized invalid/undefined radix branches', stripped);
			}
			if (file === dirFile) {
				return;
			}
			parsedFiles[file] = 1;
			if (knownFiles && knownFiles[file]) {
				parsesLeft--;
				checkFinished();
			}
		};

		// First flush of a file: keys >= end belong to a later file. Returns
		// {disk: tree without them, items: those entries}, or null if none.
		migration.flush = function (file, chunk, end) {
			if (!migration.check || flushedFiles[file]) {
				return null;
			}
			flushedFiles[file] = 1;
			if (knownFiles && knownFiles[file]) {
				flushesLeft--;
				checkFinished();
			}
			if (!chunk || end === undefined || !Radix) {
				return null;
			}
			const strayEntries = [];
			Radix.map(
				chunk,
				(value, key) => {
					strayEntries.push([key, value]);
				},
				{ start: end }
			);
			if (!strayEntries.length) {
				return null;
			}
			const cleanTree = Radix();
			cleanTree.file = file;
			Radix.map(chunk, (value, key) => {
				if (key >= end) {
					return true;
				}
				cleanTree(key, value);
			});
			migration.fix(file, 'Evicted legacy mislocated keys >= ' + end, strayEntries.length);
			return { disk: cleanTree, items: strayEntries };
		};

		// The entries from flush() could not be saved elsewhere: keep them in their old file, and try again
		// at its next flush.
		migration.putBack = function (file, chunk, items) {
			for (let i = 0; i < items.length; i++) {
				chunk(items[i][0], items[i][1]);
			}
			delete flushedFiles[file];
			if (knownFiles && knownFiles[file]) {
				flushesLeft++;
			}
			migration.check = true;
		};

		// The state (timestamp) of a stored value, current or legacy format; undefined if it has none.
		function stateOf(value) {
			if (typeof opt.state === 'function') {
				return opt.state(value);
			}
			if (
				value &&
				typeof value === 'object' &&
				typeof value['>'] === 'number' &&
				isFinite(value['>']) &&
				hasOwn.call(value, '>')
			) {
				return value['>'];
			}
			const decode = api.decode || decodeValue;
			if (typeof value === 'string' && decode) {
				const separatorIndex = value.lastIndexOf('>');
				if (separatorIndex >= 0) {
					const state = decode(value.slice(separatorIndex + 1), null, String.fromCharCode(27));
					if (typeof state === 'number' && isFinite(state)) {
						return state;
					}
				}
			}
			return undefined;
		}

		// Conflict rule for recovered entries: opt.compare if set, else incoming
		// only wins over nothing or an older state. undefined = keep existing.
		function pickWinner(existing, incoming, key, file) {
			if (typeof opt.compare === 'function') {
				return opt.compare(existing, incoming, key, file);
			}
			if (existing === undefined) {
				return incoming;
			}
			const incomingState = stateOf(incoming);
			const existingState = stateOf(existing);
			if (incomingState !== undefined && (existingState === undefined || incomingState > existingState)) {
				return incoming;
			}
			return undefined;
		}

		// Merge [key, value] entries into the files they belong to, consecutive
		// entries for the same file at once. A file touched may turn up more misplaced
		// entries, for files after it; those are healed first. done(err, changedCount).
		migration.heal = function (items, DBG, done) {
			let firstError;
			if (!items || !items.length || !Radix) {
				done(undefined, 0);
				return;
			}
			const queue = items.slice(0);
			let position = 0;
			let repairs = 0;
			let total = 0;
			const firstFile = (opt.code && opt.code.from) || '!';
			(function step() {
				let group;
				let end;
				let targetFile;
				let groupStart;
				if (position >= queue.length) {
					done(firstError, total);
					return;
				}
				groupStart = position;
				const range = radisk.find.range(queue[position][0]);
				targetFile = range.file;
				end = range.next;
				group = [];
				while (
					position < queue.length &&
					(targetFile === firstFile || queue[position][0] >= targetFile) &&
					(end === undefined || queue[position][0] < end)
				) {
					group.push(queue[position++]);
				}
				function apply(err, chunk, info) {
					let existing;
					if (err && info && info.corrupt) {
						migration.corrupt(targetFile, err, info);
						if (targetFile !== firstFile && repairs < 8) {
							repairs++;
							position = groupStart;
							radisk.find.bad(targetFile, step);
							return;
						}
						chunk = Radix();
						chunk.file = targetFile;
						err = undefined;
					}
					if (err) {
						if (!firstError) {
							firstError = err;
						}
						step();
						return;
					}
					chunk = chunk || Radix();
					chunk.file = targetFile;
					const evicted =
						migration.check && migration.flush && end !== undefined
							? migration.flush(targetFile, chunk, end)
							: null;
					if (evicted) {
						chunk = evicted.disk;
						if (radisk.disk && radisk.disk[targetFile]) {
							radisk.disk[targetFile] = chunk;
						}
					}
					let changed = 0;
					for (let i = 0; i < group.length; i++) {
						const key = group[i][0];
						const value = group[i][1];
						if (value === undefined) {
							continue;
						}
						existing = chunk(key);
						if (!chunk.unit && existing !== undefined) {
							existing = undefined;
						}
						const chosen = pickWinner(existing, value, key, targetFile);
						if (chosen !== undefined && chosen !== existing) {
							chunk(key, chosen);
							changed++;
						}
					}
					total += changed;
					if (!changed && !evicted) {
						step();
						return;
					}
					function writeChunk(force) {
						radisk.write(
							targetFile,
							chunk,
							(writeError) => {
								if (writeError && !firstError) {
									firstError = writeError;
								}
								step();
							},
							force,
							DBG
						);
					}
					if (!evicted) {
						writeChunk();
						return;
					}
					// As in radisk.flush: save them elsewhere before this file is written without them.
					migration.heal(evicted.items, DBG, (healError, count) => {
						total += count || 0;
						if (healError) {
							migration.putBack(targetFile, chunk, evicted.items);
							firstError = firstError || healError;
						}
						writeChunk(!!healError);
					});
				}
				if (radisk.disk && radisk.disk[targetFile]) {
					apply(undefined, radisk.disk[targetFile]);
					return;
				}
				radisk.parse(targetFile, apply, undefined, DBG, true);
			})();
		};

		migration.radfirst = radfirst;
		// Is `file` a legacy name for `key`?
		migration.match = function (key, file) {
			return legacyNameDots(key) === file || legacyNameBasic(key) === file;
		};
		migration.decode = function (file, data, job, info) {
			return radec(file, data, job, info, migration);
		};

		return migration;
	}

	Radmig._loaded = true;
	Radmig.encode = encodeValue;
	Radmig.decode = decodeValue;
	Radmig.radec = radec;
	Radmig.radfirst = radfirst;

	try {
		if (typeof module.exports !== 'function') {
			module.exports = Radmig;
		}
	} catch (e) {}
	if (win) {
		win.RadiskMigrate = win.RadiskMigrate || Radmig;
	}
	attach(Radmig);
})();
