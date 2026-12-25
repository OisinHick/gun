// gun/lib/jsonp.js: JSONP support for the deprecated lib/wsp.js. It relies on Gun.obj, Gun.text
// and Gun.list, which current GUN no longer has.
//
// Exports (req, respond). Without a `jsonp` query parameter it returns `respond` unchanged.
// Otherwise it moves the headers ('`') and body ('$') from the query string into `req`, and returns
// a function that collects reply parts and sends them as one script calling the client's callback.
var Gun = require('../gun');
module.exports = function (req, respond) {
	if (!req.url || !req.url.query || !req.url.query.jsonp) {
		return respond;
	}
	respond.jsonp = req.url.query.jsonp;
	delete req.url.query.jsonp;
	Gun.obj.map(Gun.obj.ify(req.url.query['`']), (value, name) => {
		req.headers[name] = value;
	});
	delete req.url.query['`'];
	if (req.url.query.$) {
		req.body = req.url.query.$;
		if (!Gun.obj.has(req.url.query, '^') || req.url.query['^'] == 'json') {
			// TODO: BUG! This does not handle multipart chunking, and will fail for it.
			req.body = Gun.obj.ify(req.body);
		}
	}
	delete req.url.query.$;
	delete req.url.query['^'];
	delete req.url.query['%'];
	const reply = { headers: {} };
	return function (part) {
		if (!part) {
			return;
		}
		if (part.headers) {
			Gun.obj.map(part.headers, (value, field) => {
				reply.headers[field] = value;
			});
		}
		reply.headers['Content-Type'] = 'text/javascript';
		if (Gun.obj.has(part, 'chunk') && (!reply.body || Gun.list.is(reply.chunks))) {
			(reply.chunks = reply.chunks || []).push(part.chunk);
		}
		if (Gun.obj.has(part, 'body')) {
			// `reply` is sent as a whole, so the client gets both headers and body. The body becomes a script
			// that calls the callback the client named.
			reply.body = part.body;
			reply.body = ';' + respond.jsonp + '(' + Gun.text.ify(reply) + ');';
			respond(reply);
		}
	};
};
