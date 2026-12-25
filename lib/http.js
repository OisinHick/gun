// gun/lib/http.js: HTTP request adapter for the deprecated lib/wsp.js. Needs `formidable`.
//
// Exports (req, res, next): parses the request into {url, method, headers, body} and calls
// next(msg, respond). respond(reply) writes reply.status, headers, chunk and body; respond() ends
// the response. It relies on Gun.obj and Gun.text, which current GUN no longer has.
const Gun = require('../gun');
const formidable = require('formidable');
const url = require('url');
module.exports = function (req, res, next) {
	let body;
	// Without `next`, nothing answers the request. TODO: end the response in that case.
	next = next || function () {};
	if (!req || !res) {
		return next();
	}
	if (!req.url) {
		return next();
	}
	if (!req.method) {
		return next();
	}
	const msg = {};
	msg.url = url.parse(req.url, true);
	msg.method = (req.method || '').toLowerCase();
	msg.headers = req.headers;
	const form = new formidable.IncomingForm();
	// Called once the form is parsed (or failed): hand the message on.
	const post = function (err, body) {
		if (body !== undefined) {
			msg.body = body;
		}
		next(msg, (reply) => {
			if (!res) {
				return;
			}
			if (!reply) {
				return res.end();
			}
			if (Gun.obj.has(reply, 'statusCode') || Gun.obj.has(reply, 'status')) {
				res.statusCode = reply.statusCode || reply.status;
			}
			if (reply.headers) {
				if (!(res.headersSent || res.headerSent || res._headerSent || res._headersSent)) {
					Gun.obj.map(reply.headers, (value, name) => {
						if (value !== 0 && !value) {
							return;
						}
						res.setHeader(name, value);
					});
				}
			}
			if (Gun.obj.has(reply, 'chunk') || Gun.obj.has(reply, 'write')) {
				res.write(Gun.text.ify(reply.chunk || reply.write) || '');
			}
			if (Gun.obj.has(reply, 'body') || Gun.obj.has(reply, 'end')) {
				res.end(Gun.text.ify(reply.body || reply.end) || '');
			}
		});
	};
	form
		.on('field', (key, value) => {
			body = body || {};
			body[key] = value;
		})
		.on('file', (key, value) => {
			// Files are not supported.
		})
		.on('error', (error) => {
			if (form.done) {
				return;
			}
			post(error);
		})
		.on('end', () => {
			if (form.done) {
				return;
			}
			post(null, body);
		});
	form.parse(req);
};
