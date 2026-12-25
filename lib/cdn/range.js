// gun/lib/cdn/range.js: answers requests for part of a file (Range header).
const fs = require('fs');
const noop = function () {};
const is = require('../env').is;

// Send the part that was asked for. Returns false when there is no usable Range header, so that the
// caller sends the whole file; otherwise it takes over `fd` and the response.
function range(fd, size, head, ctx) {
	let stream;
	let res;
	const req = is(ctx, 'req');
	res = is(ctx, 'res');
	const raw = is(req, 'headers', 'range') || '';
	if (!raw) {
		return false;
	}
	const part = parse(raw, size);
	if (part === false) {
		return fail(fd, size, head, ctx);
	}
	if (!part) {
		return false;
	}
	head['Accept-Ranges'] = 'bytes';
	head['Content-Range'] = 'bytes ' + part.from + '-' + part.to + '/' + size;
	head['Content-Length'] = part.len;
	head['Access-Control-Expose-Headers'] = 'Content-Range, Accept-Ranges, Content-Length';
	if (is(req, 'method') === 'HEAD') {
		fs.close(fd, noop);
		if (!res.headersSent && res.writeHead) {
			res.writeHead(206, head);
		}
		res.end();
		return true;
	}
	stream = fs.createReadStream(null, {
		fd,
		start: part.from,
		end: part.to,
		encoding: null,
		highWaterMark: 262144
	});
	if (res.on) {
		res.on('close', stop);
	}
	if (res.on) {
		res.on('error', stop);
	}
	if (!res.headersSent && res.writeHead) {
		res.writeHead(206, head);
	}
	stream.on('error', () => {
		free();
		if (!res.writableEnded && !res.finished) {
			try {
				res.end();
			} catch (error) {}
		}
	});
	stream.on('end', free);
	stream.on('close', free);
	stream.pipe(res);
	return true;

	function stop() {
		if (!stream.destroyed) {
			stream.destroy();
		}
	}
	function free() {
		if (res.removeListener) {
			res.removeListener('close', stop);
		}
		if (res.removeListener) {
			res.removeListener('error', stop);
		}
	}
}
range.parse = parse;
module.exports = range;

// 416: the part is outside the file.
function fail(fd, size, head, ctx) {
	fs.close(fd, noop);
	const res = ctx.res;
	const req = ctx.req;
	if (!res || res.writableEnded || res.finished) {
		return true;
	}
	const meta = {
		'Content-Type': 'text/plain; charset=utf-8',
		'Content-Range': 'bytes */' + size,
		'X-Content-Type-Options': 'nosniff',
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length',
		'Content-Length': 3
	};
	if (head && head['Cache-Control']) {
		meta['Cache-Control'] = head['Cache-Control'];
	}
	if (!res.headersSent && res.writeHead) {
		res.writeHead(416, meta);
	}
	res.end(is(req, 'method') === 'HEAD' ? undefined : '416');
	return true;
}

// 'bytes=from-to' -> {from, to, len}. null means ignore the header (not bytes, several parts, not
// valid), false means that the part is outside the file.
function parse(raw, size) {
	if (typeof raw !== 'string' || raw.slice(0, 6).toLowerCase().indexOf('bytes=') !== 0) {
		return null;
	}
	const spec = raw.slice(6).trim();
	if (!spec || spec.length > 64 || spec.indexOf(',') >= 0) {
		return null;
	}
	const match = /^(\d*)-(\d*)$/.exec(spec);
	if (!match || (!match[1] && !match[2])) {
		return null;
	}
	if (size <= 0) {
		return false;
	}
	let from;
	let to;
	if (!match[1]) {
		// 'bytes=-N' asks for the last N bytes.
		const tail = +match[2];
		if (!tail || tail <= 0) {
			return false;
		}
		from = Math.max(0, size - tail);
		to = size - 1;
	} else {
		from = +match[1];
		to = match[2] ? Math.min(+match[2], size - 1) : size - 1;
	}
	if (isNaN(from) || isNaN(to) || from < 0 || from >= size || from > to) {
		return false;
	}
	return { from, to, len: to - from + 1 };
}
