// gun/lib/service.js: keeps a relay running, updated and reachable over HTTPS on a server.
//
// lib/server.js requires it, which adds guard() to every HTTP server passed as opt.web.
// lib/axe.js calls service(root), which adds the admin commands and the daily jobs. Run as a
// script (by lib/restart.js) it installs the restart mechanism: `service.js <pid> [port]`, or
// `service.js up [port|args]` to start a relay in the background.
// Exports service(root), with up, prune, setup, clean, start, pull, tune, cert, renew, can, guard
// and pass attached.
//
// WARNING: do not run this file for a test. It installs a systemd unit or cron entry and runs
// lib/tune.sh, which change the host system.
(function () {
	let valid;
	const cluster = require('cluster');
	const childProcess = require('child_process');
	const crypto = require('crypto');
	const env = require('./env');
	const fs = require('fs');
	const os = require('os');
	const path = require('path');
	const joinPath = path.join;
	const is = env.is;
	const noop = function () {};
	let tunedAt = 0;
	let certBusy = 0;
	const DAY = 1000 * 60 * 60 * 24;
	const unitDirs = ['/etc/systemd/system', '/lib/systemd/system', '/usr/lib/systemd/system'];

	// Add the mesh commands (messages with dam: 'service', and `try` naming the command) and start the
	// background jobs: admin password check, OS tuning, certificate renewal and updates.
	function service(root) {
		const mesh = root.opt.mesh;
		const commands = Object.create(null);
		const opt = root.opt || {};

		mesh.hear.service = function (msg, peer) {
			if (!msg || typeof msg.try !== 'string' || !commands[msg.try]) {
				return;
			}
			try {
				commands[msg.try](msg, peer);
			} catch (err) {
				mesh.say({ dam: '!', err: 'service error: ' + err }, peer);
			}
		};

		// Get a TLS certificate, asked for by the browser that is served by this relay. Only for someone who
		// can read the relay's log: the first request prints a code there, and the next has to contain it.
		commands.https = function (msg, peer) {
			if (hasCert(env.cert, peer)) {
				return mesh.say({ dam: '!', err: 'Cert already exists.' }, peer);
			}
			if (!setupCode.matches(msg.code)) {
				setupCode.show();
				return mesh.say({ dam: '!', err: 'Enter the setup code that is in the log of the relay.' }, peer);
			}
			cert(
				{ email: is(msg, 'email') || '', domain: is(msg, 'domain') || '', WWW: is(opt, 'WWW') || '', peer },
				(error, info) => {
					if (info && info.run) {
						return mesh.say({ dam: '!', log: '|' + (error || null) + '|' + info.out + '|' + info.err }, peer);
					}
					mesh.say({ dam: '!', err: error }, peer);
				}
			);
		};

		// Update gun to a version; needs the admin password.
		commands.update = function (msg, peer) {
			const password = is(msg, 'pass') || '';
			const version = is(msg, 'version') || '';
			if (!password) {
				return;
			}
			if (!env.pass(password, null, is(peer, 'wire'))) {
				return mesh.say({ dam: '!', err: 'Unauthorized.' }, peer);
			}
			if (!valid.version(version)) {
				return mesh.say({ dam: '!', err: 'Invalid version.' }, peer);
			}
			if (root.stats && root.stats.stay) {
				root.stats.stay.updated = Date.now();
			}
			prune(app());
			pull(version, (error, out, err) => {
				mesh.say({ dam: '!', log: error + '|' + out + '|' + err }, peer);
				if (!error && env.live) {
					setTimeout(() => {
						process.exit(0);
					}, 999);
				}
			});
		};

		pass();
		if (is(opt, 'service') === false) {
			return;
		}
		if (process.platform === 'darwin' && adminFlag()) {
			console.log('you previously set system admin permissions on');
		}
		// Lists sensitive app files in app/.migrate (only the admin can view it).
		if (is(opt, 'migrate') !== false) {
			require('./cdn/mig').run(app());
		}
		const timer = setTimeout(function auto() {
			try {
				// Shortly after start and then daily: tune OS limits (when the relay is restarted
				// automatically) and renew certificates.
				const nextTimer = setTimeout(auto, DAY);
				if (nextTimer && nextTimer.unref) {
					nextTimer.unref();
				}
				const stay = root.stats && root.stats.stay;
				const now = Date.now();
				if (env.live && stay && (now - (stay.tuned || 0) > DAY || stay.tuned < now - os.uptime() * 1000)) {
					stay.tuned = now;
					tune();
				}
				renew(stay);
			} catch (error) {}
		}, 1000 * 9);
		if (timer && timer.unref) {
			timer.unref();
		}

		// Daily: update gun when the last update is 15 days old and canAutoUpdate() agrees. The first run
		// only notes the time.
		(function poll() {
			const timer = setTimeout(poll, DAY);
			if (timer && timer.unref) {
				timer.unref();
			}
			const stay = root.stats && root.stats.stay;
			if (!stay) {
				return;
			}
			if (!stay.updated) {
				stay.updated = Date.now();
				return;
			}
			if (Date.now() - stay.updated < DAY * 15) {
				return;
			}
			if (!canAutoUpdate(opt)) {
				return;
			}
			stay.updated = Date.now();
			prune(app());
			pull('', (error) => {
				if (!error) {
					setTimeout(() => {
						process.exit(0);
					}, 999);
				}
			});
		})();
	}

	function pass() {
		// While no password file exists, cheaply check about once a minute if an admin added one.
		if (pass.timer) {
			return;
		}
		pass.timer = setInterval(pass.tick, pass.every);
		if (pass.timer.unref) {
			pass.timer.unref();
		}
	}
	// Skip a check while the load per CPU is higher than this.
	pass.load = 0.8;
	pass.every = 60000;
	pass.tick = function (callback) {
		const envPass = env.pass;
		const cpuCount = pass.cpu || (pass.cpu = (os.cpus() || []).length || 1);
		if (!envPass.none || !envPass.wanted || (os.loadavg()[0] || 0) / cpuCount > pass.load) {
			return callback && callback();
		}
		fs.stat(envPass.wanted, (error) => {
			if (!error) {
				envPass.reset();
			}
			if (callback) {
				callback();
			}
		});
	};
	service.pass = pass;

	// Run lib/tune.sh to raise OS limits, at most once a day and once per boot unless `force` is set.
	function tune(done, force) {
		try {
			const now = Date.now();
			const appDir = app();
			if (!force && tunedAt && now - tunedAt < DAY && tunedAt >= now - os.uptime() * 1000) {
				return done && done();
			}
			tunedAt = now;
			prune(appDir);
			const childEnv = env.copy({ TUNE_PID: '' + process.pid, BASE: appDir });
			childProcess.execFile(
				'sh',
				[joinPath(gun(), 'lib', 'tune.sh'), 'tune'],
				{ env: childEnv, timeout: 60000, maxBuffer: 1e6 },
				() => {
					if (done) {
						done();
					}
				}
			);
		} catch (error) {
			if (done) {
				done();
			}
		}
	}

	// Delete old crash reports and logs from the app folder. Returns how many files were removed.
	function prune(dir, opt) {
		const baseDir = dir || app();
		const now = (opt && opt.now) || Date.now();
		let removed = 0;
		try {
			const crashDir = joinPath(baseDir, '.crash');
			const list = fs.readdirSync(crashDir);
			let i;
			for (i = 0; i < list.length; i++) {
				const file = list[i];
				if (file.slice(-5) === '.json' || file.slice(-7) === '.v8.log') {
					removeOld(joinPath(crashDir, file), 30);
				}
			}
		} catch (error) {}
		removeOld(joinPath(baseDir, '.relay.log.old'), 14);
		try {
			const names = fs.readdirSync(baseDir);
			let j;
			for (j = 0; j < names.length; j++) {
				const name = names[j];
				if (name.indexOf('isolate-') === 0 && name.slice(-4) === '.log') {
					removeOld(joinPath(baseDir, name), 7);
				}
			}
		} catch (error) {}
		return removed;

		// Delete a regular file (never a link) when it is older than `days`.
		function removeOld(file, days) {
			try {
				const stat = fs.lstatSync(file);
				if (!stat || !stat.isFile() || stat.isSymbolicLink()) {
					return;
				}
				const modifiedAt = +stat.mtimeMs || +stat.mtime || 0;
				if (modifiedAt && now - modifiedAt > days * DAY) {
					fs.unlinkSync(file);
					removed++;
				}
			} catch (error) {}
		}
	}

	// Renew the TLS certificate with examples/https.sh, at most once a day. Calls callback(true) when
	// the certificate changed; a relay that is restarted automatically then exits to load it.
	function renew(persisted, callback) {
		try {
			const file = env.cert;
			const modifiedBefore = modifiedTime(file);
			// No certificate yet: the daily job must not run https.sh (no node/openssl checks on a laptop).
			if (!modifiedBefore) {
				return callback && callback(false);
			}
			const script = joinPath(demo(), 'https.sh');
			if (!fs.existsSync(script)) {
				return callback && callback(false);
			}
			const now = Date.now();
			if (persisted && now - (persisted.renewed || 0) < DAY) {
				return callback && callback(false);
			}
			if (persisted) {
				persisted.renewed = now;
			}
			childProcess.execFile(
				'sh',
				[script],
				{ env: env.copy({ HOME: env.HOME, NODE_BIN: process.execPath }), timeout: 600000, maxBuffer: 1e7 },
				() => {
					try {
						if (modifiedTime(file) === modifiedBefore) {
							return callback && callback(false);
						}
						console.log('TLS cert renewed, restart to use it.');
						if (callback) {
							callback(true);
						}
						if (env.live) {
							process.exit(0);
						}
					} catch (error) {
						if (callback) {
							callback(false);
						}
					}
				}
			);
		} catch (error) {
			if (callback) {
				callback(false);
			}
		}
	}

	// Make the relay start again after a reboot: tune the OS, then use systemd when possible, else cron.
	// Nothing is installed when another relay of this app already runs on a given port.
	function setup(done, pid, port) {
		const appDir = app();
		const entryFile = entry();
		const tuneScript = joinPath(gun(), 'lib', 'tune.sh');
		const alreadyRunning = !!(port && isRunning(appDir, pid));
		if (pid && !alreadyRunning) {
			writePidFile(appDir, pid);
		}
		const childEnv = env.copy(
			{ BASE: appDir },
			entryFile ? { NODE_ENTRY: entryFile } : null,
			pid ? { TUNE_PID: '' + pid } : null
		);
		childProcess.execFile(
			'sh',
			[tuneScript, 'tune'],
			{ env: childEnv, timeout: 60000, maxBuffer: 1e6 },
			() => {
				if (alreadyRunning || hasUnit() || installUnit()) {
					return done && done();
				}
				// On macOS cron needs admin permission, so only do it when that was allowed before.
				if (process.platform === 'darwin') {
					if (!adminFlag(appDir)) {
						return done && done();
					}
					console.log('you previously set system admin permissions on');
				}
				childProcess.execFile(
					'sh',
					[tuneScript, 'cron'],
					{ env: childEnv, timeout: 60000, maxBuffer: 1e6 },
					() => {
						if (done) {
							done();
						}
					}
				);
			}
		);
	}

	// Read the `.admin` flag file of the app, or create it when `enable` is set.
	function adminFlag(dir, enable) {
		try {
			const file = joinPath(dir || app(), '.admin');
			if (enable) {
				fs.writeFileSync(file, '1');
				return true;
			}
			return fs.existsSync(file);
		} catch (error) {
			return false;
		}
	}

	// Write the process id of the relay (the cluster master, when we are a worker) to .relay.pid.
	function writePidFile(dir, pid) {
		try {
			const relayPid = pid || (cluster.isWorker && process.ppid > 1 ? process.ppid : process.pid);
			fs.writeFileSync(joinPath(dir || app(), '.relay.pid'), '' + relayPid);
		} catch (error) {}
	}

	// Install and enable the systemd relay.service (root only), and restart it when `startNow` is set.
	// Returns false when systemd cannot be used.
	function installUnit(startNow) {
		try {
			if (process.getuid && process.getuid() !== 0) {
				return false;
			}
			if (!fs.existsSync('/run/systemd/system')) {
				return false;
			}
			if (!hasUnit()) {
				const unitDir = unitDirs.find((dir) => fs.existsSync(dir));
				if (!unitDir) {
					return false;
				}
				const nodePath = process.execPath;
				let npmPath = '';
				const appDir = app();
				const gunDir = gun();
				const entryFile = entry();
				const examplesDir = demo();
				try {
					npmPath = childProcess
						.execFileSync('which', ['npm'], {
							encoding: 'utf8',
							env: env.copy(),
							stdio: ['ignore', 'pipe', 'ignore'],
							timeout: 2000
						})
						.trim();
				} catch (ignored) {}
				if (!npmPath) {
					npmPath = joinPath(path.dirname(nodePath), 'npm');
				}
				let unitText = fs.readFileSync(joinPath(examplesDir, 'relay.service'), 'utf8');
				let extraEnv = '';
				if (appDir !== gunDir) {
					extraEnv += '\nEnvironment=' + quoteForUnit('BASE=' + appDir);
				}
				if (entryFile) {
					extraEnv += '\nEnvironment=' + quoteForUnit('NODE_ENTRY=' + entryFile);
				}
				if (extraEnv) {
					unitText = unitText.replace('[Service]', () => '[Service]' + extraEnv);
				}
				unitText +=
					'\nWorkingDirectory=' +
					appDir.replace(/%/g, '%%') +
					'\n\nExecStart=' +
					startCommand(appDir, nodePath, npmPath, entryFile) +
					'\n';
				fs.writeFileSync(joinPath(unitDir, 'relay.service'), unitText, { mode: 0o644 });
				childProcess.execFileSync('systemctl', ['daemon-reload'], {
					env: env.copy(),
					stdio: 'ignore',
					timeout: 5000
				});
				childProcess.execFileSync('systemctl', ['enable', 'relay'], {
					env: env.copy(),
					stdio: 'ignore',
					timeout: 5000
				});
			}
			if (startNow) {
				childProcess.execFileSync('systemctl', ['restart', 'relay'], {
					env: env.copy(),
					stdio: 'ignore',
					timeout: 5000
				});
			}
			return true;
		} catch (error) {
			return false;
		}
	}

	// Command line that starts the app: `npm start` when that script runs the entry file, else the
	// entry file, else the package's main, index.js or server.js, else examples/http.js. For ExecStart in a
	// systemd unit.
	function startCommand(dir, nodePath, npmPath, file) {
		let baseDir = dir || app();
		const gunDir = gun();
		const examplesDir = demo();
		let entryFile = file || entry();
		let pkg = null;
		try {
			baseDir = fs.realpathSync(path.resolve(baseDir));
		} catch (error) {
			baseDir = path.resolve(baseDir);
		}
		if (entryFile) {
			try {
				entryFile = fs.realpathSync(path.resolve(entryFile));
			} catch (error) {
				entryFile = path.resolve(entryFile);
			}
		}
		try {
			pkg = JSON.parse(fs.readFileSync(joinPath(baseDir, 'package.json'), 'utf8'));
		} catch (error) {}
		const startScript = pkg && pkg.scripts && typeof pkg.scripts.start === 'string' ? pkg.scripts.start : '';
		const useNpm = !!(startScript && npmPath && fs.existsSync(npmPath));
		let npmRunsEntry = !entryFile || baseDir === gunDir || entryFile === joinPath(examplesDir, 'http.js');
		if (!npmRunsEntry && useNpm) {
			npmRunsEntry =
				startScript.indexOf(path.basename(entryFile)) >= 0 ||
				startScript.indexOf(path.relative(baseDir, entryFile)) >= 0 ||
				(pkg && typeof pkg.main === 'string' && pkg.main && path.resolve(baseDir, pkg.main) === entryFile) ||
				(entryFile === joinPath(baseDir, 'index.js') && /\bnode\s+\.(?:\s|$)/.test(startScript));
		}
		if (useNpm && npmRunsEntry) {
			return command(nodePath, npmPath) + ' start';
		}
		if (entryFile && fs.existsSync(entryFile)) {
			return command(nodePath, entryFile);
		}
		if (useNpm) {
			return command(nodePath, npmPath) + ' start';
		}
		if (baseDir !== gunDir) {
			if (pkg && typeof pkg.main === 'string' && pkg.main) {
				const mainFile = path.resolve(baseDir, pkg.main);
				if (fs.existsSync(mainFile)) {
					return command(nodePath, mainFile);
				}
			}
			let i;
			const list = ['index.js', 'server.js'];
			for (i = 0; i < list.length; i++) {
				const candidate = joinPath(baseDir, list[i]);
				if (fs.existsSync(candidate)) {
					return command(nodePath, candidate);
				}
			}
		}
		return command(nodePath, joinPath(examplesDir, 'http.js'));
	}

	// Join the words of an ExecStart line, quoted where needed. There, $ starts a variable.
	function command(...words) {
		return words
			.map((word) => (/^[\w./@:+,-]+$/.test(word) ? word : quoteForUnit(word).replace(/\$/g, '$$$$')))
			.join(' ');
	}
	// Quote a value in a systemd unit, where spaces separate values and % starts a specifier.
	function quoteForUnit(text) {
		return '"' + text.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%') + '"';
	}

	// The code that proves that someone may read the relay's log. It lasts until the relay restarts.
	const setupCode = Object.create(null);
	setupCode.show = function () {
		const now = Date.now();
		setupCode.text = setupCode.text || crypto.randomBytes(8).toString('hex');
		if (setupCode.shownAt && now - setupCode.shownAt < 1000 * 60) {
			return;
		}
		setupCode.shownAt = now;
		console.log('Setup code, to create a TLS certificate from the stats page: ' + setupCode.text);
	};
	setupCode.matches = function (given) {
		if (!setupCode.text || typeof given !== 'string') {
			return false;
		}
		const expected = Buffer.from(setupCode.text);
		const received = Buffer.from(given.trim());
		return received.length === expected.length && crypto.timingSafeEqual(received, expected);
	};

	// Is there a local certificate, or is TLS already handled in front of us?
	function hasCert(file, peer) {
		return fs.existsSync(file) || behindTls(peer);
	}

	// Get a TLS certificate for a domain with examples/https.sh. Calls callback(error, info).
	// On success a relay that is restarted automatically exits, so that it starts with HTTPS.
	function cert(opt, callback) {
		try {
			opt = opt || {};
			const email = is(opt, 'email') || '';
			const domain = is(opt, 'domain') || '';
			if (!email || !domain) {
				return callback && callback('Domain/email missing, use `location.hostname`!');
			}
			if (!valid.email(email) || !valid.domain(domain)) {
				return callback && callback('Invalid domain or email.');
			}
			const file = is(opt, 'cert') || env.cert;
			if (hasCert(file, opt.peer)) {
				return callback && callback('Cert already exists.');
			}
			if (certBusy) {
				return callback && callback('Cert generation already in progress.');
			}
			certBusy = 1;
			const appDir = app();
			const gunDir = gun();
			const examplesDir = demo();
			try {
				// For the crash reports of lib/exit.js. A hidden file, because the app folder can be public.
				fs.writeFile(joinPath(appDir, '.email'), email, { flag: 'wx', mode: 0o600 }, noop);
			} catch (error) {}
			const publicDir =
				is(opt, 'WWW') || env.WWW || env.PUBLIC_DIR || (appDir !== gunDir ? appDir : examplesDir);
			const childEnv = env.copy({
				EMAIL: email,
				DOMAIN: domain,
				WWW: publicDir,
				HOME: env.HOME,
				NODE_BIN: process.execPath
			});
			childProcess.execFile(
				'sh',
				[joinPath(examplesDir, 'https.sh')],
				{ env: childEnv, timeout: 600000, maxBuffer: 1e7 },
				(error, out, err) => {
					certBusy = 0;
					try {
						if (!error && fs.existsSync(file)) {
							env.HTTPS_CERT = file;
							env.HTTPS_KEY = env.key;
							if (callback) {
								callback(null, { cert: file, key: env.HTTPS_KEY, out, err, run: 1 });
							}
							if (process.platform === 'darwin') {
								adminFlag(appDir, 1);
								setup(() => {
									if (env.live) {
										setTimeout(() => {
											process.exit(0);
										}, 999);
									}
								});
								if (!env.live) {
									console.log('TLS cert ready, restart to use it.');
								}
								return;
							}
							if (env.live) {
								setTimeout(() => {
									process.exit(0);
								}, 999);
							} else {
								console.log('TLS cert ready, restart to use it.');
							}
							return;
						}
					} catch (ignored) {}
					if (callback) {
						callback(error || 'Cert generation failed.', { out, err, run: 1 });
					}
				}
			);
		} catch (error) {
			certBusy = 0;
			if (callback) {
				callback('' + error);
			}
		}
	}

	// Automatic updates are only for a relay that runs gun's own examples/http.js from an unmodified git
	// checkout, is restarted automatically, and did not turn off `service` or pin a `version`.
	function canAutoUpdate(opt) {
		if (is(opt, 'service') === false || is(opt, 'version')) {
			return false;
		}
		if (!env.live) {
			return false;
		}
		const gunDir = gun();
		const appDir = app();
		const entryFile = entry();
		if (appDir !== gunDir || entryFile !== joinPath(gunDir, 'examples', 'http.js')) {
			return false;
		}
		if (!fs.existsSync(joinPath(gunDir, '.git'))) {
			return false;
		}
		return isClean(gunDir);
	}

	// True when the git checkout has no local changes. An app without git that uses gun as a dependency
	// also counts as clean.
	function isClean(dir) {
		try {
			const gunDir = dir || gun();
			const appDir = app();
			if (fs.existsSync(joinPath(gunDir, '.git'))) {
				const status = childProcess.execFileSync('git', ['status', '--porcelain'], {
					cwd: gunDir,
					encoding: 'utf8',
					env: env.copy(),
					stdio: ['ignore', 'pipe', 'ignore'],
					timeout: 2000
				});
				return !status.trim();
			}
			if (appDir !== gunDir) {
				if (fs.existsSync(joinPath(appDir, '.git'))) {
					const appStatus = childProcess.execFileSync('git', ['status', '--porcelain'], {
						cwd: appDir,
						encoding: 'utf8',
						env: env.copy(),
						stdio: ['ignore', 'pipe', 'ignore'],
						timeout: 2000
					});
					return !appStatus.trim();
				}
				return true;
			}
			return false;
		} catch (error) {
			return false;
		}
	}

	// Install a version of gun (the latest when empty): examples/install.sh for a git checkout or
	// standalone copy, npm when gun is a dependency of the app.
	function pull(version, callback) {
		const gunDir = gun();
		const appDir = app();
		if (fs.existsSync(joinPath(gunDir, '.git')) || appDir === gunDir) {
			const childEnv = env.copy({ VERSION: version || '', EXIT: '1' });
			return childProcess.execFile(
				'sh',
				[joinPath(demo(), 'install.sh')],
				{ cwd: gunDir, env: childEnv, timeout: 600000, maxBuffer: 1e7 },
				callback
			);
		}
		const nodeDir = path.dirname(process.execPath);
		let npmPath = joinPath(nodeDir, 'npm');
		if (!fs.existsSync(npmPath)) {
			npmPath = 'npm';
		}
		const npmArgs = version
			? ['install', '--no-audit', '--no-fund', 'gun@' + version]
			: ['update', '--no-audit', '--no-fund', 'gun'];
		const childEnv = env.copy({ PATH: nodeDir + path.delimiter + (env.PATH || '') });
		return childProcess.execFile(
			npmPath,
			npmArgs,
			{ cwd: appDir, env: childEnv, timeout: 600000, maxBuffer: 1e7 },
			callback
		);
	}

	// Start a relay in the background and exit this process. With a port or arguments it just starts
	// one; otherwise it sets up the service and starts that.
	function up(args) {
		const list = Array.isArray(args) ? args.slice() : args ? ['' + args] : [];
		const port =
			(/^\d{1,5}$/.test(list[0] || '') ? list[0] : '') ||
			(/^\d{1,5}$/.test(env.PORT || '') ? '' + env.PORT : '');
		setTimeout(() => {
			if (port || list.length) {
				up.run(list, port);
				return setTimeout(() => {
					process.exit(0);
				}, 500).unref();
			}
			setup(() => {
				if (installUnit(true) || hasUnit()) {
					try {
						childProcess.execFileSync('systemctl', ['start', 'relay'], {
							env: env.copy(),
							stdio: 'ignore',
							timeout: 5000
						});
					} catch (error) {}
					return process.exit(0);
				}
				try {
					const appDir = app();
					const entryFile = entry();
					const childEnv = env.copy({ BASE: appDir }, entryFile ? { NODE_ENTRY: entryFile } : null);
					childProcess
						.spawn('sh', [joinPath(gun(), 'lib', 'tune.sh')], {
							detached: true,
							stdio: 'ignore',
							env: childEnv
						})
						.unref();
				} catch (error) {}
				setTimeout(() => {
					process.exit(0);
				}, 500).unref();
			});
		}, 200);
	}
	// Start the relay detached, with its output appended to .relay.log.
	up.run = function (list, port) {
		try {
			const appDir = app();
			const entryFile = entry();
			const file = entryFile && fs.existsSync(entryFile) ? entryFile : joinPath(gun(), 'examples', 'http.js');
			const argv = [file].concat(list.length ? list : port ? [port] : []);
			const childEnv = env.copy(
				{ BASE: appDir },
				entryFile ? { NODE_ENTRY: entryFile } : null,
				port ? { PORT: '' + port } : null
			);
			let logTarget = 'ignore';
			try {
				logTarget = fs.openSync(joinPath(appDir, '.relay.log'), 'a');
			} catch (ignored) {
				logTarget = 'ignore';
			}
			childProcess
				.spawn(process.execPath, argv, {
					cwd: appDir,
					detached: true,
					stdio: ['ignore', logTarget, logTarget],
					env: childEnv
				})
				.unref();
			if (typeof logTarget === 'number') {
				try {
					fs.closeSync(logTarget);
				} catch (ignored) {}
			}
		} catch (error) {}
	};

	service.up = up;
	service.prune = prune;
	service.setup = setup;
	service.clean = isClean;
	service.start = startCommand;
	service.pull = pull;
	service.tune = tune;
	service.cert = cert;
	service.renew = renew;
	service.can = canAutoUpdate;
	service.guard = guard;
	module.exports = service;
	try {
		require('../gun').on('opt', function (root) {
			if (root.opt && root.opt.web) {
				guard(root.opt.web);
			}
			this.to.next(root);
		});
	} catch (error) {}

	// Handle a port that cannot be used: a worker exits with code 98 when another relay has the port
	// (lib/restart.js then stops), and a refused port below 1024 falls back to 8765.
	// Skipped when the app handles 'error' events on the server itself.
	function guard(web) {
		if (
			web.gun ||
			typeof web.on !== 'function' ||
			typeof web.listen !== 'function' ||
			web.listening ||
			(web.listenerCount && web.listenerCount('error'))
		) {
			return;
		}
		web.gun = 1;
		const isWorker = cluster.isWorker;
		if (isWorker) {
			process.on('uncaughtException', onUncaught);
		}
		web.on('error', onListenError);
		if (web.once) {
			web.once('listening', () => {
				if (web.removeListener) {
					web.removeListener('error', onListenError);
				}
				if (isWorker) {
					process.removeListener('uncaughtException', onUncaught);
				}
			});
		}

		function onListenError(err) {
			if (err && err.code === 'EADDRINUSE' && isWorker) {
				console.log('relay already on ' + (err.port || 'port'));
				return process.exit(98);
			}
			if (
				err &&
				(err.code === 'EACCES' || (err.code === 'EADDRINUSE' && !isWorker)) &&
				err.port &&
				err.port < 1024
			) {
				console.log('Port ' + err.port + ' unavailable (' + err.code + '), falling back to port 8765');
				return web.listen(8765);
			}
			if (web.listenerCount && web.listenerCount('error') > 1) {
				return;
			}
			throw err;
		}
		function onUncaught(err) {
			if (err && err.port === 80 && err.code === 'EACCES') {
				return console.log('Port 80 unavailable (EACCES), skipping redirect');
			}
			if (err && err.code === 'EADDRINUSE') {
				console.log('relay already on ' + (err.port || 'port'));
				return process.exit(98);
			}
			process.removeListener('uncaughtException', onUncaught);
			throw err;
		}
	}

	// Script mode, see the header. Gives up after a minute.
	if (require.main === module) {
		const timeLimit = setTimeout(() => {
			process.exit(0);
		}, 60000);
		if (timeLimit && timeLimit.unref) {
			timeLimit.unref();
		}
		try {
			if (process.argv[2] === 'up') {
				up(process.argv.slice(3));
			} else {
				const pid = +(process.argv[2] || 0);
				const port = process.argv[3] || '';
				setup(
					() => {
						clearTimeout(timeLimit);
						if (pid > 1 && entry()) {
							try {
								process.kill(pid, 0);
								return require('./shunt')(entry(), { pid, exit: 1, ms: 15000 });
							} catch (error) {}
						}
						process.exit(0);
					},
					pid,
					port
				);
			}
		} catch (error) {}
	}

	// One header of the request that opened the peer's socket, or ''.
	function headerOf(peer, name) {
		const wire = peer && peer.wire;
		const headers = (wire && (wire.headers || (wire.upgradeReq && wire.upgradeReq.headers))) || null;
		return (headers && Object.prototype.hasOwnProperty.call(headers, name) && headers[name]) || '';
	}
	function behindTls(peer) {
		// Is TLS already handled in front of this relay, or by its own socket?
		const wire = peer && peer.wire;
		if (!wire) {
			return false;
		}
		const proto = ('' + headerOf(peer, 'x-forwarded-proto')).toLowerCase();
		if (proto.indexOf('https') >= 0) {
			return true;
		}
		if (/proto=https/i.test('' + headerOf(peer, 'forwarded'))) {
			return true;
		}
		if (/https/i.test('' + headerOf(peer, 'cf-visitor'))) {
			return true;
		}
		if (('' + headerOf(peer, 'x-forwarded-ssl')).toLowerCase() === 'on') {
			return true;
		}
		if (('' + headerOf(peer, 'front-end-https')).toLowerCase() === 'on') {
			return true;
		}
		const socket = wire._socket || wire.socket || (wire.upgradeReq && wire.upgradeReq.socket);
		return !!(socket && socket.encrypted);
	}

	// Input checks. These values reach shell scripts and npm, so they are strict.
	valid = Object.create(null);
	valid.domain = function (domain) {
		return (
			typeof domain === 'string' &&
			domain.length <= 253 &&
			/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(domain) &&
			!/^\d+\.\d+\.\d+\.\d+$/.test(domain) &&
			!/\.(?:local|internal|localhost)$/i.test(domain)
		);
	};
	valid.email = function (email) {
		return (
			typeof email === 'string' &&
			email.length <= 254 &&
			/^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/i.test(email)
		);
	};
	valid.version = function (version) {
		return (
			typeof version === 'string' &&
			(!version ||
				(version.length <= 64 &&
					/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,63}$/.test(version) &&
					version.indexOf('..') < 0))
		);
	};
	// Folders and entry file; read from env each time because the app can move (see lib/shunt.js).
	function gun() {
		return env.gun || path.resolve(__dirname, '..');
	}
	function app() {
		return env.app || gun();
	}
	function demo() {
		return joinPath(gun(), 'examples');
	}
	function entry() {
		return env.entry || '';
	}
	// Does the process in the app's .relay.pid still run? False for ourselves and for `ownPid`.
	function isRunning(dir, ownPid) {
		try {
			const relayPid = +fs.readFileSync(joinPath(dir, '.relay.pid'), 'utf8').trim();
			if (!relayPid || relayPid === ownPid || relayPid === process.pid) {
				return false;
			}
			process.kill(relayPid, 0);
			return true;
		} catch (error) {
			return false;
		}
	}

	// Is a relay.service unit installed?
	function hasUnit() {
		try {
			return unitDirs.some((dir) => fs.existsSync(joinPath(dir, 'relay.service')));
		} catch (error) {
			return false;
		}
	}
	// Modification time of a file in milliseconds, undefined when it does not exist.
	function modifiedTime(file) {
		try {
			return +fs.statSync(file).mtime;
		} catch (error) {}
	}
})();
