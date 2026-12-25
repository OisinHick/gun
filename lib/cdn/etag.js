// gun/lib/cdn/etag.js: ETag helpers for the file server.
const type = require('./mime');
const etag = (module.exports = Object.create(null));

// Weak ETag from the size and modification time of a file.
etag.make = (info) =>
	'W/"' + info.size.toString(16) + '-' + Math.floor(info.mtimeMs || +info.mtime || 0).toString(16) + '"';
// Does an If-None-Match header (a list, or *) contain this tag?
etag.hit = function (raw, tag) {
	if (!raw) {
		return false;
	}
	const header = '' + raw;
	if (header.length > 2048) {
		return false;
	}
	if (header.trim() === '*' || header === tag) {
		return true;
	}
	const bare = tag.slice(2);
	let start = 0;
	while (start <= header.length) {
		const commaAt = header.indexOf(',', start);
		const candidate = (commaAt < 0 ? header.slice(start) : header.slice(start, commaAt)).trim();
		if (
			candidate === tag ||
			candidate === bare ||
			(candidate.slice(0, 2) === 'W/' && candidate.slice(2) === bare)
		) {
			return true;
		}
		if (commaAt < 0) {
			break;
		}
		start = commaAt + 1;
	}
	return false;
};
// Cache-Control value for a file: pages must always be checked again. '' for others.
etag.rule = function (file) {
	const extension = type.ext(file);
	return extension === '.html' || extension === '.htm' ? 'no-cache' : '';
};
