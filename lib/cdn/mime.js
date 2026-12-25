// gun/lib/cdn/mime.js: content types of the file server.
let map;
const path = require('path');
const sep = path.sep;
const type = (module.exports = Object.create(null));

// Lower case extension with its dot, or ''.
type.ext = function (file) {
	const dotAt = file.lastIndexOf('.');
	const slashAt = Math.max(file.lastIndexOf('/'), sep === '/' ? -1 : file.lastIndexOf(sep));
	return dotAt < 0 || dotAt < slashAt ? '' : file.slice(dotAt).toLowerCase();
};
// Content type for a file; unknown types are plain text.
type.web = (file) => map[type.ext(file)] || 'text/plain; charset=utf-8';

map = type.map = Object.assign(Object.create(null), {
	'.html': 'text/html; charset=utf-8',
	'.htm': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.map': 'application/json; charset=utf-8',
	'.webmanifest': 'application/manifest+json; charset=utf-8',
	'.xml': 'application/xml; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.ttf': 'font/ttf',
	'.otf': 'font/otf',
	'.eot': 'application/vnd.ms-fontobject',
	'.mp3': 'audio/mpeg',
	'.ogg': 'audio/ogg',
	'.wav': 'audio/wav',
	'.m4a': 'audio/mp4',
	'.mp4': 'video/mp4',
	'.webm': 'video/webm',
	'.wasm': 'application/wasm',
	'.pdf': 'application/pdf',
	'.csv': 'text/csv; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.md': 'text/plain; charset=utf-8'
});
