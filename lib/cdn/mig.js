// gun/lib/cdn/mig.js: lists sensitive or CDN hidden files of the app in <app>/.migrate, for the admin.
// It never moves or deletes anything. Started by lib/service.js.
const fs = require('fs');
const path = require('path');
const joinPath = path.join;
const mig = (module.exports = Object.create(null));

// Files that are always sensitive, in .gitignore syntax.
mig.hard =
	'pass\n.pass\n*.pem\n*.key\n*.p12\n*.pfx\n*.jks\n*.crt\n*.der\n*.ppk\n*.kdbx\n.env\n.env.*\n.npmrc\n.netrc\nid_rsa*\nid_ecdsa*\nid_ed25519*';
// Give up waiting for low load after 6 hours.
mig.cap = 1000 * 60 * 60 * 6;
// List at most this many paths, so the report cannot fill the disk.
mig.max = 1000;
// First look about 10 seconds after start.
mig.wait = 9999;
mig.on = Object.create(null);
// Wait for low load, then write the report. Never blocks the relay or keeps it alive.
mig.run = function (dir, callback) {
	// The test suites start servers too, and must not get a report.
	if (require('../../gun').TESTING) {
		return;
	}
	if (mig.on[dir]) {
		return callback && callback('busy');
	}
	mig.on[dir] = 1;
	const os = require('os');
	const cpuCount = (os.cpus() || []).length || 1;
	const giveUpAt = Date.now() + mig.cap;
	let delay = mig.wait;
	function done(error) {
		delete mig.on[dir];
		if (callback) {
			callback(error);
		}
	}
	function check() {
		if ((os.loadavg()[0] || 0) / cpuCount < 0.5) {
			return mig.scan(dir, (list) => {
				mig.save(dir, list, done);
			});
		}
		if (Date.now() > giveUpAt) {
			return done('busy');
		}
		delay = Math.min(delay * 2, 1000 * 60 * 10);
		later(delay);
	}
	function later(delayMs) {
		const timer = setTimeout(check, delayMs);
		if (timer.unref) {
			timer.unref();
		}
	}
	later(delay);
};
// Collect the paths to report. Limited in depth and number, never follows symlinks, and does not
// look inside node_modules or folders that are hidden themselves.
mig.scan = function (dir, callback) {
	dir = path.resolve(dir);
	const ignore = require('../ignore');
	const env = require('../env');
	const at = { base: dir, pre: dir === path.sep ? path.sep : dir + path.sep };
	const list = [];
	const queue = [[dir, 0]];
	let seen = 0;
	const file = env.find('.cdnignore');
	const rule = ignore.file(file ? [file] : [], env.BAN ? [env.BAN] : null);
	const hard = ignore(mig.hard);
	(function next() {
		const folder = queue.shift();
		if (!folder || seen >= 20000 || list.length >= mig.max) {
			return callback(list);
		}
		fs.readdir(folder[0], (err, names) => {
			if (err || !(names && names.length)) {
				return setImmediate(next);
			}
			let index = 0;
			let running = 0;
			function inspect(name) {
				const full = joinPath(folder[0], name);
				running++;
				fs.lstat(full, (err, stat) => {
					const relative = full.slice(at.pre.length);
					const isDir = !err && stat.isDirectory();
					if (
						!err &&
						++seen <= 20000 &&
						list.length < mig.max &&
						relative !== '.migrate' &&
						relative.indexOf('.migrate.') !== 0 &&
						name !== 'node_modules'
					) {
						if (hard.has(at, full) || rule.has(at, full)) {
							list.push(relative + (isDir ? '/' : ''));
						} else if (isDir && folder[1] < 8) {
							queue.push([full, folder[1] + 1]);
						}
					}
					if (!--running && (index >= names.length || seen >= 20000 || list.length >= mig.max)) {
						return setImmediate(next);
					}
					pump();
				});
			}
			// Inspect up to 16 entries at a time, then go to the next folder.
			function pump() {
				while (running < 16 && index < names.length && seen < 20000 && list.length < mig.max) {
					inspect(names[index++]);
				}
				if (!running) {
					setImmediate(next);
				}
			}
			pump();
		});
	})();
};
mig.save = function (dir, list, callback) {
	// Atomic: write a new file only the owner can read, then rename it over .migrate. The time is in
	// the name because in a container the process id can be the same after a crash.
	const tempFile = joinPath(dir, '.migrate.' + process.pid + '.' + Date.now() + '.tmp');
	let text =
		'# ' +
		new Date().toISOString() +
		' files the CDN hides from the public in ' +
		dir +
		' (nothing was moved; move secrets out of the app folder; the admin pass only works from ~/.pass or $PASS).\n';
	text +=
		list.sort().join('\n').slice(0, 262144) +
		(list.length >= mig.max ? '\n# list cut at ' + mig.max + ' paths' : '') +
		'\n';
	fs.writeFile(tempFile, text, { flag: 'wx', mode: 0o600 }, (err) => {
		if (err) {
			return callback && callback(err);
		}
		fs.rename(tempFile, joinPath(dir, '.migrate'), (err) => {
			if (err) {
				fs.unlink(tempFile, () => {});
			}
			if (callback) {
				callback(err);
			}
		});
	});
};
