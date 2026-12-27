// gun/lib/env.js — Environment & path normalization (Node only).
//
// Core infrastructure required by lib/server.js, lib/service.js,
// lib/shunt.js, lib/wire.js, lib/rfs.js, lib/rs3.js, lib/serve.js,
// lib/fence.js, lib/exit.js, lib/email.js and the stats/multicast plugins.
// Resolves where a Gun app lives — the gun install root (`gun`), the
// application root (`app`, from NODE_ENTRY/BASE or a package.json walk-up),
// the process entry (`entry`) — discovers HTTPS cert/key (~/.pki,
// <app>/.pki, walk-up) and manages the admin pass file (~/.pass, migrating
// legacy ~/pass / ~/.pki/.pass). Exports a Proxy over process.env plus
// computed accessors: env.app/gun/entry, env.find(name, dirs),
// env.pass(got?, cb?), env.copy(), env.is(...), env.live, env.pki/cert/key.
// Also rewrites cached paths on `shunt` (app move).

let own;
const raw = process.env || {};
const fs = require('fs');
const path = require('path');
const hasOwn = Object.prototype.hasOwnProperty;
const objectProto = Object.prototype;
const sep = path.sep;
const modulesDir = sep + 'node_modules' + sep;
// Safe nested property read: is(obj, 'a', 'b') is obj.a.b, or undefined when a step is missing.
// Inherited properties count, except those that come from Object.prototype.
function is(value, key) {
	for (var i = 1, proto; i < arguments.length; i++) {
		if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
			return;
		}
		key = arguments[i];
		if (!hasOwn.call(value, key)) {
			proto = Object.getPrototypeOf(value);
			while (proto && proto !== objectProto && !hasOwn.call(proto, key)) {
				proto = Object.getPrototypeOf(proto);
			}
			if (!proto || proto === objectProto) {
				return;
			}
		}
		value = value[key];
	}
	return value;
}
// Read one own variable of process.env (never an inherited property).
function get(key) {
	return hasOwn.call(raw, key) ? raw[key] : undefined;
}
// Snapshot of process.env, with any objects passed as arguments merged over it.
function copy() {
	const out = Object.assign(Object.create(null), raw);
	let i;
	for (i = 0; i < arguments.length; i++) {
		if (arguments[i]) {
			Object.assign(out, arguments[i]);
		}
	}
	return out;
}

// Absolute path with symlinks resolved. When the path does not exist yet, its nearest
// existing ancestor is resolved and the missing tail is appended.
function real(target) {
	target = path.resolve(target);
	try {
		return fs.realpathSync(target);
	} catch (error) {}
	const tail = [];
	let current = target;
	let previous;
	while (current && current !== previous) {
		tail.unshift(path.basename(current));
		previous = current;
		current = path.dirname(current);
		try {
			return path.join(fs.realpathSync(current), tail.join(sep));
		} catch (innerError) {}
	}
	return target;
}
// True when path `child` is `parent` itself or lies below it.
function into(parent, child) {
	return child === parent || child.indexOf(parent === sep ? sep : parent + sep) === 0;
}
// True when `file` exists and is a regular file (or a directory, when `wantDir` is set).
function have(file, wantDir) {
	try {
		const stat = fs.statSync(file);
		return !!(stat && (wantDir ? stat.isDirectory() : stat.isFile()));
	} catch (error) {
		return false;
	}
}
// Walk up from `dir` to the nearest folder that has a package.json; '' when there is none.
// The walk stays inside `stopDir` (when given), never enters a node_modules folder, and does not
// climb into `home` unless it started there.
function pack(dir, stopDir, home) {
	let current = dir;
	let previous;
	while (current && current !== previous) {
		if (stopDir && !into(stopDir, current)) {
			break;
		}
		if ((current + sep).indexOf(modulesDir) >= 0) {
			break;
		}
		if (!stopDir && home && current === home && dir !== home) {
			break;
		}
		if (have(path.join(current, 'package.json'))) {
			return current;
		}
		previous = current;
		current = path.dirname(current);
	}
	return '';
}
// Rewrite path `value` from below `from` to below `to`; paths outside `from` are unchanged.
function swap(value, from, to) {
	if (!value || !from || !to) {
		return value || '';
	}
	if (value === from) {
		return to;
	}
	const prefix = from === sep ? sep : from + sep;
	if (value.indexOf(prefix) === 0) {
		return (to === sep ? sep : to + sep) + value.slice(prefix.length);
	}
	return value;
}

const gun = real(path.join(__dirname, '..'));
const cwd = real(process.cwd());
let entry = '';
let app = '';
// Work out `entry` (script that started the process) and `app` (root folder of the application).
(function ENV() {
	// Fill in HOME where the platform does not set it.
	if (!get('HOME')) {
		try {
			raw.HOME = require('os').homedir();
		} catch (error) {}
	}
	if (!get('HOME')) {
		const match = /^(\/(?:home|Users)\/[^/]+)/.exec(process.cwd());
		raw.HOME = get('USERPROFILE') || (match && match[1]) || process.cwd();
	}
	const home = get('HOME') ? real(get('HOME')) : '';
	// When gun is installed as a dependency, hostDir is the folder that holds its node_modules.
	const modulesAt = gun.indexOf(modulesDir);
	const hostDir = modulesAt > 0 ? real(gun.slice(0, modulesAt)) : '';
	const mainFile = require.main && require.main.filename ? real(require.main.filename) : '';
	if (get('NODE_ENTRY')) {
		entry = real(get('NODE_ENTRY'));
	} else if (
		mainFile &&
		(mainFile === path.join(gun, 'examples', 'http.js') ||
			(!into(gun, mainFile) && (path.dirname(mainFile) + sep).indexOf(modulesDir) < 0))
	) {
		entry = mainFile;
	}
	if (get('BASE') && path.isAbsolute(get('BASE')) && have(get('BASE'), 1)) {
		app = real(get('BASE'));
	} else if (entry) {
		if (into(gun, entry)) {
			app = hostDir ? (have(path.join(hostDir, 'package.json')) || into(hostDir, cwd) ? hostDir : cwd) : gun;
		} else {
			const entryDir = path.dirname(entry);
			const stopDir = hostDir && into(hostDir, entryDir) ? hostDir : '';
			const packageDir = pack(entryDir, stopDir, home);
			app = packageDir || (stopDir ? hostDir : entryDir);
		}
	} else if (hostDir) {
		app = have(path.join(hostDir, 'package.json')) || into(hostDir, cwd) ? hostDir : cwd;
	} else {
		app = gun;
	}
})();

own = Object.assign(Object.create(null), { app, gun, entry, find, pass, copy, is });

// Default HTTPS_KEY / HTTPS_CERT: look in the app, then in HOME, then in each folder above the app;
// in every place `.pki/` is tried before the folder itself. '' when nothing is found.
(function CERT() {
	const rawHome = get('HOME') || '';
	const home = rawHome ? real(rawHome) : '';
	const searchDirs = [];
	if (own.app && own.app !== home && own.app !== rawHome) {
		searchDirs.push(path.join(own.app, '.pki'), own.app);
	}
	if (rawHome) {
		searchDirs.push(path.join(rawHome, '.pki'), rawHome);
	}
	let dir = path.dirname(own.app || cwd);
	let previous;
	while (dir && dir !== previous) {
		if (dir !== home && dir !== rawHome) {
			searchDirs.push(path.join(dir, '.pki'), dir);
		}
		previous = dir;
		dir = path.dirname(dir);
	}
	if (!get('HTTPS_KEY')) {
		raw.HTTPS_KEY = find('key.pem', searchDirs);
	}
	if (!get('HTTPS_CERT')) {
		raw.HTTPS_CERT = find('cert.pem', searchDirs);
	}
})();

// First existing file called `name` in `dirs` (default: app, gun, gun/examples); '' when missing.
function find(name, dirs) {
	if (!name) {
		return '';
	}
	const list =
		dirs ||
		(own.app !== own.gun
			? [own.app, own.gun, path.join(own.gun, 'examples')]
			: [own.gun, path.join(own.gun, 'examples')]);
	let i;
	for (i = 0; i < list.length; i++) {
		if (!list[i]) {
			continue;
		}
		const file = path.join(list[i], name);
		if (have(file)) {
			return file;
		}
	}
	return '';
}

// Admin password check.
//   pass()                 returns the path of the password file
//   pass(given)            returns true when `given` matches the stored password
//   pass(given, callback)  same check without blocking; calls callback(matches, blocked)
// `req` is the HTTP request or WebSocket that the password came with. Guesses are limited per client, see
// lib/attempts.js; `blocked` is true when this client has to wait.
function pass(given, callback, req) {
	const passFile = pass.look();
	if (!arguments.length) {
		return passFile;
	}
	given = typeof given === 'string' ? given.trim() : '';
	// No admin password set (the usual case): fail fast without reading the disk.
	if (!given || pass.none) {
		return callback ? callback(false) : false;
	}
	const attempts = require('./attempts')(req);
	// Comparing digests gives timingSafeEqual the equal lengths it needs.
	function matches(stored) {
		stored = typeof stored === 'string' ? stored.trim() : '';
		if (!stored || attempts.blocked()) {
			return false;
		}
		const crypto = require('crypto');
		const same = crypto.timingSafeEqual(
			crypto.createHash('sha256').update(given).digest(),
			crypto.createHash('sha256').update(stored).digest()
		);
		if (same) {
			attempts.right();
		} else {
			attempts.wrong(given);
		}
		return same;
	}
	if (callback) {
		return fs.readFile(passFile, 'utf8', (error, data) => {
			if (error) {
				pass.gone(error);
			}
			const same = !error && matches(data);
			callback(same, !same && attempts.blocked());
		});
	}
	try {
		return matches('' + fs.readFileSync(passFile));
	} catch (error) {
		pass.gone(error);
		return false;
	}
}
// Path of the password file: $PASS or ~/.pass. Migrates a legacy ~/pass or ~/.pki/.pass.
pass.look = function () {
	// Only touches the disk when the path changes, otherwise the cached state is trusted.
	const home = get('HOME') || '';
	const wanted = get('PASS') || path.join(home, '.pass');
	let passFile = wanted;
	if (wanted === pass.wanted) {
		return pass.file;
	}
	if (!get('PASS') && home && !have(passFile)) {
		const legacyFile = have(path.join(home, 'pass'))
			? path.join(home, 'pass')
			: have(path.join(home, '.pki', '.pass'))
				? path.join(home, '.pki', '.pass')
				: '';
		// link() never overwrites an existing ~/.pass. Symlinks are left where they are.
		if (legacyFile) {
			try {
				if (fs.lstatSync(legacyFile).isFile()) {
					fs.linkSync(legacyFile, passFile);
					fs.unlinkSync(legacyFile);
					fs.chmodSync(passFile, 0o600);
				}
			} catch (error) {} // then it is used where it is
			if (!have(passFile)) {
				passFile = legacyFile;
			}
		}
	}
	pass.wanted = wanted;
	pass.file = passFile;
	pass.none = !have(passFile);
	return passFile;
};
// Remember that the password file is missing, so later checks skip the disk.
pass.gone = function (error) {
	if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
		pass.none = true;
	}
};
// Drop the state that `look` caches. lib/service.js polls for a password file while there is none,
// and calls this when it appears.
pass.reset = function () {
	pass.wanted = '';
	return pass.look();
};

// The app folder moved (see lib/shunt.js): rewrite every cached path from info.from to info.to.
// info.entry / info.app / info.gun give explicit new paths.
function move(info) {
	if (!info || !info.to) {
		return;
	}
	const from = info.from ? real(info.from) : '';
	const to = real(info.to);
	const newEntry = info.entry ? real(info.entry) : from ? swap(own.entry, from, to) : '';
	const newApp = info.app ? real(info.app) : from ? swap(own.app, from, to) : '';
	const newGun = info.gun ? real(info.gun) : from ? swap(own.gun, from, to) : '';
	if (newEntry) {
		own.entry = newEntry;
		raw.NODE_ENTRY = newEntry;
	}
	if (newApp) {
		own.app = newApp;
		raw.BASE = newApp;
	}
	if (newGun) {
		own.gun = newGun;
	}
	const httpsKey = get('HTTPS_KEY');
	const httpsCert = get('HTTPS_CERT');
	if (from && httpsKey) {
		raw.HTTPS_KEY = swap(httpsKey, from, to);
	}
	if (from && httpsCert) {
		raw.HTTPS_CERT = swap(httpsCert, from, to);
	}
}
// 'shunt' is emitted in this process, or arrives as an IPC message from the parent process.
if (process && process.on) {
	process.on('shunt', move);
	process.on('message', (msg) => {
		if (msg && msg.shunt) {
			process.emit('shunt', msg.shunt);
		}
	});
}

// Reads look at the computed values first, then process.env. Writes go to process.env.
module.exports =
	typeof Proxy === 'function'
		? new Proxy(raw, {
				get: function (target, key) {
					if (key === 'live') {
						return get('NODE_RETRY') === '1';
					}
					if (key === 'pki') {
						return path.join(get('HOME') || '', '.pki');
					}
					if (key === 'cert') {
						return get('HTTPS_CERT') || path.join(get('HOME') || '', '.pki', 'cert.pem');
					}
					if (key === 'key') {
						return get('HTTPS_KEY') || path.join(get('HOME') || '', '.pki', 'key.pem');
					}
					return key in own ? own[key] : get(key);
				},
				set: function (target, key, value) {
					target[key] = value;
					return true;
				}
			})
		: Object.assign(Object.create(null), raw, own);
