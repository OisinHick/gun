// gun/lib/cdn/auth.js: admin password check for the file server (lib/serve.js).
//
// The password (see env.pass in lib/env.js) comes as `Authorization: Bearer`, `Authorization: Basic`
// or `X-Pass`. A `?pass` parameter without a value asks the browser for its login window.
const auth = (module.exports = Object.create(null));
const env = require('../env');
const is = env.is;
const safe = require('./safe');
const send = require('./send');

// Decide on a request that needs a check, then continue with next(ctx) or answer with an error.
// `denied` means that the rules hide the file, so only an admin may have it. The context `ctx` has
// no prototype properties, so plain reads of it are safe.
auth.gate = function (ctx, denied, next) {
	const req = ctx.req;
	const res = ctx.res;
	if (denied) {
		const inside = safe.into(ctx.at, ctx.file);
		if (ctx.sudo || ctx.seen || !auth.key(req)) {
			return auth.fail(req, res, inside);
		}
		return auth.ok(req, (valid, blocked) => {
			if (blocked) {
				return auth.wait(res);
			}
			if (!valid) {
				return auth.fail(req, res, inside);
			}
			ctx.sudo = true;
			ctx.raw = true;
			ctx.seen = 1;
			next(ctx);
		});
	}
	return auth.ok(req, (valid, blocked) => {
		ctx.raw = false;
		ctx.seen = 1;
		if (valid) {
			ctx.sudo = valid;
			return next(ctx);
		}
		if (auth.ask(req)) {
			return blocked ? auth.wait(res) : send.fail(res, 401);
		}
		ctx.sudo = false;
		next(ctx);
	});
};
// Calls callback(valid, blocked): does the request carry the admin password, and did this client try too
// many wrong ones?
auth.ok = function (req, callback) {
	env.pass(auth.key(req), callback, req);
};
auth.wait = function (res) {
	return send.fail(res, 429, { 'Retry-After': '900' });
};
// 401 invites the browser to log in, but only for paths inside the served folder.
auth.fail = function (req, res, inside) {
	return send.fail(res, inside && (auth.ask(req) || auth.basic(req)) ? 401 : 403);
};
// The password a request carries, or ''. For Basic, the user name is used when the password is empty.
auth.key = function (req) {
	const header = is(req, 'headers', 'authorization');
	let credentials;
	if (typeof header === 'string') {
		if (header.length > 4096) {
			return '';
		}
		let charCode = header.charCodeAt(6);
		// 32 and 9 are space and tab.
		if ((charCode === 32 || charCode === 9) && header.slice(0, 6).toLowerCase() === 'bearer') {
			return header.slice(7).trim();
		}
		charCode = header.charCodeAt(5);
		if ((charCode === 32 || charCode === 9) && header.slice(0, 5).toLowerCase() === 'basic') {
			credentials = header.slice(6).trim();
			if (!credentials) {
				return '';
			}
			try {
				credentials = Buffer.from(credentials, 'base64').toString('utf8');
			} catch (error) {
				return '';
			}
			const colonAt = credentials.indexOf(':');
			return (
				colonAt >= 0 ? credentials.slice(colonAt + 1) || credentials.slice(0, colonAt) : credentials
			).trim();
		}
	}
	const passHeader = is(req, 'headers', 'x-pass');
	return typeof passHeader === 'string' && passHeader.length <= 4096 ? passHeader.trim() : '';
};
// Does the request use Basic login?
auth.basic = function (req) {
	const header = is(req, 'headers', 'authorization');
	if (typeof header !== 'string' || header.length > 4096) {
		return false;
	}
	const charCode = header.charCodeAt(5);
	return (charCode === 32 || charCode === 9) && header.slice(0, 5).toLowerCase() === 'basic';
};
// Does the URL have a bare `pass` parameter?
auth.ask = function (req) {
	const url = is(req, 'url');
	let queryAt;
	let paramAt;
	if (typeof url !== 'string' || (queryAt = url.indexOf('?')) < 0) {
		return false;
	}
	if (url.length - queryAt > 4096) {
		return false;
	}
	paramAt = queryAt;
	while (paramAt >= 0) {
		const nameEnd = paramAt + 5;
		if (
			(url.length === nameEnd || url[nameEnd] === '&') &&
			url.slice(paramAt + 1, nameEnd).toLowerCase() === 'pass'
		) {
			return true;
		}
		paramAt = url.indexOf('&', paramAt + 1);
	}
	return false;
};
