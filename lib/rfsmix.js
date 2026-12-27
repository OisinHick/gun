// gun/lib/rfsmix.js — shared helpers for the blob stores under radisk.
//
// A store is any {get(file, cb), put(file, data, cb), list?, del?, move?}.
//   mix(fast, slow)   put a fast cache store in front of a slow one
//                     (e.g. memory -> OPFS -> file system -> S3)
//   mix.gate(io)      per-file write queue, see below
//   mix.safe(file)    file name check
// Loading: required by lib/rfs.js, lib/rs3.js, lib/ropfs.js and
// lib/radmigtmp.js; as a <script> it sets window.RadMix.
(function () {
	const noop = function () {};
	const DELETED = {};
	// True only for a plain file name that cannot leave its directory.
	// Keep in sync with the fallback copy in lib/ropfs.js.
	function safe(file) {
		return (
			typeof file === 'string' &&
			file &&
			file !== '.' &&
			file !== '..' &&
			file.indexOf('/') < 0 &&
			file.indexOf('\\') < 0 &&
			file.indexOf(':') < 0 &&
			file.indexOf('\0') < 0
		);
	}
	// gate(performIO) serializes put/del per file name on top of raw IO.
	// performIO(file, isDelete, value, done) does one operation.
	// Returns gated(file, isDelete, value, callback), plus:
	//   gated.hit(file)    value still being written (gated.del if being deleted),
	//                      so reads can see it before the IO is finished
	//   gated.mv(from, to) move that in-flight value after a rename
	//   gated.lock(a, b, locked)  exclusive hold on two files; locked(release)
	// While an operation runs, later ones for the same file are merged: only the
	// last value is written, and all their callbacks get its result.
	// Entry per busy file: n = merged next write {d: isDelete, v: value,
	// c: callbacks}, w = queue of lock waiters, lock = held by a lock.
	// Keep in sync with the fallback copy in lib/ropfs.js.
	function gate(performIO) {
		const inFlight = Object.create(null);
		const entries = Object.create(null);
		// Run one operation, then whatever was queued for the file meanwhile:
		// the merged next write first, then a waiting lock.
		function runWrite(file, entry, isDelete, value, callbacks) {
			performIO(file, isDelete, value, (err, ok) => {
				const next = entry.n;
				entry.n = null;
				if (!next) {
					delete inFlight[file];
				}
				if (!next && (!entry.w || !entry.w.length) && entries[file] === entry) {
					delete entries[file];
				}
				for (let i = 0; i < callbacks.length; i++) {
					callbacks[i](err, ok);
				}
				if (next) {
					runWrite(file, entry, next.d, next.v, next.c);
					return;
				}
				if (entry.n) {
					const queued = entry.n;
					entry.n = null;
					runWrite(file, entry, queued.d, queued.v, queued.c);
					return;
				}
				if (entry.w && entry.w.length) {
					entry.lock = true;
					entry.w.shift()();
				}
			});
		}
		function gated(file, isDelete, value, callback) {
			callback = callback || noop;
			inFlight[file] = isDelete ? DELETED : value;
			let entry = entries[file];
			if (entry) {
				const next = entry.n || (entry.n = { c: [] });
				next.d = !!isDelete;
				next.v = isDelete ? undefined : value;
				next.c.push(callback);
				return;
			}
			entry = entries[file] = { n: null, w: null };
			runWrite(file, entry, !!isDelete, value, [callback]);
		}
		gated.hit = function (file) {
			return inFlight[file];
		};
		gated.del = DELETED;
		gated.mv = function (from, to) {
			const value = inFlight[from];
			if (value !== undefined && (!entries[from] || !entries[from].n)) {
				if (inFlight[to] === undefined && DELETED !== value) {
					inFlight[to] = value;
				}
				delete inFlight[from];
			}
		};
		// Locks are taken in sorted order, so two overlapping moves cannot deadlock.
		// Writes arriving while a file is locked wait in entry.n until release.
		gated.lock = function (keyA, keyB, locked) {
			let released;
			const keys = keyA === keyB ? [keyA] : keyA < keyB ? [keyA, keyB] : [keyB, keyA];
			const heldKeys = [];
			let keyIndex = 0;
			function release() {
				if (released) {
					return;
				}
				released = 1;
				for (let j = heldKeys.length - 1; j >= 0; j--) {
					const key = heldKeys[j];
					const entry = entries[key];
					if (!entry) {
						continue;
					}
					entry.lock = false;
					if (entry.n) {
						const queued = entry.n;
						entry.n = null;
						runWrite(key, entry, queued.d, queued.v, queued.c);
					} else if (entry.w && entry.w.length) {
						entry.lock = true;
						entry.w.shift()();
					} else {
						delete entries[key];
					}
				}
			}
			function acquireNext() {
				if (keyIndex >= keys.length) {
					locked(release);
					return;
				}
				const key = keys[keyIndex++];
				const entry = entries[key];
				if (!entry) {
					entries[key] = { n: null, w: null, lock: true };
					heldKeys.push(key);
					acquireNext();
					return;
				}
				(entry.w || (entry.w = [])).push(() => {
					heldKeys.push(key);
					acquireNext();
				});
			}
			acquireNext();
		};
		return gated;
	}
	// Combine two stores. Writes, deletes and moves go to `slow` first and to
	// `fast` only after that succeeded; reads try `fast` and fall back to `slow`,
	// then fill `fast`. If `fast` is not a store it is taken as options for an
	// lib/rfs.js store; returns `slow` alone when no cache is available.
	function mix(fast, slow) {
		let activeReads;
		if (!slow) {
			return fast;
		}
		if (!fast || typeof fast.get !== 'function' || typeof fast.put !== 'function') {
			try {
				fast = typeof require !== 'undefined' ? require('./rfs')(fast || {}) : null;
			} catch (e) {
				fast = null;
			}
		}
		if (!fast || typeof fast.get !== 'function' || typeof fast.put !== 'function') {
			return slow;
		}
		if (fast === slow) {
			return slow;
		}
		// Only slow.list is complete; the cache may hold just part of the files, so its list is never used.
		const slowPut = slow.put;
		const slowGet = slow.get;
		const slowDel = slow.del;
		const slowMove = slow.move;
		const slowList = slow.list;
		const fastDel = fast.del;
		const fastMove = fast.move;
		activeReads = Object.create(null);
		// Bump the version of a file that is being read, so that the older data the
		// read returns is not copied into the cache over the newer write.
		// activeReads[file] = {n: running reads, v: version}.
		function markWritten(file) {
			const reads = activeReads[file];
			if (reads) {
				reads.v++;
			}
		}
		// The change is saved in `slow`, but the cache failed (its disk is full, or it never had the file).
		// Without a cached copy reads come from `slow`, so this only fails if an old copy may be left.
		function dropCached(files, fastError, ok, callback) {
			if (typeof fastDel !== 'function') {
				callback(fastError);
				return;
			}
			const file = files[0];
			fastDel(file, (delError) => {
				if (delError) {
					callback(delError);
				} else if (files.length > 1) {
					dropCached(files.slice(1), fastError, ok, callback);
				} else {
					callback(undefined, ok);
				}
			});
		}
		const combined = function Store() {};
		combined.fast = fast;
		combined.slow = slow;
		combined.put = function (file, data, callback) {
			markWritten(file);
			callback = callback || noop;
			slowPut(file, data, (err, ok) => {
				if (err) {
					return callback(err);
				}
				fast.put(file, data, (fastError, fastOk) => {
					if (fastError) {
						dropCached([file], fastError, ok, callback);
						return;
					}
					callback(undefined, fastOk !== undefined ? fastOk : ok);
				});
			});
		};
		combined.get = function (file, callback) {
			let released;
			callback = callback || noop;
			const reads = activeReads[file] || (activeReads[file] = { n: 0, v: 0 });
			const versionAtStart = reads.v;
			reads.n++;
			function release() {
				if (released) {
					return;
				}
				released = 1;
				if (--reads.n <= 0 && activeReads[file] === reads) {
					delete activeReads[file];
				}
			}
			fast.get(file, (err, data) => {
				if (!err && data !== undefined && data !== null) {
					release();
					return callback(err, data);
				}
				slowGet(file, (slowError, slowData) => {
					release();
					if (!slowError && slowData !== undefined && slowData !== null && reads.v === versionAtStart) {
						try {
							fast.put(file, slowData, noop);
						} catch (e) {} // the read itself succeeded
					}
					callback(slowError, slowData);
				});
			});
		};
		if (typeof slowList === 'function') {
			combined.list = slowList;
		}
		if (typeof fastDel === 'function' || typeof slowDel === 'function') {
			combined.del = function (file, callback) {
				markWritten(file);
				callback = callback || noop;
				if (typeof slowDel !== 'function') {
					return fastDel(file, callback);
				}
				slowDel(file, (err, ok) => {
					if (err) {
						return callback(err);
					}
					if (typeof fastDel !== 'function') {
						return callback(undefined, ok);
					}
					fastDel(file, (fastError, fastOk) => {
						callback(fastError, fastOk !== undefined ? fastOk : ok);
					});
				});
			};
		}
		if (typeof fastMove === 'function' && typeof slowMove === 'function') {
			combined.move = function (from, to, callback) {
				markWritten(from);
				markWritten(to);
				callback = callback || noop;
				slowMove(from, to, (err, ok) => {
					if (err) {
						return callback(err);
					}
					fastMove(from, to, (fastError, fastOk) => {
						if (fastError) {
							dropCached([from, to], fastError, ok, callback);
							return;
						}
						callback(undefined, fastOk !== undefined ? fastOk : ok);
					});
				});
			};
		}
		return combined;
	}
	mix.safe = safe;
	mix.gate = gate;
	try {
		module.exports = mix;
	} catch (e) {} // a <script> has no `module`
	if (typeof window !== 'undefined') {
		window.RadMix = mix;
	}
})();
