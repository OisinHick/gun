// gun/lib/cdn/js.js: serves gun.js from memory for lib/serve.js.
//
// The file is kept in serve.js (the property) and never read again until the gun folder moves.
const crypto = require('crypto');
const fs = require('fs');
const joinPath = require('path').join;
const is = require('../env').is;
const auth = require('./auth');
const etag = require('./etag');
const send = require('./send');

const gunJs = (module.exports = Object.assign(Object.create(null), {
	wait: null,
	buf: null,
	head: null,
	tag: ''
}));
// Answer a request for gun.js. An admin gets the file from disk, uncached.
gunJs.get = function (serve, root, repo, res, req) {
	if (auth.key(req) || auth.ask(req)) {
		auth.ok(req, (valid, blocked) => {
			if (valid) {
				const gunRoot = root();
				const ctx = send.ctx(
					gunRoot,
					req,
					res,
					joinPath(gunRoot.base, 'gun.js'),
					'/gun.js',
					repo.get(),
					false
				);
				ctx.sudo = true;
				ctx.seen = 1;
				return send.file(ctx);
			}
			if (auth.ask(req)) {
				return blocked ? auth.wait(res) : send.fail(res, 401);
			}
			if (serve.js) {
				gunJs.put(res, req, serve.js);
				return;
			}
			gunJs.load(serve, root, res, req);
		});
		return true;
	}
	if (serve.js) {
		gunJs.put(res, req, serve.js);
		return true;
	}
	gunJs.load(serve, root, res, req);
	return true;
};
// Read gun.js once; requests that arrive meanwhile wait for the same read.
gunJs.load = function (serve, root, res, req) {
	if (gunJs.wait) {
		gunJs.wait.push([res, req]);
		return;
	}
	gunJs.wait = [[res, req]];
	fs.readFile(joinPath(root().base, 'gun.js'), (err, data) => {
		const waiting = gunJs.wait;
		gunJs.wait = null;
		if (!err) {
			serve.js = data;
		}
		for (let i = 0; i < waiting.length; i++) {
			if (err) {
				send.fail(waiting[i][0], 404);
			} else {
				gunJs.put(waiting[i][0], waiting[i][1], data);
			}
		}
	});
};
// Send the cached file, or 304 when the client has it already.
gunJs.put = function (res, req, buf) {
	if (gunJs.buf !== buf) {
		gunJs.buf = buf;
		gunJs.tag =
			'W/"' +
			buf.length.toString(16) +
			'-' +
			crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12) +
			'"';
		gunJs.head = {
			'Content-Type': 'text/javascript; charset=utf-8',
			'X-Content-Type-Options': 'nosniff',
			'Access-Control-Allow-Origin': '*',
			ETag: gunJs.tag,
			'Content-Length': buf.length
		};
	}
	const ifNoneMatch = is(req, 'headers', 'if-none-match');
	if (ifNoneMatch && etag.hit(ifNoneMatch, gunJs.tag)) {
		if (!res.headersSent && res.writeHead) {
			res.writeHead(304, { ETag: gunJs.tag, 'Access-Control-Allow-Origin': '*' });
		}
		return res.end();
	}
	if (!res.headersSent && res.writeHead) {
		res.writeHead(200, gunJs.head);
	}
	if (is(req, 'method') === 'HEAD') {
		res.end();
	} else {
		res.end(buf);
	}
};
