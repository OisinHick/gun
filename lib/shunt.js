(function () {
	// gun/lib/shunt.js — detect that the live app folder (or entry file) was
	// moved/renamed and relaunch the relay from its new location.
	//
	// Not part of the storage/sync data path: it is relay-ops plumbing.
	// watch(dir, opt) remembers the dev+inode of the app dir (or entry file)
	// and polls it every opt.ms (default 15000). If the path no longer points
	// at the same inode it looks for where it went (findMoved: the still-open fd
	// via /proc/self/fd or `lsof` on macOS, sibling names, cwd) and then:
	//   - emits process 'shunt' {from, to, app, next, prev, entry} (and
	//     process.send({shunt}) to a cluster parent). lib/env.js listens for
	//     'shunt' to rewrite its cached app/gun/entry paths;
	//   - unless opt.on handles it: rewrites the systemd relay.service unit (root
	//     only) and replaces the crontab lines that mention the old path, then
	//     spawns a detached `node <new>/lib/shunt.js swap <pid> <dir> <entry>`
	//     which SIGTERMs the old process and restarts via `systemctl restart
	//     relay`, else `npm start` / the entry file / examples/http.js
	//     (startCommand).
	// If the folder vanished with no new home, it disables the relay unit and
	// strips its cron lines (removeKeepAlive).
	//
	// Loading: required lazily by lib/service.js only when run as a script
	// (`require('./shunt')(entry(), {pid, exit: 1, ms: 15000})`). Also runnable
	// directly: `node lib/shunt.js swap <pid> <dir> <file>` or
	// `node lib/shunt.js watch <pid> <dir>`. Not loaded by gun.js/server.js.
	// Exports: module.exports = watch, with watch.scan/cron/sys/drop/swap/root
	// attached; watch(...) returns {base, stop(), check()}.
	// Options: ms, pid (watch another process: exit when it dies), exit
	// (process.exit when done; also keeps the timer ref'd), find (custom
	// relocation finder), on (callback instead of the default reboot), wait
	// (skip the respawn).
	// Gotchas: side effects are real and privileged (writes systemd units,
	// runs systemctl/crontab); every step is wrapped in try/catch and fails
	// silently. Many helpers (removeCronLines, appRoot, isRelayPath, ...) are
	// function declarations placed after module.exports and rely on hoisting.
	// `sameInode` compares dev+ino, so it survives renames but not copies.
	const childProcess = require('child_process');
	const env = require('./env');
	const is = env.is;
	const fs = require('fs');
	const path = require('path');
	const joinPath = path.join;
	const cluster = require('cluster');
	const modulesDir = path.sep + 'node_modules' + path.sep;
	const UNIT_FILES = [
		'/etc/systemd/system/relay.service',
		'/lib/systemd/system/relay.service',
		'/usr/lib/systemd/system/relay.service'
	];

	// Start watching, see the header. Returns the watcher {base, stop(), check(), ...}.
	function watch(dir, opt) {
		let base = path.resolve(dir || env.entry || env.app || joinPath(__dirname, '..'));
		try {
			base = fs.realpathSync(base);
		} catch (error) {}
		const original = statPath(base);
		let fd = null;
		if (!original) {
			return { base, stop: function () {}, check: () => '' };
		}
		const isFile = original.isFile() ? 1 : 0;
		// Keep the path open: the open descriptor still leads to it after a move.
		try {
			fd = fs.openSync(base, 'r');
		} catch (error) {
			fd = null;
		}
		const watcher = {
			base,
			opt,
			init: original,
			kind: isFile,
			box: isFile ? appRoot(base) : base,
			fd,
			done: false,
			time: null
		};
		watcher.stop = () => watch.stop(watcher);
		watcher.check = () => watch.check(watcher);
		const interval = is(opt, 'ms');
		const intervalMs = interval !== undefined ? interval : 15000;
		if (intervalMs > 0) {
			watcher.time = setInterval(() => watch.tick(watcher), intervalMs);
			if (!is(opt, 'exit')) {
				if (watcher.time && watcher.time.unref) {
					watcher.time.unref();
				}
			}
		}
		if (process.once) {
			process.once('exit', watcher.stop);
		}
		return watcher;
	}
	// One poll. With opt.pid only that process is watched, otherwise the path is.
	watch.tick = function (watcher) {
		if (watcher.done) {
			return;
		}
		const watchedPid = is(watcher.opt, 'pid');
		if (watchedPid > 1) {
			try {
				process.kill(watchedPid, 0);
			} catch (error) {
				watch.stop(watcher);
				if (is(watcher.opt, 'exit')) {
					process.exit(0);
				}
			}
			return;
		}
		fs.stat(watcher.base, (err, current) => {
			if (watcher.done) {
				return;
			}
			if (
				!err &&
				current &&
				(watcher.kind ? current.isFile() : current.isDirectory()) &&
				sameInode(current, watcher.init)
			) {
				return;
			}
			watch.check(watcher);
		});
	};
	// Returns the new path ('' if unchanged). If the inode differs but no
	// relocated copy is found while the path is again a dir/file, it is
	// treated as replaced in place: re-baseline (at.init, at.fd) and carry on.
	watch.check = function (watcher) {
		if (watcher.done) {
			return '';
		}
		const current = statPath(watcher.base);
		if (sameInode(current, watcher.init)) {
			return '';
		}
		const customFind = is(watcher.opt, 'find');
		const next =
			typeof customFind === 'function'
				? customFind(watcher.fd, watcher.init, watcher.base, watcher.kind)
				: findMoved(watcher.fd, watcher.init, watcher.base, watcher.kind);
		if (!next && current && (watcher.kind ? current.isFile() : current.isDirectory())) {
			watcher.init = current;
			if (typeof watcher.fd === 'number') {
				try {
					fs.closeSync(watcher.fd);
				} catch (error) {}
				watcher.fd = null;
			}
			try {
				watcher.fd = fs.openSync(watcher.base, 'r');
			} catch (error) {
				watcher.fd = null;
			}
			return '';
		}
		if (!next) {
			watch.stop(watcher);
			const info = {
				from: watcher.base,
				to: '',
				app: watcher.box,
				next: '',
				entry: watcher.kind ? watcher.base : ''
			};
			const onMove = is(watcher.opt, 'on');
			announce(info);
			if (onMove) {
				onMove(watcher.base, '', info);
				return '';
			}
			removeKeepAlive(watcher.base, watcher.box);
			return '';
		}
		const newApp = watcher.kind ? appRoot(next) : next;
		return reboot(
			watcher,
			next,
			newApp,
			{
				from: watcher.base,
				to: next,
				app: watcher.box,
				next: newApp,
				prev: watcher.box,
				entry: watcher.kind ? next : ''
			},
			true
		);
	};
	// React to a move: announce it, update systemd and cron, and start the relay at the new place.
	function reboot(watcher, next, newApp, info, updateSystem) {
		watch.stop(watcher);
		announce(info);
		const onMove = is(watcher.opt, 'on');
		if (onMove) {
			onMove(watcher.base, next, info);
			return next;
		}
		if (updateSystem) {
			moveUnit(watcher.base, next, watcher.box, newApp);
			moveCron(watcher.base, next, watcher.box, newApp);
		}
		if (is(watcher.opt, 'wait')) {
			return next;
		}
		const oldPid =
			is(watcher.opt, 'pid') || (cluster.isWorker && process.ppid > 1 ? process.ppid : process.pid);
		const script =
			[joinPath(newApp, 'lib', 'shunt.js'), joinPath(newApp, 'node_modules', 'gun', 'lib', 'shunt.js')].find(
				(file) => fs.existsSync(file)
			) || __filename;
		try {
			childProcess
				.spawn(process.execPath, [script, 'swap', '' + oldPid, newApp, watcher.kind ? next : ''], {
					cwd: newApp,
					detached: true,
					stdio: 'ignore',
					env: env.copy({ BASE: newApp }, watcher.kind ? { NODE_ENTRY: next } : null)
				})
				.unref();
		} catch (error) {}
		return next;
	}
	// Stop polling and close the descriptor.
	watch.stop = function (watcher) {
		watcher.done = true;
		if (watcher.time) {
			clearInterval(watcher.time);
			watcher.time = null;
		}
		if (typeof watcher.fd === 'number') {
			try {
				fs.closeSync(watcher.fd);
			} catch (error) {}
			watcher.fd = null;
		}
	};

	// Where did the path go? Tries each candidate and returns the first one with the original inode.
	function findMoved(fd, original, base, isFile) {
		const candidates = [];
		let i;
		let candidate;
		if (typeof fd === 'number') {
			try {
				candidates.push(fs.readlinkSync('/proc/self/fd/' + fd));
			} catch (error) {}
			if (process.platform === 'darwin') {
				try {
					const output = childProcess.execFileSync(
						'lsof',
						['-a', '-p', '' + process.pid, '-d', '' + fd, '-Fn'],
						{
							encoding: 'utf8',
							env: env.copy(),
							stdio: ['ignore', 'pipe', 'ignore'],
							timeout: 1500
						}
					);
					const match = /\nn(.+)/.exec(output);
					if (match) {
						candidates.push(match[1].trim());
					}
				} catch (error) {}
			}
		}
		if (isFile) {
			try {
				fs.readdirSync(path.dirname(base)).forEach((name) =>
					candidates.push(joinPath(path.dirname(base), name))
				);
			} catch (error) {}
			try {
				candidates.push(joinPath(process.cwd(), path.basename(base)));
			} catch (error) {}
		} else {
			try {
				candidates.push(process.cwd());
			} catch (error) {}
		}
		for (i = 0; i < candidates.length; i++) {
			candidate = (candidates[i] || '').trim();
			if (!candidate || candidate === base || candidate.slice(-10) === ' (deleted)') {
				continue;
			}
			try {
				candidate = fs.realpathSync(candidate);
			} catch (error) {
				continue;
			}
			if (candidate === base) {
				continue;
			}
			const found = statPath(candidate);
			if (sameInode(found, original) && isRelayPath(candidate, isFile)) {
				return candidate;
			}
		}
		return '';
	}

	// Position of `target` in `text` as a whole path, or -1: '/srv/app' is found in '/srv/app/x.js',
	// but not in '/srv/app2', '/srv/app-old' or '/home/srv/app'.
	function findPath(text, target, from) {
		let index = text.indexOf(target, from || 0);
		while (
			index >= 0 &&
			(/[\w.-]/.test(text.charAt(index + target.length)) || /[\w.-]/.test(text.charAt(index - 1)))
		) {
			index = text.indexOf(target, index + 1);
		}
		return index;
	}

	// Replace every whole-path occurrence of oldPath.
	function replacePath(text, oldPath, newPath) {
		let result = '';
		let from = 0;
		let index;
		while ((index = findPath(text, oldPath, from)) >= 0) {
			result += text.slice(from, index) + newPath;
			from = index + oldPath.length;
		}
		return result + text.slice(from);
	}

	// Replace the old paths in relay.service (root only). Returns true when it changed.
	function moveUnit(oldPath, newPath, oldApp, newApp) {
		try {
			if (process.getuid && process.getuid() !== 0) {
				return false;
			}
			const unitFile = UNIT_FILES.find((file) => fs.existsSync(file));
			if (!unitFile) {
				return false;
			}
			const text = fs.readFileSync(unitFile, 'utf8');
			let updated = text;
			if (oldPath && newPath) {
				updated = replacePath(updated, oldPath, newPath);
			}
			if (oldApp && newApp && oldApp !== oldPath) {
				updated = replacePath(updated, oldApp, newApp);
			}
			if (updated === text) {
				return false;
			}
			fs.writeFileSync(unitFile, updated, { mode: 0o644 });
			try {
				childProcess.execFileSync('systemctl', ['daemon-reload'], {
					env: env.copy(),
					stdio: 'ignore',
					timeout: 5000
				});
			} catch (error) {}
			return true;
		} catch (error) {
			return false;
		}
	}

	// Replace the cron entry: remove the lines with the old paths, let tune.sh add a new one.
	function moveCron(oldPath, newPath, oldApp, newApp) {
		try {
			if (!removeCronLines(cronMarkers(oldPath, oldApp || oldPath))) {
				return false;
			}
			const targetDir = newApp || newPath;
			const extraEnv = { BASE: targetDir };
			if (newPath && newPath !== targetDir) {
				extraEnv.NODE_ENTRY = newPath;
			}
			childProcess.execFileSync('sh', [tuneScript(targetDir), 'cron'], {
				cwd: targetDir,
				env: env.copy(extraEnv),
				stdio: 'ignore',
				timeout: 10000
			});
			return true;
		} catch (error) {
			return false;
		}
	}

	// The app is gone: remove its cron lines and disable the systemd unit that mentions it.
	function removeKeepAlive(oldPath, oldApp) {
		let changed = removeCronLines(cronMarkers(oldPath, oldApp));
		try {
			if (process.getuid && process.getuid() !== 0) {
				return changed;
			}
			const unitFile = UNIT_FILES.find((file) => fs.existsSync(file));
			if (unitFile) {
				const text = fs.readFileSync(unitFile, 'utf8');
				if ((oldPath && findPath(text, oldPath) >= 0) || (oldApp && findPath(text, oldApp) >= 0)) {
					try {
						childProcess.execFileSync('systemctl', ['stop', 'relay'], {
							env: env.copy(),
							stdio: 'ignore',
							timeout: 5000
						});
					} catch (error) {}
					try {
						childProcess.execFileSync('systemctl', ['disable', 'relay'], {
							env: env.copy(),
							stdio: 'ignore',
							timeout: 5000
						});
					} catch (error) {}
					changed = true;
				}
			}
		} catch (error) {}
		return changed;
	}

	// Script mode: stop the old process, wait for it (3 seconds at most), then start the new one.
	function swap(pid, dir, file) {
		const appDir = dir || (file ? appRoot(file) : '');
		if (!appDir || !isRelayPath(appDir, false)) {
			return;
		}
		if (pid > 1 && pid !== process.pid) {
			try {
				process.kill(pid, 'SIGTERM');
			} catch (error) {}
		}
		swap.poll({ pid, at: appDir, file, wait: 0 });
	}
	swap.poll = function (job) {
		if (job.pid > 1 && job.pid !== process.pid && job.wait < 30) {
			try {
				process.kill(job.pid, 0);
				job.wait++;
				return setTimeout(() => swap.poll(job), 100);
			} catch (error) {}
		}
		swap.boot(job);
	};
	// Start the relay through systemd when it is enabled there, otherwise directly.
	swap.boot = function (job) {
		try {
			childProcess.execFileSync('systemctl', ['is-enabled', '--quiet', 'relay'], {
				env: env.copy(),
				stdio: 'ignore',
				timeout: 1500
			});
			childProcess.execFileSync('systemctl', ['restart', 'relay'], {
				env: env.copy(),
				stdio: 'ignore',
				timeout: 5000
			});
			return process.exit(0);
		} catch (error) {}
		try {
			const command = startCommand(job.at, job.file);
			const childEnv = env.copy({ BASE: job.at }, job.file ? { NODE_ENTRY: job.file } : null);
			if (command) {
				if (command.path) {
					childEnv.PATH = command.path + path.delimiter + (env.PATH || '');
				}
				childProcess
					.spawn(command.bin, command.args, { cwd: job.at, detached: true, stdio: 'ignore', env: childEnv })
					.unref();
			}
		} catch (error) {}
		setTimeout(() => process.exit(0), 200).unref();
	};

	// How to start the app in `dir`: {bin, args, path}, or null when nothing fits.
	function startCommand(dir, file) {
		let pkg = null;
		const nodeDir = path.dirname(process.execPath);
		let npmPath = joinPath(nodeDir, 'npm');
		if (!fs.existsSync(npmPath)) {
			npmPath = '';
		}
		try {
			pkg = JSON.parse(fs.readFileSync(joinPath(dir, 'package.json'), 'utf8'));
		} catch (error) {}
		const startValue = is(pkg, 'scripts', 'start');
		const main = is(pkg, 'main');
		const startScript = typeof startValue === 'string' ? startValue : '';
		const useNpm = !!(startScript && npmPath);
		let npmRunsFile = !file;
		if (!npmRunsFile && useNpm) {
			npmRunsFile =
				startScript.indexOf(path.basename(file)) >= 0 ||
				startScript.indexOf(path.relative(dir, file)) >= 0 ||
				(typeof main === 'string' && main && path.resolve(dir, main) === file) ||
				(file === joinPath(dir, 'index.js') && /\bnode\s+\.(?:\s|$)/.test(startScript));
		}
		if (useNpm && npmRunsFile) {
			return { bin: npmPath, args: ['start'], path: nodeDir };
		}
		if (file && fs.existsSync(file)) {
			return { bin: process.execPath, args: [file] };
		}
		if (useNpm) {
			return { bin: npmPath, args: ['start'], path: nodeDir };
		}
		const fallback = [
			joinPath(dir, 'examples', 'http.js'),
			joinPath(dir, 'index.js'),
			joinPath(dir, 'server.js'),
			joinPath(dir, 'node_modules', 'gun', 'examples', 'http.js')
		].find((candidate) => fs.existsSync(candidate));
		return fallback ? { bin: process.execPath, args: [fallback] } : null;
	}

	watch.scan = findMoved;
	watch.cron = moveCron;
	watch.sys = moveUnit;
	watch.drop = removeKeepAlive;
	watch.swap = swap;
	watch.root = appRoot;
	module.exports = watch;

	if (require.main === module) {
		if (process.argv[2] === 'swap') {
			setTimeout(() => process.exit(0), 15000).unref();
			swap(+(process.argv[3] || 0), process.argv[4] || '', process.argv[5] || '');
		} else if (process.argv[2] === 'watch') {
			const watcher = watch(process.argv[4] || '', { pid: +(process.argv[3] || 0), exit: 1, ms: 15000 });
			process.on('disconnect', () => {
				watcher.stop();
				process.exit(0);
			});
		}
	}

	// Remove the crontab lines that contain any marker. Returns true when something was removed.
	function removeCronLines(markers) {
		try {
			const execOpt = {
				encoding: 'utf8',
				env: env.copy(),
				stdio: ['ignore', 'pipe', 'ignore'],
				timeout: 2000
			};
			const current = childProcess.execFileSync('crontab', ['-l'], execOpt);
			if (!current) {
				return false;
			}
			const rows = current.split(/\r?\n/).filter(Boolean);
			const keep = rows.filter((line) => !markers.some((marker) => marker && findPath(line, marker) >= 0));
			if (keep.length === rows.length) {
				return false;
			}
			if (!keep.length) {
				childProcess.execFileSync('crontab', ['-r'], { env: env.copy(), stdio: 'ignore', timeout: 2000 });
			} else {
				childProcess.execFileSync('crontab', ['-'], {
					input: keep.join('\n') + '\n',
					env: env.copy(),
					stdio: ['pipe', 'ignore', 'ignore'],
					timeout: 2000
				});
			}
			return true;
		} catch (error) {
			return false;
		}
	}

	// Nearest folder above `file` with a package.json, without entering node_modules or HOME;
	// the file's own folder when there is none.
	function appRoot(file) {
		if (!file) {
			return '';
		}
		let home = env.HOME;
		if (home) {
			try {
				home = fs.realpathSync(path.resolve(home));
			} catch (error) {
				home = path.resolve(home);
			}
		}
		const dir = path.dirname(path.resolve(file));
		let current = dir;
		let previous;
		while (current && current !== previous) {
			if ((current + path.sep).indexOf(modulesDir) >= 0) {
				break;
			}
			if (home && current === home && dir !== home) {
				break;
			}
			if (fs.existsSync(joinPath(current, 'package.json'))) {
				return current;
			}
			previous = current;
			current = path.dirname(current);
		}
		return dir;
	}

	// Is this an existing entry file, or a folder from which a relay can start?
	function isRelayPath(dir, isFile) {
		if (!dir) {
			return false;
		}
		if (isFile) {
			const info = statPath(dir);
			return !!(info && info.isFile());
		}
		return (
			fs.existsSync(joinPath(dir, 'examples', 'http.js')) ||
			fs.existsSync(joinPath(dir, 'node_modules', 'gun', 'examples', 'http.js')) ||
			fs.existsSync(joinPath(dir, 'package.json'))
		);
	}

	// Path of tune.sh in the new app, or our own copy.
	function tuneScript(dir) {
		const baseDir = dir || '';
		return (
			[
				baseDir && joinPath(baseDir, 'lib', 'tune.sh'),
				baseDir && joinPath(baseDir, 'node_modules', 'gun', 'lib', 'tune.sh')
			].find((file) => file && fs.existsSync(file)) || joinPath(__dirname, 'tune.sh')
		);
	}

	// Texts by which the cron lines of an app are recognized.
	function cronMarkers(oldPath, oldApp) {
		const markers = [];
		if (oldPath) {
			markers.push(oldPath, "NODE_ENTRY='" + oldPath + "'");
		}
		if (oldApp) {
			markers.push(
				joinPath(oldApp, 'lib', 'tune.sh'),
				joinPath(oldApp, 'node_modules', 'gun', 'lib', 'tune.sh'),
				joinPath(oldApp, 'examples', 'tune.sh'),
				joinPath(oldApp, 'node_modules', 'gun', 'examples', 'tune.sh'),
				"BASE='" + oldApp + "'"
			);
		}
		return markers;
	}

	// Tell this process and the cluster parent, see lib/env.js.
	function announce(info) {
		try {
			process.emit('shunt', info);
		} catch (error) {}
		try {
			if (process.send) {
				process.send({ shunt: info });
			}
		} catch (error) {}
	}
	// Stat of a file or folder, or null.
	function statPath(file) {
		try {
			const info = fs.statSync(file);
			return info && (info.isDirectory() || info.isFile()) ? info : null;
		} catch (error) {
			return null;
		}
	}
	function sameInode(a, b) {
		return !!(a && b && a.dev === b.dev && a.ino === b.ino);
	}
})();
