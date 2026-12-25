// gun/lib/cdn/safe.js: keeps the file server inside its folder and away from hidden files.
//
// `folder` is {base, pre}: the real path of the served folder, and that path with a trailing
// separator. `rule` is a matcher from lib/ignore.js; `sudo` (an admin) skips the rules.
const fs = require('fs');
const path = require('path');
const sep = path.sep;
const safe = (module.exports = Object.create(null));

// Cut the query and hash off a URL.
safe.strip = function (uri) {
	let url = '' + (uri || '');
	if (url.indexOf('?') < 0 && url.indexOf('#') < 0) {
		return url;
	}
	const queryAt = url.indexOf('?');
	if (queryAt >= 0) {
		url = url.slice(0, queryAt);
	}
	const hashAt = url.indexOf('#');
	return hashAt >= 0 ? url.slice(0, hashAt) : url;
};
// Is the file the folder itself, or inside it?
safe.into = function (folder, file) {
	return file === folder.base || file.slice(0, folder.pre.length) === folder.pre;
};
// URL path -> absolute file path, or null when it is not valid or leaves the folder.
safe.path = function (folder, uri, isStripped) {
	let clean = isStripped ? uri : safe.strip(uri);
	let slashes = 0;
	let file;
	// Fast path: nothing to decode and no dots or slashes that need resolving.
	if (
		clean.indexOf('%') < 0 &&
		clean.indexOf('\0') < 0 &&
		clean.indexOf('\\') < 0 &&
		clean.indexOf('..') < 0 &&
		clean.indexOf('//') < 0 &&
		clean.indexOf('/.') < 0
	) {
		if (clean === '/' || clean === '') {
			return folder.base;
		}
		if (clean[0] === '/') {
			clean = clean.slice(1);
		}
		if (clean.length && clean[clean.length - 1] === '/') {
			clean = clean.slice(0, -1);
		}
		if (clean[0] !== '.') {
			if (!clean) {
				return folder.base;
			}
			file = folder.pre + (sep === '/' ? clean : clean.split('/').join(sep));
			return safe.into(folder, file) ? file : null;
		}
	}
	if (clean.indexOf('%') >= 0) {
		try {
			clean = decodeURIComponent(clean);
		} catch (error) {
			return null;
		}
	}
	if (clean.indexOf('\0') >= 0) {
		return null;
	}
	if (clean.indexOf('\\') >= 0) {
		clean = clean.replace(/\\/g, '/');
	}
	while (clean[slashes] === '/') {
		slashes++;
	}
	file = path.resolve(folder.base, slashes ? clean.slice(slashes) : clean);
	return safe.into(folder, file) ? file : null;
};
// May this file be served? Checked under its own name and the name the disk may treat as equal.
safe.ok = function (folder, file, rule, sudo) {
	return (
		safe.into(folder, file) &&
		(sudo || !(rule && (rule.has(folder, file) || rule.has(folder, fold(folder, file)))))
	);
};
function fold(folder, file) {
	// Case-insensitive disks open 'pa\u017f\u017f' (macOS APFS) or 'pass.' / 'pass::$DATA' (Windows
	// NTFS) as 'pass'.
	let relative = file.slice(folder.pre.length);
	const isWindows = sep === '\\';
	if (!isWindows && !/[^\x00-\x7f]/.test(relative)) {
		return file;
	}
	if (relative.normalize) {
		relative = relative.normalize('NFC');
	}
	relative = relative.toUpperCase().toLowerCase();
	if (isWindows) {
		relative = relative
			.split(sep)
			.map((segment) => {
				let end = segment.indexOf(':');
				if (end >= 0) {
					segment = segment.slice(0, end);
				}
				end = segment.length;
				while (end && (segment[end - 1] === '.' || segment[end - 1] === ' ')) {
					end--;
				}
				return segment.slice(0, end) || segment;
			})
			.join(sep);
	}
	return folder.pre + relative;
}
// Resolve symlinks and check the result. Calls callback(error), or callback(null, file, inside)
// with file = null when it may not be served.
safe.real = function (folder, file, rule, sudo, callback) {
	fs.realpath(file, (err, realFile) => {
		if (err) {
			return callback(err);
		}
		callback(null, safe.ok(folder, realFile, rule, sudo) ? realFile : null, safe.into(folder, realFile));
	});
};
