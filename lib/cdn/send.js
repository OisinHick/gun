// gun/lib/cdn/send.js: writes the responses of the file server: files, folder listings, redirects
// and errors.
//
// Most functions take one request context `ctx`, see Context at the end of this file.
let range;
const send = (module.exports = Object.create(null));
const fs = require('fs');
const path = require('path');
const sep = path.sep;
const noop = function () {};
const is = require('../env').is;
const constants = fs.constants || {};
const READ_ONLY = constants.O_RDONLY || 0;
const NO_FOLLOW = constants.O_NOFOLLOW || 0;
const safe = require('./safe');
const etag = require('./etag');
const mime = require('./mime');
const auth = require('./auth');
try {
	range = require('./range');
} catch (error) {}

// Answer to a CORS preflight request.
const PREFLIGHT_HEAD = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
	'Access-Control-Allow-Headers': 'Authorization, X-Pass, Content-Type, Range, If-None-Match',
	'Access-Control-Max-Age': '86400',
	'Content-Length': 0
};
send.err = Object.assign(Object.create(null), {
	401: errorHead({ 'WWW-Authenticate': 'Basic realm="GUN"', 'Cache-Control': 'no-store' }),
	403: errorHead(),
	404: errorHead(),
	405: errorHead({ Allow: 'GET, HEAD' }),
	500: errorHead()
});
send.txt = Object.assign(Object.create(null), { 401: '401', 403: '403', 404: '404', 405: '405', 500: '500' });
// Create a request context.
send.ctx = function (folder, req, res, file, uri, rule, logTiming) {
	return new Context(folder, req, res, file, uri, rule, logTiming);
};
send.cors = function (res) {
	if (res && !res.headersSent && res.setHeader) {
		res.setHeader('Access-Control-Allow-Origin', '*');
	}
};
// Answer an OPTIONS request.
send.pre = function (res) {
	if (!res || res.writableEnded || res.finished) {
		return;
	}
	if (!res.headersSent && res.writeHead) {
		res.writeHead(204, PREFLIGHT_HEAD);
	}
	res.end();
};
// File system error -> HTTP status.
send.code = function (err) {
	const errorCode = err && err.code;
	if (errorCode === 'ENOENT' || errorCode === 'ENOTDIR' || errorCode === 'EISDIR') {
		return 404;
	}
	return errorCode === 'EACCES' || errorCode === 'EPERM' || errorCode === 'ELOOP' ? 403 : 500;
};
// Send an error; the body is just the status code.
send.fail = function (res, code, extraHeaders) {
	if (!res || res.writableEnded || res.finished) {
		return;
	}
	if (!res.headersSent && res.writeHead) {
		res.writeHead(code, (!extraHeaders && send.err[code]) || errorHead(extraHeaders));
	}
	res.end(send.txt[code] || '' + code);
};
// Redirect, only to a path on this server: anything else becomes '/'.
send.go = function (res, url, sudo) {
	if (!res || res.writableEnded || res.finished) {
		return;
	}
	let target = ('' + (url || '/')).replace(/[^\x20-\x7e]/g, '');
	if (target[0] !== '/' || target[1] === '/' || target[1] === '\\') {
		target = '/';
	}
	const head = { Location: target, 'Access-Control-Allow-Origin': '*', 'Content-Length': 0 };
	if (sudo) {
		head['Cache-Control'] = 'no-store';
	}
	if (!res.headersSent && res.writeHead) {
		res.writeHead(302, head);
	}
	res.end();
};
// Serve ctx.file. When it does not exist, ctx.miss(ctx) decides what to do instead.
send.file = function (ctx) {
	const folder = ctx.at;
	if (ctx.file === folder.base && ctx.miss) {
		return ctx.miss(ctx);
	}
	// A file directly in the folder can be opened without resolving its path: only the file itself
	// could be a symlink, and NO_FOLLOW refuses those. They, and deeper paths, take the slower way.
	if (NO_FOLLOW && ctx.file.slice(folder.pre.length).indexOf(sep) < 0) {
		return fs.open(ctx.file, READ_ONLY | NO_FOLLOW, (err, fd) => {
			if (err) {
				if (err.code === 'ELOOP') {
					return send.real(ctx);
				}
				if ((err.code === 'ENOENT' || err.code === 'ENOTDIR') && ctx.miss) {
					return ctx.miss(ctx);
				}
				return send.fail(ctx.res, send.code(err));
			}
			fs.fstat(fd, (err, info) => {
				if (err) {
					fs.close(fd, noop);
					return ctx.miss && (err.code === 'ENOENT' || err.code === 'ENOTDIR')
						? ctx.miss(ctx)
						: send.fail(ctx.res, send.code(err));
				}
				send.open(fd, ctx.file, info, ctx);
			});
		});
	}
	send.real(ctx);
};
// Serve ctx.file after resolving symlinks and checking where they lead.
send.real = function (ctx) {
	const folder = ctx.at;
	safe.real(folder, ctx.file, ctx.rule, ctx.sudo, (err, realFile, inside) => {
		if (err) {
			return ctx.miss && (err.code === 'ENOENT' || err.code === 'ENOTDIR')
				? ctx.miss(ctx)
				: send.fail(ctx.res, send.code(err));
		}
		if (!realFile) {
			if (!ctx.sudo && inside && auth.key(ctx.req)) {
				return auth.ok(ctx.req, (valid) => {
					if (!valid) {
						return auth.fail(ctx.req, ctx.res, inside);
					}
					ctx.sudo = true;
					ctx.raw = true;
					send.real(ctx);
				});
			}
			return auth.fail(ctx.req, ctx.res, inside);
		}
		fs.open(realFile, READ_ONLY | NO_FOLLOW, (err, fd) => {
			if (err) {
				return ctx.miss && (err.code === 'ENOENT' || err.code === 'ENOTDIR')
					? ctx.miss(ctx)
					: send.fail(ctx.res, send.code(err));
			}
			fs.fstat(fd, (err, info) => {
				if (err) {
					fs.close(fd, noop);
					return ctx.miss && (err.code === 'ENOENT' || err.code === 'ENOTDIR')
						? ctx.miss(ctx)
						: send.fail(ctx.res, send.code(err));
				}
				send.open(fd, realFile, info, ctx);
			});
		});
	});
};
// Send the opened file `fd` (always closed here or by the functions it is handed to).
send.open = function (fd, realFile, info, ctx) {
	const res = ctx.res;
	const req = ctx.req;
	if (info.isDirectory()) {
		fs.close(fd, noop);
		return ctx.miss ? ctx.miss(ctx, true) : send.fail(res, 404);
	}
	if (!info.isFile()) {
		fs.close(fd, noop);
		return send.fail(res, 404);
	}
	if (res.writableEnded || res.finished) {
		fs.close(fd, noop);
		return;
	}
	const startedAt = ctx.stat ? Date.now() : 0;
	const code = ctx.code || 200;
	// Hidden files shown to an admin are sent as text, so that the browser never runs them.
	const asText = ctx.raw || (ctx.sudo && ctx.at && ctx.rule && !safe.ok(ctx.at, realFile, ctx.rule, false));
	const head = {
		'Content-Type': asText ? 'text/plain; charset=utf-8' : mime.web(realFile),
		'X-Content-Type-Options': 'nosniff',
		'Access-Control-Allow-Origin': '*',
		'Content-Length': info.size
	};

	if (ctx.sudo) {
		head['Cache-Control'] = 'no-store';
	}
	if (!ctx.sudo && !ctx.code) {
		const tag = etag.make(info);
		const cacheControl = etag.rule(realFile);
		head.ETag = tag;
		if (cacheControl) {
			head['Cache-Control'] = cacheControl;
		}
		const ifNoneMatch = is(req, 'headers', 'if-none-match');
		if (typeof ifNoneMatch === 'string' && etag.hit(ifNoneMatch, tag)) {
			fs.close(fd, noop);
			const notModified = { ETag: tag, 'Access-Control-Allow-Origin': '*' };
			if (cacheControl) {
				notModified['Cache-Control'] = cacheControl;
			}
			if (!res.headersSent && res.writeHead) {
				res.writeHead(304, notModified);
			}
			return res.end();
		}
	}
	if (range) {
		head['Accept-Ranges'] = 'bytes';
	}
	if (ctx.stat && console.STAT) {
		console.STAT(startedAt, Date.now() - startedAt, 'serve file open');
	}
	if (!ctx.code && range && is(req, 'headers', 'range') && range(fd, info.size, head, ctx)) {
		return;
	}
	if (is(req, 'method') === 'HEAD' || info.size === 0) {
		fs.close(fd, noop);
		if (!res.headersSent && res.writeHead) {
			res.writeHead(code, head);
		}
		if (ctx.stat && console.STAT) {
			console.STAT(startedAt, Date.now() - startedAt, 'serve file end');
		}
		return res.end();
	}
	if (info.size <= 131072) {
		return send.read(fd, info.size, head, startedAt, ctx);
	}
	send.pipe(fd, head, startedAt, ctx);
};
// Small file: read it completely, then send it.
send.read = function (fd, size, head, startedAt, ctx) {
	let offset;
	let buffer;
	const res = ctx.res;
	buffer = Buffer.allocUnsafe(size);
	offset = 0;
	return more();

	function more() {
		if (res.writableEnded || res.finished) {
			fs.close(fd, noop);
			return;
		}
		fs.read(fd, buffer, offset, size - offset, offset, (err, bytesRead) => {
			if (err) {
				fs.close(fd, noop);
				return send.fail(res, send.code(err));
			}
			if (!bytesRead) {
				return end();
			}
			offset += bytesRead;
			if (offset < size) {
				return more();
			}
			end();
		});
	}
	function end() {
		fs.close(fd, noop);
		if (res.writableEnded || res.finished) {
			return;
		}
		// The file became shorter since its size was read.
		if (offset !== size) {
			head['Content-Length'] = offset;
		}
		if (!res.headersSent && res.writeHead) {
			res.writeHead(ctx.code || 200, head);
		}
		res.end(offset === size ? buffer : buffer.slice(0, offset));
		if (ctx.stat && console.STAT) {
			console.STAT(startedAt, Date.now() - startedAt, 'serve file end');
		}
	}
};
// Large file: stream it.
send.pipe = function (fd, head, startedAt, ctx) {
	let stream;
	let sent;
	const res = ctx.res;
	sent = false;
	stream = fs.createReadStream(null, { fd, start: 0, end: Infinity, encoding: null, highWaterMark: 262144 });
	if (res.on) {
		res.on('close', close);
	}
	if (res.on) {
		res.on('error', close);
	}
	if (!res.headersSent && res.writeHead) {
		sent = true;
		res.writeHead(ctx.code || 200, head);
	}
	stream.on('error', (err) => {
		free();
		if (sent || res.headersSent) {
			if (!res.writableEnded && !res.finished) {
				try {
					res.end();
				} catch (error) {}
			}
			return;
		}
		send.fail(res, send.code(err));
	});
	stream.on('end', () => {
		free();
		if (ctx.stat && console.STAT) {
			console.STAT(startedAt, Date.now() - startedAt, 'serve file end');
		}
	});
	stream.on('close', free);
	return stream.pipe(res);

	function close() {
		if (!stream.destroyed) {
			stream.destroy();
		}
	}
	function free() {
		if (res.removeListener) {
			res.removeListener('close', close);
		}
		if (res.removeListener) {
			res.removeListener('error', close);
		}
	}
};
// List a folder, after checking the password (if one was sent) and where its path leads.
send.dir = function (ctx) {
	const folder = ctx.at;
	if (!ctx.sudo && !ctx.seen && auth.key(ctx.req)) {
		ctx.seen = 1;
		return auth.ok(ctx.req, (valid) => {
			if (valid) {
				ctx.sudo = true;
			}
			send.dir(ctx);
		});
	}
	if (ctx.fast) {
		return send.list(ctx.file, ctx);
	}
	safe.real(folder, ctx.file, ctx.rule, ctx.sudo, (err, realDir, inside) => {
		if (err) {
			return send.fail(ctx.res, send.code(err));
		}
		if (!realDir) {
			if (!ctx.sudo && inside && auth.key(ctx.req)) {
				return auth.ok(ctx.req, (valid) => {
					if (!valid) {
						return auth.fail(ctx.req, ctx.res, inside);
					}
					ctx.sudo = true;
					send.dir(ctx);
				});
			}
			return auth.fail(ctx.req, ctx.res, inside);
		}
		send.list(realDir, ctx);
	});
};
const list = Object.create(null);
// Send the names in a folder, separated by commas and without the hidden ones.
send.list = function (realDir, ctx) {
	const headOnly = is(ctx, 'req', 'method') === 'HEAD';
	const relative = !ctx.sudo && ctx.rule && ctx.at ? ctx.rule.pre(ctx.at, realDir) : '';
	const head = {
		'Content-Type': 'text/plain; charset=utf-8',
		'X-Content-Type-Options': 'nosniff',
		'Access-Control-Allow-Origin': '*'
	};
	if (ctx.sudo) {
		head['Cache-Control'] = 'no-store';
	}
	if (typeof fs.opendir === 'function') {
		return list.open(realDir, head, headOnly, relative, ctx);
	}
	list.scan(realDir, head, headOnly, relative, ctx);
};
// Reads the folder bit by bit, so that huge folders do not block or fill memory.
list.open = function (realDir, head, headOnly, relative, ctx) {
	const res = ctx.res;
	fs.opendir(realDir, { bufferSize: 256 }, (err, dir) => {
		let count;
		let text;
		let first;
		let closed;
		let reading;
		let stopped;
		if (err) {
			return send.fail(res, send.code(err));
		}
		if (res.writableEnded || res.finished) {
			dir.close(noop);
			return;
		}
		if (!res.headersSent && res.writeHead) {
			res.writeHead(200, head);
		}
		if (headOnly) {
			dir.close(noop);
			return res.end();
		}
		stopped = false;
		reading = false;
		closed = false;
		first = true;
		text = '';
		count = 0;
		if (res.on) {
			res.on('close', stop);
		}
		if (res.on) {
			res.on('error', stop);
		}
		return next();

		// One entry was read. Writes in pieces and waits when the client is slow.
		function onEntry(err, entry) {
			reading = false;
			if (stopped) {
				return closeDir();
			}
			if (err) {
				stop();
				if (!res.writableEnded && !res.finished) {
					try {
						res.end();
					} catch (error) {}
				}
				return;
			}
			if (!entry) {
				stop();
				if (!res.writableEnded && !res.finished) {
					res.end(text);
				}
				return;
			}
			const name = entry.name;
			if (name && (ctx.sudo || !(ctx.rule && ctx.rule.item(name, relative)))) {
				text += (first ? '' : ',') + name;
				first = false;
			}
			if (++count < 128 && text.length < 32768) {
				return next();
			}
			count = 0;
			if (text) {
				const canContinue = res.write(text);
				text = '';
				if (!canContinue && res.once) {
					return res.once('drain', next);
				}
			}
			setImmediate(next);
		}
		function next() {
			if (stopped || res.writableEnded || res.finished) {
				return stop();
			}
			reading = true;
			dir.read(onEntry);
		}
		function stop() {
			if (stopped) {
				return;
			}
			stopped = true;
			if (res.removeListener) {
				res.removeListener('close', stop);
			}
			if (res.removeListener) {
				res.removeListener('error', stop);
			}
			if (res.removeListener) {
				res.removeListener('drain', next);
			}
			closeDir();
		}
		// A folder must not be closed while a read is under way.
		function closeDir() {
			if (!closed && !reading) {
				closed = true;
				try {
					dir.close(noop);
				} catch (error) {}
			}
		}
	});
};
// For old Node versions without fs.opendir.
list.scan = function (realDir, head, headOnly, relative, ctx) {
	const res = ctx.res;
	fs.readdir(realDir, (err, items) => {
		let stopped;
		let first;
		let index;
		if (err) {
			return send.fail(res, send.code(err));
		}
		if (res.writableEnded || res.finished) {
			return;
		}
		if (!res.headersSent && res.writeHead) {
			res.writeHead(200, head);
		}
		if (headOnly || !items.length) {
			return res.end();
		}
		index = 0;
		first = true;
		stopped = false;
		if (res.on) {
			res.on('close', stop);
		}
		if (res.on) {
			res.on('error', stop);
		}
		return step();

		function step() {
			if (stopped || res.writableEnded || res.finished) {
				return stop();
			}
			let text = '';
			let count = 0;
			while (index < items.length && count < 128 && text.length < 32768) {
				const name = items[index++];
				count++;
				if (!name || (!ctx.sudo && ctx.rule && ctx.rule.item(name, relative))) {
					continue;
				}
				text += (first ? '' : ',') + name;
				first = false;
			}
			if (index >= items.length) {
				stop();
				return res.end(text);
			}
			if (text && !res.write(text) && res.once) {
				return res.once('drain', step);
			}
			setImmediate(step);
		}
		function stop() {
			stopped = true;
			if (res.removeListener) {
				res.removeListener('close', stop);
			}
			if (res.removeListener) {
				res.removeListener('error', stop);
			}
			if (res.removeListener) {
				res.removeListener('drain', step);
			}
		}
	});
};

// State of one request. It has no prototype, so nothing can be injected through Object.prototype.
//   at: served folder {base, pre}     file: file to serve now      base: file first asked for
//   uri: path of the request          rule: ignore rules           sudo: password was valid
//   raw: send as plain text           seen: password was checked   stat: log timings
//   code: status, 0 means 200         fast: file is resolved       miss: called when file is missing
//   cur, up, hops, dead, wait, drop, time: used by the walk up in lib/serve.js
function Context(folder, req, res, file, uri, rule, logTiming) {
	this.at = folder;
	this.req = req;
	this.res = res;
	this.file = file;
	this.base = file;
	this.uri = uri;
	this.rule = rule;
	this.sudo = false;
	this.raw = false;
	this.seen = 0;
	this.stat = !!logTiming;
	this.code = 0;
	this.fast = false;
	this.miss = null;
	this.cur = '';
	this.up = '';
	this.hops = 0;
	this.dead = false;
	this.wait = null;
	this.drop = null;
	this.time = 0;
}
Context.prototype = Object.freeze(Object.create(null));

// Headers of an error response.
function errorHead(extraHeaders) {
	return Object.assign(
		{
			'Content-Type': 'text/plain; charset=utf-8',
			'X-Content-Type-Options': 'nosniff',
			'Access-Control-Allow-Origin': '*',
			'Content-Length': 3
		},
		extraHeaders || {}
	);
}
