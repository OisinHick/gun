// gun/lib/rfs.js — RAD file-system store: the Node blob adapter under radisk.
//
// Radisk (lib/radisk.js) never touches the disk directly; it talks to a
// "store" with the blob interface {put(file, data, cb), get(file, cb),
// list(cb), del(file, cb), move(from, to, cb)}. This file implements that
// interface on Node `fs`: one flat directory (opt.file, default
// '<env.app>/radata' or './radata') holding one file per radisk chunk.
// File names are opaque to this layer (radisk picks/encodes them); rfs only
// guarantees they are safe and stay inside the directory.
//
// Loading: required by lib/server.js (so on by default in Node) and by many
// test/rad/* and test/bug/* files, some of which call the exported Store(opt)
// directly. The Gun.on('create') hook at the bottom sets root.opt.store =
// Store(opt) unless opt.rfs === false or opt.store is already set; in a
// browser (Gun.window) it only does so when opt.rfs === true, which is also the
// way to get files in Node with a global `window` (jsdom, Jest). That is not
// detected, because an Electron page with Node looks the same. lib/store.js
// later hands opt.store to Radisk.
// Exports: module.exports = Store, so callers such as
// test/rad/rad.js, test/rad/recover.js and test/rad/migrate.js can build a
// store explicitly with `require('../../lib/rfs')(opt)`.
//
// Durability design (why the write path is long):
//   put: write to a unique temp file (tag = seq + random), fsync it, rename
//        over the target, then fsync the directory (syncDir()). Readers thus
//        see either the old or the new file, never a partial one.
//   Temp files go NEXT TO radata/ ('<dir>-<file>-<tag>.tmp') unless the
//        name would exceed ~220 chars or a cross-device rename (EXDEV) has
//        been seen, after which `tmpInside` switches them inside radata/.
//   opt.fsync === false skips every fsync (plain writeFile); win32 skips
//        the directory fsync.
//   All put/del/move per file name go through lib/rfsmix.js `gate`, which
//        serializes and coalesces writes per key and serves in-flight
//        values to get() (gate.hit) before they reach disk.
// Gotchas: `Store` is a hoisted function declaration; instances are cached
// per opt.file in Store.stores, so a 2nd Store() with the same path returns
// the 1st (with its options) and logs a warning.
function Store(opt) {
	let syncState;
	let basePrefix;
	let basePath;
	let tmpInside;
	let autoDir;
	let env;
	opt = opt || {};
	opt.log = opt.log || console.log;
	const fs = opt.fs || require('fs');
	const path = require('path');
	const mix = require('./rfsmix');
	try {
		env = require('./env');
	} catch (e) {} // only needed for the default folder
	autoDir = !opt.file;
	let lastApp = (env && env.app) || '';
	opt.file = String(opt.file || (lastApp ? path.join(lastApp, 'radata') : 'radata'));
	// Legacy: keep using an existing ./radata rather than orphan it.
	if (autoDir && lastApp && !fs.existsSync(opt.file) && fs.existsSync('radata')) {
		opt.file = path.resolve('radata');
		autoDir = false;
	}

	const store = function Store() {};
	const stores = Store.stores || (Store.stores = Object.create(null));
	if (stores[opt.file]) {
		console.log('Warning: reusing same fs store and options as 1st.');
		return stores[opt.file];
	}
	stores[opt.file] = store;
	let seq = 0;
	const noop = function () {};
	basePath = path.resolve(opt.file);
	basePrefix = basePath === path.sep ? path.sep : basePath + path.sep;
	// While the directory is the default one, follow changes of env.app: point
	// the store at '<env.app>/radata' and create it if needed. Cheap when
	// nothing changed, as it runs on every operation.
	function rebindDir() {
		if (!autoDir || !env || !env.app || env.app === lastApp) {
			return;
		}
		lastApp = env.app;
		opt.file = path.join(lastApp, 'radata');
		basePath = path.resolve(opt.file);
		basePrefix = basePath === path.sep ? path.sep : basePath + path.sep;
		if (!fs.existsSync(opt.file)) {
			try {
				fs.mkdirSync(opt.file, { recursive: true });
			} catch (e) {
				try {
					fs.mkdirSync(opt.file);
				} catch (e2) {} // the first write reports it
			}
		}
	}
	// Full path for a chunk file name, or undefined if it is unsafe or outside the directory.
	function safePath(file) {
		rebindDir();
		if (!mix.safe(file)) {
			return;
		}
		const fullPath = path.resolve(basePath, file);
		if (fullPath.slice(0, basePrefix.length) !== basePrefix) {
			return;
		}
		return fullPath;
	}

	// Best-effort unlink; errors are ignored and callback() always runs.
	function removeFile(filePath, callback) {
		if (!fs.unlink) {
			return callback && callback();
		}
		try {
			fs.unlink(filePath, () => {
				if (callback) {
					callback();
				}
			});
		} catch (e) {
			if (callback) {
				callback();
			}
		}
	}

	// Write data to tmpPath and fsync it (unless opt.fsync === false), then
	// callback(err?). On any error the temp file is removed.
	function writeTemp(tmpPath, data, callback) {
		let closed;
		const buffer =
			typeof Buffer !== 'undefined' && Buffer.isBuffer(data) ? data : Buffer.from('' + data, 'utf8');
		if (opt.fsync === false || !fs.open || !fs.write || !fs.fsync || !fs.close) {
			return fs.writeFile(tmpPath, buffer, (err) => {
				if (err) {
					return removeFile(tmpPath, () => {
						callback(err);
					});
				}
				callback();
			});
		}
		let written = 0;
		function fail(fd, err) {
			fs.close(fd, () => {
				removeFile(tmpPath, () => {
					callback(err);
				});
			});
		}
		function close(fd, err) {
			if (err) {
				return fail(fd, err);
			}
			if (closed) {
				return;
			}
			closed = 1;
			fs.close(fd, (closeError) => {
				if (closeError) {
					return removeFile(tmpPath, () => {
						callback(closeError);
					});
				}
				callback();
			});
		}
		fs.open(tmpPath, 'w', (err, fd) => {
			if (err) {
				return removeFile(tmpPath, () => {
					callback(err);
				});
			}
			function step() {
				if (written >= buffer.length) {
					return fs.fsync(fd, (syncError) => {
						close(fd, syncError);
					});
				}
				fs.write(fd, buffer, written, buffer.length - written, null, (writeError, bytesWritten) => {
					if (writeError) {
						return fail(fd, writeError);
					}
					if (!bytesWritten) {
						return fail(fd, new Error('Short write on ' + tmpPath));
					}
					written += bytesWritten;
					step();
				});
			}
			step();
		});
	}

	syncState = { busy: false, wait: [] };
	// fsync the directory so renames and deletes survive a crash. Concurrent
	// callers share one fsync: those arriving during a run wait for the next.
	// Always calls callback() without an error, even if the fsync failed.
	function syncDir(callback) {
		let run;
		if (
			opt.fsync === false ||
			!fs.open ||
			!fs.fsync ||
			!fs.close ||
			(typeof process !== 'undefined' && process.platform === 'win32')
		) {
			return callback();
		}
		syncState.wait.push(callback);
		if (syncState.busy) {
			return;
		}
		syncState.busy = true;
		run = function () {
			const callbacks = syncState.wait;
			syncState.wait = [];
			function done() {
				// Decide on the next run first: if a callback throws, later writes must still be synced.
				syncState.busy = syncState.wait.length > 0;
				if (syncState.busy) {
					run();
				}
				for (let i = 0; i < callbacks.length; i++) {
					callbacks[i]();
				}
			}
			fs.open(basePath, 'r', (err, fd) => {
				if (err) {
					return done();
				}
				fs.fsync(fd, () => {
					fs.close(fd, done);
				});
			});
		};
		if (typeof setImmediate !== 'undefined') {
			setImmediate(run);
		} else {
			setTimeout(run, 0);
		}
	}

	// Raw put/delete of one file, serialized per file name by the gate.
	const gate = mix.gate((file, isDelete, data, done) => {
		const fullPath = safePath(file);
		if (!fullPath) {
			return done('Invalid file name!');
		}
		if (isDelete) {
			if (!fs.unlink) {
				return done(undefined, 1);
			}
			try {
				fs.unlink(fullPath, (err) => {
					if (err && err.code === 'ENOENT') {
						err = undefined;
					}
					if (!err) {
						return syncDir(() => {
							done(undefined, 1);
						});
					}
					done(err);
				});
			} catch (e) {
				done(e);
			}
			return;
		}
		const tag = (++seq).toString(36) + Math.random().toString(36).slice(2, 6);
		const nearTarget = tmpInside || path.basename(basePath).length + file.length > 220;
		const tmpPath = nearTarget
			? fullPath + '.' + tag + '.tmp'
			: path.join(path.dirname(basePath), path.basename(basePath) + '-' + file + '-' + tag + '.tmp');
		try {
			writeTemp(tmpPath, data, (err) => {
				if (err) {
					return done(err);
				}
				renameTemp(tmpPath, fullPath, tag, data, (moveError, ok) => {
					done(moveError, moveError ? undefined : ok || 1);
				});
			});
		} catch (e) {
			removeFile(tmpPath, () => {
				done(e);
			});
		}
	});

	// Files are stored as plain JSON text, without compression.
	store.put = function (file, data, callback) {
		callback = callback || noop;
		if (!safePath(file)) {
			return callback('Invalid file name!');
		}
		gate(file, false, data, callback);
	};
	// PERF: a read was once seen taking over 3 seconds.
	// callback(err, Buffer), or callback() if the file is missing. In-flight writes are answered with their value.
	store.get = function (file, callback) {
		callback = callback || noop;
		const fullPath = safePath(file);
		if (!fullPath) {
			return callback('Invalid file name!');
		}
		const inFlight = gate.hit(file);
		if (inFlight !== undefined) {
			callback(undefined, gate.del === inFlight ? undefined : inFlight);
			return;
		}
		try {
			fs.readFile(fullPath, (err, data) => {
				if (err) {
					const code = (err.code || '').toUpperCase();
					if (code === 'ENOENT' || code === 'EISDIR') {
						return callback();
					}
					opt.log('ERROR:', err);
				}
				callback(err, data);
			});
		} catch (e) {
			callback(e);
		}
	};

	if (!fs.existsSync(opt.file)) {
		try {
			fs.mkdirSync(opt.file, { recursive: true });
		} catch (e) {
			try {
				fs.mkdirSync(opt.file);
			} catch (e2) {} // the first write reports it
		}
	}

	// rename() cannot cross devices (EXDEV): write the data again to a temp file
	// beside the target and rename that. Sets tmpInside so later temp files are
	// created there directly.
	function copyAcrossDevices(from, to, tag, data, callback) {
		tmpInside = true;
		const nearPath = to + '.' + tag + '.tmp';
		writeTemp(nearPath, data, (err) => {
			if (err) {
				return removeFile(from, () => {
					callback(err);
				});
			}
			fs.rename(nearPath, to, (renameError) => {
				if (renameError) {
					return removeFile(nearPath, () => {
						removeFile(from, () => {
							callback(renameError);
						});
					});
				}
				removeFile(from, () => {
					syncDir(callback);
				});
			});
		});
	}

	// Move a finished temp file over its target, then sync the directory.
	function renameTemp(from, to, tag, data, callback) {
		fs.rename(from, to, (err) => {
			if (!err) {
				return syncDir(callback);
			}
			if (err.code === 'EXDEV' && from.slice(0, basePrefix.length) !== basePrefix) {
				return copyAcrossDevices(from, to, tag, data, callback);
			}
			removeFile(from, () => {
				callback(err);
			});
		});
	}

	// Synchronously calls callback(name) per chunk file (no dot files, temp files, links or directories), then
	// callback(). When the folder cannot be read it calls callback(undefined, error) instead: radisk would take
	// an empty list for an empty store, and start a new directory without the existing files.
	store.list = function (callback) {
		rebindDir();
		let files;
		try {
			files = fs.readdirSync(basePath);
		} catch (e) {
			if (e.code !== 'ENOENT') {
				callback(undefined, e);
				return;
			}
			files = [];
		}
		files.forEach((file) => {
			if (!file || file[0] === '.' || file.slice(-4) === '.tmp') {
				return;
			}
			try {
				const stat = (fs.lstatSync ? fs.lstatSync : fs.statSync)(path.join(basePath, file));
				if (!stat || (stat.isSymbolicLink && stat.isSymbolicLink()) || stat.isDirectory()) {
					return;
				}
			} catch (e) {
				return; // deleted meanwhile
			}
			callback(file);
		});
		callback();
	};
	store.del = function (file, callback) {
		callback = callback || noop;
		if (!safePath(file)) {
			return callback('Invalid file name!');
		}
		gate(file, true, undefined, callback);
	};
	// Rename a chunk without overwriting: link() fails if the target exists,
	// unlike rename(). File systems without hard links fall back to an existence
	// check plus rename.
	store.move = function (from, to, callback) {
		callback = callback || noop;
		const fromPath = safePath(from);
		const toPath = safePath(to);
		if (!fromPath || !toPath || fromPath === toPath) {
			return callback('Invalid file name!');
		}
		if (!fs.link) {
			return callback('Unsupported');
		}
		gate.lock(from, to, (release) => {
			const source = safePath(from);
			const target = safePath(to);
			function done(err) {
				if (!err) {
					gate.mv(from, to);
				}
				if (!err) {
					return syncDir(() => {
						release();
						callback();
					});
				}
				release();
				callback(err);
			}
			fs.link(source, target, (err) => {
				if (!err) {
					if (!fs.unlink) {
						return done();
					}
					return fs.unlink(source, (unlinkError) => {
						if (unlinkError && unlinkError.code !== 'ENOENT') {
							return done(unlinkError);
						}
						done();
					});
				}
				const noHardLinks = ['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV'];
				if (noHardLinks.indexOf(err.code) >= 0 && fs.rename) {
					if (fs.existsSync(target)) {
						release();
						return callback('EEXIST');
					}
					return fs.rename(source, target, done);
				}
				done(err);
			});
		});
	};

	return store;
}

const Gun = typeof window !== 'undefined' && window.Gun ? window.Gun : require('../gun');
Gun.on('create', function (root) {
	this.to.next(root);
	const opt = root.opt;
	if (opt.rfs === false) {
		return;
	}
	opt.store = opt.store || ((!Gun.window || opt.rfs === true) && Store(opt));
});

module.exports = Store;
