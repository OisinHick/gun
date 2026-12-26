// gun/lib/serve.js: static file server for the relay, exported as GUN.serve.
//
//   serve(folder, options)        returns a handler (req, res, next) that serves a public folder
//   serve(req, res, next)         only serves GUN's own files and passes on everything else
// Attached: serve.gun, serve.fall, serve.tick, serve.js (cached gun.js), serve.ban (extra rules).
// The helpers are in lib/cdn/*: send, auth, safe, mime, js.
//
// Rules this file must keep (it aims to be a secure and fast production file server; for more, use
// a real CDN):
// - The public folder is served read-only, with real content types for web files and plain text for
//   others. Everything in it counts as public: app owners must encrypt what is private. The ignore
//   and ban lists are respected. (Serving only an allowed list of types would be possible, but is
//   already deprecated, and there is no API for it.)
// - It must not conflict with the WebSocket path, default /gun.
// - /gun.js serves a cached gun.js, and /gun/* serves files of the gun repo with the same rules, so
//   that sensitive files do not leak.
// - A path that ends in / may be answered with the file names in that folder. (To be decided:
//   whether banned names must be left out. They currently are.)
// - No other files or folders can be served.
// - Everything is streamed asynchronously, so that it never blocks the CPU thread.
// - For debugging, a request that securely provides the admin password may read hidden files, for
//   example to download the V8 log.

let walkUp;
let repoRules;
const fs = require('fs');
const os = require('os');
const path = require('path');
const joinPath = path.join;
const sep = path.sep;
const env = require('./env');
const is = env.is;
const ignore = require('./ignore');
const FROM_CDN = {};
const send = require('./cdn/send');
const auth = require('./cdn/auth');
const safe = require('./cdn/safe');
const mime = require('./cdn/mime');
const gunJs = require('./cdn/js');

// Handle one request for GUN's own files: /gun.js, /gun/*, and the functions in server.route.
// Returns true when it answered, else the result of next() (false without `next`).
// FROM_CDN as `next` means that a cdn() handler calls it with a `uri` that is already stripped.
// `uri` has a default value so that serve.length is 3: Express takes a function with 4 parameters for an
// error handler, and skipped `app.use(Gun.serve)`.
function serve(req, res, next, uri = '') {
	const fromCdn = next === FROM_CDN;
	const callNext = !fromCdn && typeof next === 'function' ? next : null;
	if (!fromCdn) {
		if (typeof req === 'string') {
			return cdn(req, res);
		}
		if (!req || !res) {
			return false;
		}
		if (is(req, 'headers', 'upgrade')) {
			return callNext ? callNext() : false;
		}
		if (!req.url) {
			if (!callNext) {
				if (req.method === 'OPTIONS') {
					send.pre(res);
					return true;
				}
				send.cors(res);
			}
			return callNext ? callNext() : false;
		}
		uri = safe.strip(req.url);
	}
	const isPreflight = !fromCdn && req.method === 'OPTIONS';
	const isRead = !req.method || req.method === 'GET' || req.method === 'HEAD';
	if ((isRead || isPreflight) && (uri === '/gun.js' || uri === 'gun.js' || uri.slice(-7) === '/gun.js')) {
		if (isPreflight) {
			send.pre(res);
			return true;
		}
		return gunJs.get(serve, root, repoRules, res, req);
	}
	const gunAt = isRead || isPreflight ? uri.indexOf('/gun/') : -1;
	if (gunAt >= 0) {
		if (isPreflight) {
			send.pre(res);
			return true;
		}
		const gunRoot = root();
		const appRoot = appBase();
		const subPath = uri.slice(gunAt + 5);
		let at = gunRoot;
		let isCrash;
		if (appRoot !== gunRoot) {
			// gun is embedded in an app (node_modules/gun): stats.* and .crash/* are in the app folder, not
			// in the gun package.
			if (subPath.indexOf('stats.') === 0) {
				at = appRoot;
			} else if (
				subPath.indexOf('.crash') === 0 &&
				(!subPath[6] || subPath[6] === '/' || subPath[6] === '%' || subPath[6] === '\\')
			) {
				at = appRoot;
				isCrash = 1;
			}
		}
		const file = safe.path(at, subPath, 1);
		if (!file) {
			send.fail(res, 403);
			return true;
		}
		if (appRoot !== gunRoot && at === appRoot) {
			const crashDir = joinPath(appRoot.base, '.crash');
			if (
				isCrash
					? file !== crashDir && file.indexOf(crashDir + sep) !== 0
					: path.dirname(file) !== appRoot.base || path.basename(file).indexOf('stats.') !== 0
			) {
				send.fail(res, 403);
				return true;
			}
		}
		serve.gun(send.ctx(at, req, res, file, uri, repoRules.get(), true));
		return true;
	}
	if (!fromCdn && !callNext && isPreflight) {
		send.pre(res);
		return true;
	}
	// A server can carry `route`, an object of functions named after the first path segment.
	const routes = is(req, 'socket', 'server', 'route');
	if (routes) {
		let segment = uri.slice(1);
		const slashAt = segment.indexOf('/');
		let handler;
		if (slashAt >= 0) {
			segment = segment.slice(0, slashAt);
		}
		const dotAt = segment.indexOf('.');
		if (dotAt >= 0) {
			segment = segment.slice(0, dotAt);
		}
		if (segment && typeof (handler = is(routes, segment)) === 'function') {
			send.cors(res);
			try {
				return handler.call(routes, req, res, callNext || serve);
			} catch (error) {
				console.log(req.url + ' crashed with ' + error);
				send.fail(res, 500);
				return true;
			}
		}
	}
	if (!fromCdn && !callNext) {
		send.cors(res);
	}
	return callNext ? callNext() : false;
}
// Serve a file of the gun repo or its folder listing. Also called again by auth.gate().
serve.gun = function (ctx) {
	const denied = !safe.ok(ctx.at, ctx.file, ctx.rule, ctx.sudo);
	if (denied || (!ctx.seen && !ctx.sudo && (auth.key(ctx.req) || auth.ask(ctx.req)))) {
		return auth.gate(ctx, denied, serve.gun);
	}
	ctx.seen = 1;
	if (ctx.uri.slice(-1) === '/') {
		return send.dir(ctx);
	}
	send.file(ctx);
};
module.exports = serve;

// Create the handler for a public folder. `opt` holds {ignore, ban}, or is itself a ban list.
function cdn(dir, opt) {
	tuneOnce();
	ruleFor.poll();
	const site = folderInfo(dir);
	const fixedRule = typeof is(opt, 'ignore') === 'string';
	const cached = Object.assign(Object.create(null), {
		site: site,
		rule: ruleFor(opt),
		app: env.app,
		gun: env.gun,
		ver: ruleFor.ver
	});
	return function (req, res, next) {
		if (!req || !res) {
			return false;
		}
		if (is(req, 'headers', 'upgrade')) {
			return typeof next === 'function' ? next() : false;
		}
		const method = req.method;
		if (method === 'OPTIONS') {
			send.pre(res);
			return true;
		}
		const uri = req.url ? safe.strip(req.url) : '';
		if (uri && serve(req, res, FROM_CDN, uri)) {
			return true;
		}
		if (method && method !== 'GET' && method !== 'HEAD') {
			send.fail(res, 405);
			return true;
		}
		const file = safe.path(site, uri, 1);
		if (!file) {
			send.fail(res, 403);
			return true;
		}
		// The app moved or its ignore file changed: compile the rules again.
		if (!fixedRule && (cached.app !== env.app || cached.gun !== env.gun || cached.ver !== ruleFor.ver)) {
			cached.app = env.app;
			cached.gun = env.gun;
			cached.ver = ruleFor.ver;
			cached.rule = ruleFor(opt);
		}
		cdn.go(send.ctx(site, req, res, file, uri, cached.rule, false));
		return true;
	};
}
// Serve one path of the public folder. For a folder, try its index.html first, then list it.
cdn.go = function (ctx) {
	const denied = !safe.ok(ctx.at, ctx.file, ctx.rule, ctx.sudo);
	if (denied || (!ctx.seen && !ctx.sudo && (auth.key(ctx.req) || auth.ask(ctx.req)))) {
		return auth.gate(ctx, denied, cdn.go);
	}
	if (ctx.base !== ctx.at.base && ctx.uri.slice(-1) === '/') {
		const indexFile = joinPath(ctx.base, 'index.html');
		if (!safe.ok(ctx.at, indexFile, ctx.rule, ctx.sudo)) {
			return cdn.dir(ctx);
		}
		ctx.file = indexFile;
		ctx.miss = cdn.dir;
		return send.file(ctx);
	}
	ctx.miss = cdn.miss;
	send.file(ctx);
};
// List a folder; when it does not exist, look for a page higher up.
cdn.dir = function (ctx) {
	safe.real(ctx.at, ctx.base, ctx.rule, ctx.sudo, (err, realFile, inside) => {
		if (err) {
			if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
				ctx.file = ctx.base;
				ctx.miss = null;
				return cdn.fall(ctx);
			}
			return send.fail(ctx.res, send.code(err));
		}
		if (!realFile) {
			if (!ctx.sudo && inside && auth.key(ctx.req)) {
				return auth.ok(ctx.req, (valid) => {
					if (!valid) {
						return auth.fail(ctx.req, ctx.res, inside);
					}
					ctx.file = ctx.base;
					ctx.sudo = true;
					ctx.raw = true;
					ctx.seen = 1;
					cdn.go(ctx);
				});
			}
			return auth.fail(ctx.req, ctx.res, inside);
		}
		fs.stat(realFile, (err, info) => {
			if (!err && info.isDirectory()) {
				ctx.file = realFile;
				ctx.fast = true;
				ctx.miss = null;
				return send.dir(ctx);
			}
			ctx.file = ctx.base;
			ctx.miss = null;
			cdn.fall(ctx);
		});
	});
};
// The file does not exist. A folder without a trailing / is redirected, a name without an extension
// is tried with .html, and then a page is looked for higher up.
cdn.miss = function (ctx, isDir) {
	if (!isDir && mime.ext(ctx.uri)) {
		return send.fail(ctx.res, 404);
	}
	if (isDir && ctx.base !== ctx.at.base) {
		return send.go(ctx.res, cdn.url(ctx.at, ctx.base, ctx.base, ctx.uri, is(ctx, 'req', 'url')), ctx.sudo);
	}
	if (!isDir && ctx.base !== ctx.at.base) {
		const htmlFile = ctx.base + '.html';
		if (safe.ok(ctx.at, htmlFile, ctx.rule, ctx.sudo)) {
			ctx.file = htmlFile;
			ctx.miss = cdn.fall;
			return send.file(ctx);
		}
	}
	cdn.fall(ctx);
};
// Start walking up from the missing path. In each folder a 404.html is served, or an index.html is
// redirected to, with the missing part in the hash so that a single page app can handle it.
cdn.fall = function (ctx) {
	const startDir = ctx.base === ctx.at.base ? ctx.at.base : path.dirname(ctx.base);
	if (!safe.into(ctx.at, startDir)) {
		return send.fail(ctx.res, 404);
	}
	ctx.cur = startDir;
	ctx.hops = 0;
	ctx.dead = false;
	ctx.wait = null;
	ctx.time = ctx.time || Date.now();
	ctx.drop = () => walkUp.drop(ctx);
	if (ctx.res && ctx.res.on) {
		ctx.res.on('close', ctx.drop);
		ctx.res.on('error', ctx.drop);
	}
	walkUp.step(ctx);
};
walkUp = Object.create(null);
// Total time budget (ms) of a walk, so that deep fake paths cannot hold sockets for long.
walkUp.max = 9999;
serve.fall = walkUp;
// Look in the current folder of the walk.
walkUp.step = function (ctx) {
	const res = ctx.res;
	const site = ctx.at;
	const current = ctx.cur;
	if (ctx.dead || !res || res.writableEnded || res.finished) {
		return walkUp.drop(ctx);
	}
	if (!safe.into(site, current)) {
		walkUp.free(ctx);
		return send.fail(res, 404);
	}
	const missPage = joinPath(current, '404.html');
	if (ctx.base === site.base && current === site.base) {
		walkUp.free(ctx);
		const indexFile = joinPath(current, 'index.html');
		if (!safe.ok(site, indexFile, ctx.rule, ctx.sudo)) {
			return walkUp.last(ctx);
		}
		ctx.file = indexFile;
		ctx.miss = walkUp.last;
		return send.file(ctx);
	}
	if (!safe.ok(site, missPage, ctx.rule, ctx.sudo)) {
		return walkUp.idx(ctx);
	}
	ctx.file = missPage;
	ctx.code = 404;
	ctx.miss = walkUp.idx;
	send.file(ctx);
};
// The top folder has no index.html: serve its 404.html, or a plain 404.
walkUp.last = function (ctx) {
	const missPage = joinPath(ctx.cur, '404.html');
	if (!safe.ok(ctx.at, missPage, ctx.rule, ctx.sudo)) {
		return send.fail(ctx.res, 404);
	}
	ctx.file = missPage;
	ctx.code = 404;
	ctx.miss = null;
	send.file(ctx);
};
// Redirect to the index.html of the current folder if it has one.
walkUp.idx = function (ctx) {
	if (ctx.dead) {
		return;
	}
	const site = ctx.at;
	const indexFile = joinPath(ctx.cur, 'index.html');
	if (!safe.ok(site, indexFile, ctx.rule, ctx.sudo)) {
		return walkUp.next(ctx);
	}
	safe.real(site, indexFile, ctx.rule, ctx.sudo, (err, realFile) => {
		if (ctx.dead) {
			return;
		}
		if (err || !realFile) {
			return walkUp.next(ctx);
		}
		fs.stat(realFile, (err, info) => {
			if (ctx.dead) {
				return;
			}
			if (err || !(info && info.isFile())) {
				return walkUp.next(ctx);
			}
			walkUp.free(ctx);
			send.go(ctx.res, cdn.url(site, ctx.cur, ctx.base, ctx.uri, is(ctx, 'req', 'url')), ctx.sudo);
		});
	});
};
// Go up one folder. The first steps are immediate, deeper ones wait longer and longer.
walkUp.next = function (ctx) {
	const res = ctx.res;
	const site = ctx.at;
	const current = ctx.cur;
	const parent = path.dirname(current);
	if (ctx.dead || !res || res.writableEnded || res.finished) {
		return walkUp.drop(ctx);
	}
	if (
		current === site.base ||
		!parent ||
		parent === current ||
		!safe.into(site, parent) ||
		Date.now() - ctx.time > walkUp.max
	) {
		walkUp.free(ctx);
		return send.fail(res, 404);
	}
	ctx.cur = parent;
	ctx.hops++;
	if (ctx.hops === 1) {
		return walkUp.step(ctx);
	}
	if (ctx.hops === 2) {
		return setImmediate(() => !ctx.dead && walkUp.step(ctx));
	}
	const delay = Math.min(500, (ctx.hops - 2) * (ctx.hops - 2));
	ctx.wait = setTimeout(() => {
		ctx.wait = null;
		if (!ctx.dead) {
			walkUp.step(ctx);
		}
	}, delay);
};
// The client is gone: end the walk.
walkUp.drop = function (ctx) {
	ctx.dead = true;
	walkUp.free(ctx);
};
// Release the timer and listeners of a walk.
walkUp.free = function (ctx) {
	if (ctx.wait) {
		clearTimeout(ctx.wait);
		ctx.wait = null;
	}
	if (ctx.res && ctx.res.removeListener && ctx.drop) {
		ctx.res.removeListener('close', ctx.drop);
		ctx.res.removeListener('error', ctx.drop);
	}
};
// Redirect target: the folder `dir`, the original query, and the rest of the path in the hash.
cdn.url = function (site, dir, file, uri, rawUrl) {
	const encodePath = (text) => text.split('/').map(encodeURIComponent).join('/');
	let relative = dir === site.base ? '' : dir.slice(site.pre.length);
	if (sep !== '/' && relative) {
		relative = relative.split(sep).join('/');
	}
	const location = relative ? '/' + encodePath(relative) + '/' : '/';
	let missingPart = file === dir ? '' : file.slice((dir === site.base ? site.pre : dir + sep).length);
	if (sep !== '/' && missingPart) {
		missingPart = missingPart.split(sep).join('/');
	}
	if (missingPart && uri.slice(-1) === '/') {
		missingPart += '/';
	}
	let query = '';
	let at;
	if (typeof rawUrl === 'string' && (at = rawUrl.indexOf('?')) >= 0) {
		query = rawUrl.slice(at);
		at = query.indexOf('#');
		if (at >= 0) {
			query = query.slice(0, at);
		}
		query = query.replace(/[\r\n]/g, '');
	}
	return location + query + (missingPart ? '#' + encodePath(missingPart) : '');
};

const gunFolder = { raw: '', box: null };
const appFolder = { raw: '', box: null };
// Folder info of the gun package. Drops the cached gun.js when the package moved.
function root() {
	const gunDir = env.gun || joinPath(__dirname, '..');
	if (gunFolder.raw !== gunDir || !gunFolder.box) {
		if (gunFolder.box) {
			serve.js = null;
			if (gunJs) {
				gunJs.buf = null;
			}
		}
		gunFolder.raw = gunDir;
		gunFolder.box = folderInfo(gunDir);
	}
	return gunFolder.box;
}
// Folder info of the app.
function appBase() {
	const gunBox = root();
	const appDir = env.app || gunBox.base;
	if (appDir === gunBox.base) {
		return gunBox;
	}
	if (appFolder.raw !== appDir || !appFolder.box) {
		appFolder.raw = appDir;
		appFolder.box = folderInfo(appDir);
	}
	return appFolder.box;
}
// {base, pre}: the real path of a folder, and that path with a trailing separator.
function folderInfo(dir) {
	let resolved = path.resolve(dir);
	try {
		resolved = fs.realpathSync(resolved);
	} catch (error) {}
	return { base: resolved, pre: resolved === sep ? sep : resolved + sep };
}
// Once the relay turns out to be restarted automatically, tune the OS (lib/service.js).
function tuneOnce() {
	if (tuneOnce.done || tuneOnce.timer) {
		return;
	}
	if (!env.live) {
		tuneOnce.timer = setTimeout(() => {
			tuneOnce.timer = 0;
			tuneOnce();
		}, 9999);
		tuneOnce.timer.unref();
		return;
	}
	tuneOnce.done = true;
	try {
		const service = require('./service');
		if (service && service.tune) {
			service.tune();
		}
	} catch (error) {}
}
// Compile the ignore rules: the .cdnignore file, env BAN, serve.ban and the `ban` option.
function ruleFor(opt) {
	const isOptions = !!(opt && typeof opt === 'object' && !Array.isArray(opt));
	const ignoreFile = isOptions ? is(opt, 'ignore') : undefined;
	const banList = isOptions ? is(opt, 'ban') : undefined;
	const file = typeof ignoreFile === 'string' ? ignoreFile : env.find('.cdnignore');
	const extra = [];
	const serverBan = is(serve, 'ban');
	if (typeof env.BAN === 'string' && env.BAN) {
		extra.push(env.BAN);
	}
	if (serverBan) {
		extra.push(serverBan);
	}
	if (banList) {
		extra.push(banList);
	} else if (opt && (!isOptions || (banList === undefined && ignoreFile === undefined))) {
		extra.push(opt);
	}
	return ignore.file(file ? [file] : [], extra.length ? extra : null);
}
// `ver` counts changes of the ignore file, `was` identifies the version seen last.
ruleFor.ver = 0;
ruleFor.was = null;
ruleFor.t = 0;
ruleFor.cpu = 0;
ruleFor.poll = function () {
	if (ruleFor.t) {
		return;
	}
	ruleFor.tick();
	ruleFor.t = setInterval(ruleFor.tick, ruleFor.tick.every);
	if (ruleFor.t.unref) {
		ruleFor.t.unref();
	}
};
// Check whether .cdnignore changed, unless the machine is busy.
ruleFor.tick = function (callback) {
	const cpuCount = ruleFor.cpu || (ruleFor.cpu = (os.cpus() || []).length || 1);
	if ((os.loadavg()[0] || 0) / cpuCount > ruleFor.tick.load) {
		return callback && callback();
	}
	const file = env.find('.cdnignore');
	if (!file) {
		if (ruleFor.was) {
			ruleFor.was = null;
			ruleFor.ver++;
		}
		return callback && callback();
	}
	fs.stat(file, (err, stat) => {
		const current =
			!err && stat
				? file + '|' + (+stat.mtimeMs || +stat.mtime || 0) + '|' + (+stat.size || 0) + '|' + stat.ino
				: '';
		if (ruleFor.was !== null && current !== ruleFor.was) {
			ruleFor.ver++;
		}
		ruleFor.was = current;
		if (callback) {
			callback();
		}
	});
};
ruleFor.tick.load = 0.8;
ruleFor.tick.every = 60000;
serve.tick = ruleFor.tick;
// Rules for the files of the gun repo, compiled again when anything they depend on changed.
repoRules = Object.assign(Object.create(null), {
	rule: null,
	env: undefined,
	ban: undefined,
	app: undefined,
	gun: undefined,
	ver: -1
});
repoRules.get = function () {
	ruleFor.poll();
	const serverBan = is(serve, 'ban');
	if (
		!repoRules.rule ||
		repoRules.env !== env.BAN ||
		repoRules.ban !== serverBan ||
		repoRules.app !== env.app ||
		repoRules.gun !== env.gun ||
		repoRules.ver !== ruleFor.ver
	) {
		repoRules.env = env.BAN;
		repoRules.ban = serverBan;
		repoRules.app = env.app;
		repoRules.gun = env.gun;
		repoRules.ver = ruleFor.ver;
		repoRules.rule = ruleFor();
	}
	return repoRules.rule;
};
