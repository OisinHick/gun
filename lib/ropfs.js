// gun/lib/ropfs.js — RAD blob store on the browser's Origin Private File System.
//
// Store(opt) returns {put, get, list, del, move} for lib/radisk.js, with one
// file per radisk chunk in the directory Store.dir(opt.file).
// opt.opfs can be a StorageManager (navigator.storage, the default), a directory
// handle, or a function returning a directory handle (used by tests/workers).
// Without OPFS, or on file: pages, data is only kept in memory.
//
// Loading: as a <script> after gun.js it sets window.Ropfs; load lib/rfsmix.js
// before it to share its helpers (else the copies below are used). In Node it
// exports Store. On Gun 'create' it becomes opt.store unless one is set or
// opt.opfs === false; in Node only when opt.opfs is given.
// Stores are cached per opt.file in Store.stores.
(function () {
	let isSafeName;
	let rfsmix;
	const noop = function () {};
	rfsmix =
		(typeof window !== 'undefined' && window.RadMix) ||
		(function () {
			try {
				return require('./rfsmix');
			} catch (e) {} // the copies below are used
		})();
	isSafeName =
		(rfsmix && rfsmix.safe) ||
		function (file) {
			// Keep in sync with lib/rfsmix.js.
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
		};
	// The file does not exist.
	function isNotFound(err) {
		if (!err) {
			return false;
		}
		const name = err.name || err.code || '';
		return name === 'NotFoundError' || name === 'ENOENT';
	}
	// For reads: does not exist, or is a directory. Both read as "no data".
	function isMissing(err) {
		if (!err) {
			return false;
		}
		const name = err.name || err.code || '';
		return name === 'NotFoundError' || name === 'ENOENT' || name === 'TypeMismatchError' || name === 'EISDIR';
	}
	// String -> UTF-8 bytes, for engines without TextEncoder.
	function utf8(text) {
		if (typeof TextEncoder !== 'undefined') {
			return new TextEncoder().encode(text);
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
		return new Uint8Array(bytes);
	}

	function Store(opt) {
		let subdir;
		let dirPromise;
		opt = opt || {};
		opt.file = String(opt.file || 'radata');
		const stores = Store.stores || (Store.stores = Object.create(null));
		if (stores[opt.file]) {
			console.log('Warning: reusing same OPFS store and options as 1st.');
			return stores[opt.file];
		}

		const store = function Store() {};
		stores[opt.file] = store;

		try {
			opt.opfs = opt.opfs || Store.storage || navigator.storage;
		} catch (e) {} // no navigator: memory only, see below
		try {
			// Anything else in opt.opfs (a wrong type, or a browser without the API) is not a file system.
			const hasOpfs =
				opt.opfs &&
				(typeof opt.opfs.getDirectory === 'function' ||
					typeof opt.opfs.getDirectoryHandle === 'function' ||
					typeof opt.opfs.getFileHandle === 'function' ||
					typeof opt.opfs === 'function');
			if (!hasOpfs || (typeof location !== 'undefined' && location.protocol == 'file:')) {
				// In memory, with the same operations and the same errors as the real store below.
				const memory = store.d || (store.d = Object.create(null));
				store.put = function (key, data, callback) {
					if (!isSafeName(key)) {
						return callback && callback('Invalid file name!');
					}
					memory[key] = data;
					setTimeout(() => {
						if (callback) {
							callback(null, 1);
						}
					}, 0);
				};
				store.get = function (key, callback) {
					if (!isSafeName(key)) {
						return callback && callback('Invalid file name!');
					}
					setTimeout(() => {
						if (callback) {
							callback(null, memory[key]);
						}
					}, 5);
				};
				store.del = function (key, callback) {
					if (!isSafeName(key)) {
						return callback && callback('Invalid file name!');
					}
					delete memory['' + key];
					setTimeout(() => {
						if (callback) {
							callback(null, 1);
						}
					}, 0);
				};
				store.list = function (callback) {
					callback = callback || noop;
					for (const name of Object.keys(memory)) {
						if (name && name[0] !== '.' && name.slice(-4) !== '.tmp' && callback(name)) {
							return;
						}
					}
					callback();
				};
				store.move = function (from, to, callback) {
					callback = callback || noop;
					if (!isSafeName(from) || !isSafeName(to) || from === to) {
						return callback('Invalid file name!');
					}
					if (memory[to] !== undefined) {
						return callback('EEXIST');
					}
					if (memory[from] === undefined) {
						return callback('ENOENT');
					}
					memory[to] = memory[from];
					delete memory[from];
					setTimeout(() => {
						callback(undefined, 1);
					}, 0);
				};
				console.log('Warning: No OPFS exists to persist data to!');
				return store;
			}
		} catch (e) {}

		dirPromise = null;
		subdir = Store.dir(opt.file);
		// Too long for a directory name: shorten it and append an FNV-1a hash of the full name.
		if (subdir.length > 120) {
			let hash = 2166136261;
			let i = 0;
			for (; i < opt.file.length; i++) {
				hash ^= opt.file.charCodeAt(i);
				hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
			}
			// safe: anchored <=2 char suffix on <=80B prefix, O(1)
			subdir = subdir.slice(0, 80).replace(/%[0-9A-Fa-f]{0,1}$/, '') + '_' + hash.toString(36);
		}

		// Promise of the OPFS root directory handle, from opt.opfs or navigator.storage.
		function getRoot() {
			try {
				if (opt.opfs) {
					if (
						typeof opt.opfs.getDirectoryHandle === 'function' ||
						typeof opt.opfs.getFileHandle === 'function'
					) {
						return Promise.resolve(opt.opfs);
					}
					if (typeof opt.opfs.getDirectory === 'function') {
						return Promise.resolve(opt.opfs.getDirectory());
					}
					if (typeof opt.opfs === 'function') {
						return Promise.resolve(opt.opfs());
					}
				}
				if (
					typeof navigator !== 'undefined' &&
					navigator.storage &&
					typeof navigator.storage.getDirectory === 'function'
				) {
					return Promise.resolve(navigator.storage.getDirectory());
				}
			} catch (e) {
				return Promise.reject(e);
			}
			return Promise.reject('OPFS unavailable');
		}

		// Promise of this store's directory handle, created on first use and then
		// reused. A failure is not cached, so the next call tries again.
		function getDir() {
			if (dirPromise) {
				return dirPromise;
			}
			dirPromise = getRoot()
				.then((rootDir) => {
					if (!rootDir) {
						throw new Error('OPFS root missing');
					}
					if (
						opt.opfs &&
						typeof opt.opfs.getFileHandle === 'function' &&
						!(typeof rootDir.getDirectoryHandle === 'function')
					) {
						return rootDir;
					}
					if (typeof rootDir.getDirectoryHandle === 'function') {
						return rootDir.getDirectoryHandle(subdir, { create: true });
					}
					return rootDir;
				})
				.then(
					(directory) => {
						return directory;
					},
					(err) => {
						dirPromise = null;
						throw err;
					}
				);
			return dirPromise;
		}

		// Write one file. createWritable() replaces the file when closed; the sync
		// access handle is the fallback for workers without createWritable.
		function save(directory, file, text) {
			return directory.getFileHandle(file, { create: true }).then((fileHandle) => {
				if (typeof fileHandle.createWritable === 'function') {
					return fileHandle.createWritable().then((writable) => {
						return Promise.resolve(writable.write(text)).then(
							() => {
								return writable.close();
							},
							(err) => {
								// The first error is the one to report.
								try {
									if (writable.abort) {
										Promise.resolve(writable.abort()).catch(noop);
									}
								} catch (e) {} // as above
								throw err;
							}
						);
					});
				}
				if (typeof fileHandle.createSyncAccessHandle === 'function') {
					return Promise.resolve(fileHandle.createSyncAccessHandle()).then((accessHandle) => {
						try {
							const bytes = utf8(text);
							const oldSize = accessHandle.getSize ? accessHandle.getSize() : 0;
							// Claim the space first. If the disk is full this throws while the old content is whole.
							if (accessHandle.truncate && bytes.length > oldSize) {
								accessHandle.truncate(bytes.length);
							}
							const written = accessHandle.write(bytes, { at: 0 });
							if (typeof written === 'number' && written < bytes.length) {
								throw new Error('OPFS short write');
							}
							if (accessHandle.truncate && bytes.length < oldSize) {
								accessHandle.truncate(bytes.length);
							}
							if (accessHandle.flush) {
								accessHandle.flush();
							}
							accessHandle.close();
						} catch (e) {
							try {
								accessHandle.close();
							} catch (e2) {} // the first error is the one to report
							throw e;
						}
					});
				}
				throw new Error('OPFS writable unsupported');
			});
		}

		// At most opt.maxOpfs (8) operations on the file system at a time: Safari stalls when many run
		// at once. work(free) must call free() when it is done; calling it again does nothing.
		let busy = 0;
		const maxBusy = opt.maxOpfs || 8;
		const waiting = [];
		function slot(work) {
			function run() {
				let isFree = false;
				work(() => {
					if (isFree) {
						return;
					}
					isFree = true;
					const next = waiting.shift();
					if (next) {
						next(); // it takes over this place
						return;
					}
					if (busy > 0) {
						busy--;
					}
				});
			}
			if (busy < maxBusy) {
				busy++;
				run();
				return;
			}
			waiting.push(run);
		}

		// One raw put or delete; done(err) or done(null, 1). Deleting a missing file is not an error.
		const performIO = function (file, isDelete, data, done) {
			const text = isDelete
				? undefined
				: typeof data === 'string'
					? data
					: data && data.toString
						? data.toString()
						: '' + data;
			slot((free) =>
				getDir()
					.then((directory) => {
						if (isDelete) {
							if (typeof directory.removeEntry !== 'function') {
								return;
							}
							return directory.removeEntry(file).then(noop, (err) => {
								if (isNotFound(err)) {
									return;
								}
								throw err;
							});
						}
						return save(directory, file, text);
					})
					.then(
						() => {
							free();
							done(null, 1);
						},
						(err) => {
							free();
							done(err || (isDelete ? 'OPFS del failed' : 'OPFS write failed'));
						}
					)
			);
		};
		// Per-file write queue, see gate() in lib/rfsmix.js.
		const gate =
			rfsmix && rfsmix.gate
				? rfsmix.gate(performIO)
				: (function () {
						// Keep in sync with lib/rfsmix.js.
						const inFlight = Object.create(null);
						const entries = Object.create(null);
						const DELETED = {};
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
					})();

		store.put = function (file, data, callback) {
			callback = callback || noop;
			if (!isSafeName(file)) {
				return callback('Invalid file name!');
			}
			gate(file, false, data, callback);
		};

		// callback(undefined, text), or callback() if there is no such file.
		store.get = function (file, callback) {
			callback = callback || noop;
			if (!isSafeName(file)) {
				return callback('Invalid file name!');
			}

			const inFlight = gate.hit(file);
			if (inFlight !== undefined) {
				callback(undefined, gate.del === inFlight ? undefined : inFlight);
				return;
			}
			slot((free) =>
				getDir()
					.then((directory) => {
						return directory.getFileHandle(file);
					})
					.then((fileHandle) => {
						return fileHandle.getFile();
					})
					.then((blob) => {
						return blob.text();
					})
					.then(
						(text) => {
							free();
							callback(undefined, text);
						},
						(err) => {
							free();
							if (isMissing(err)) {
								return callback();
							}
							callback(err);
						}
					)
			);
		};

		// Calls callback(name) per file, then callback() at the end, or
		// callback(undefined, err). A truthy return value from callback stops early.
		store.list = function (callback) {
			callback = callback || noop;
			let stopped = false;
			slot((free) =>
				getDir()
					.then((directory) => {
						let iterator;
						iterator =
							typeof directory.entries === 'function'
								? directory.entries()
								: typeof directory.keys === 'function'
									? directory.keys()
									: null;
						if (!iterator || typeof iterator.next !== 'function') {
							free();
							if (!stopped) {
								stopped = true;
								callback();
							}
							return;
						}
						function pump() {
							return iterator.next().then((result) => {
								if (stopped) {
									free();
									return;
								}
								if (!result || result.done) {
									free();
									stopped = true;
									callback();
									return;
								}
								const item = result.value;
								const name = Array.isArray(item) ? item[0] : item;
								const handle = Array.isArray(item) ? item[1] : null;
								if (name && name[0] !== '.' && name.slice(-4) !== '.tmp') {
									if (!handle || !handle.kind || handle.kind === 'file') {
										if (callback(name)) {
											stopped = true;
											if (typeof iterator.return === 'function') {
												try {
													iterator.return();
												} catch (e) {} // the caller has what it wanted
											}
											free();
											return;
										}
									}
								}
								return pump();
							});
						}
						return pump();
					})
					.then(free, (err) => {
						free();
						if (!stopped) {
							stopped = true;
							callback(undefined, err || 'list.error');
						}
					})
			);
		};

		store.del = function (file, callback) {
			callback = callback || noop;
			if (!isSafeName(file)) {
				return callback('Invalid file name!');
			}
			gate(file, true, undefined, callback);
		};

		// Rename a file; fails with 'EEXIST' if `to` exists. Without
		// FileSystemFileHandle.move() the file is copied and then deleted.
		store.move = function (from, to, callback) {
			callback = callback || noop;
			if (!isSafeName(from) || !isSafeName(to) || from === to) {
				return callback('Invalid file name!');
			}
			gate.lock(from, to, (release) => {
				let finished = false;
				function finish(err, ok) {
					// An error thrown by the callback ends up in the last handler below.
					if (finished) {
						return;
					}
					finished = true;
					release();
					callback(err, ok);
				}
				slot((free) => {
					function moved() {
						free();
						gate.mv(from, to);
						finish(undefined, 1);
					}
					getDir()
						.then((directory) => {
							return directory.getFileHandle(to).then(
								() => {
									free();
									finish('EEXIST');
								},
								(lookupError) => {
									if (!isNotFound(lookupError)) {
										free();
										finish(lookupError || 'EEXIST');
										return;
									}
									return directory.getFileHandle(from).then((fileHandle) => {
										function copyThenDelete() {
											return fileHandle
												.getFile()
												.then((blob) => {
													return blob.text();
												})
												.then((text) => {
													free(); // before performIO, which waits for a place itself
													performIO(to, false, text, (putError) => {
														if (putError) {
															return finish(putError);
														}
														performIO(from, true, undefined, moved);
													});
												});
										}
										if (typeof fileHandle.move === 'function') {
											// Chrome: move(newName). Safari: move(directory, newName). When neither
											// works, copy and delete, unless the file is gone.
											return Promise.resolve()
												.then(() => fileHandle.move(to))
												.then(moved, (moveError) => {
													if (isNotFound(moveError)) {
														throw moveError;
													}
													return Promise.resolve()
														.then(() => fileHandle.move(directory, to))
														.then(moved, (secondError) => {
															if (isNotFound(secondError)) {
																throw secondError;
															}
															return copyThenDelete();
														});
												});
										}
										return copyThenDelete();
									});
								}
							);
						})
						.then(noop, (err) => {
							free();
							finish(isNotFound(err) ? 'ENOENT' : err);
						});
				});
			});
		};

		return store;
	}

	// Directory name for a store: opt.file made safe as a single path segment.
	Store.dir = function (file) {
		// safe: anchored single dot, O(1)
		return encodeURIComponent(file || 'radata')
			.replace(/^\./, '%2E')
			.replace(/\.$/, '%2E');
	};
	if (typeof window !== 'undefined') {
		(Store.window = window).Ropfs = Store;
	} else {
		try {
			module.exports = Store;
		} catch (e) {} // a <script> has no `module`
	}

	try {
		const Gun = (Store.window && Store.window.Gun) || require('../gun');
		Gun.on('create', function (root) {
			this.to.next(root);
			if (root.opt.opfs === false || (!Store.window && !root.opt.opfs)) {
				return;
			}
			root.opt.store = root.opt.store || Store(root.opt);
		});
	} catch (e) {} // without GUN the store can still be used on its own
})();
