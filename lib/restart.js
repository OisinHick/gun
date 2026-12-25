// gun/lib/restart.js: keeps a relay alive from the cluster master. Used as
// `cluster.on('exit', require('gun/lib/restart'))`; see examples/http.js.
//
// Exports exit(worker, code, signal): forks a new worker when one stops, and starts lib/exit.js to
// report a crash. exit.tty is the keyboard handler. Requiring it in a cluster master also hooks the
// first fork, which starts lib/service.js and takes over CTRL+C.
//
// WARNING: do not run this file for a test, it starts processes that change the system.
(function () {
	let port;
	let extra;
	let onAllStopped;
	let rawMode;
	let stopping;
	let root;
	// Keep the dependencies of the master minimal (`cluster`, `child_process`, `path` only) so that it
	// never blocks or crashes. Ideally this is just `cluster.fork() && report()`, but it also has to
	// A) tell when CTRL+C means quit, and stop when the port is taken,
	// B) start the separate process that reports a crash.
	const cluster = require('cluster');
	const childProcess = require('child_process');
	const path = require('path');
	const hasOwn = Object.prototype.hasOwnProperty;
	root = path.join(__dirname, '..');
	const modulesDir = path.sep + 'node_modules' + path.sep;
	let entry = '';
	let canManage = false;
	stopping = false;
	rawMode = false;
	onAllStopped = null;
	extra = process.argv.slice(2);
	const envPort = process.env && hasOwn.call(process.env, 'PORT') ? process.env.PORT : '';
	port = /^\d+$/.test(extra[0] || '') ? extra[0] : /^\d+$/.test(envPort || '') ? '' + envPort : '';

	// Only manage real applications: gun's own examples/http.js, or a script outside node_modules.
	try {
		entry = (cluster.settings && cluster.settings.exec) || (require.main && require.main.filename) || '';
		if (entry) {
			entry = path.resolve(entry);
		}
		canManage = !!(
			entry &&
			(entry === path.join(root, 'examples', 'http.js') || entry.indexOf(modulesDir) < 0)
		);
	} catch (error) {}

	if (cluster.isMaster && canManage) {
		process.env.NODE_RETRY = '1';
		process.env.NODE_ENTRY = entry;
		cluster.once('fork', () => {
			hookSignals();
			// The service handles real system restarts, beyond what we can do in node alone.
			runDetached(path.join(root, 'lib', 'service.js'), ['' + process.pid].concat(port ? [port] : []));
		});
	}

	// Handler of the cluster 'exit' event.
	function exit(worker, code, signal) {
		try {
			if (stopping) {
				if (onAllStopped && !Object.keys(cluster.workers || {}).length) {
					onAllStopped();
				}
				return;
			}
			if (code === 98) {
				// 98 comes from lib/service.js: the port is already taken by another relay, so stop cleanly.
				stopping = true;
				releaseTerminal();
				return process.exit(0);
			}
			// Keep the relay alive: always fork again.
			cluster.fork();
			// A clean exit needs no crash report.
			if (worker && !code && !signal) {
				return;
			}
			const pid =
				(worker && worker.process && worker.process.pid) || (typeof worker === 'number' ? worker : 0);
			runDetached(path.join(root, 'lib', 'exit.js'), [
				'crash',
				'' + pid,
				'' + (code || ''),
				'' + (signal || '')
			]);
		} catch (error) {
			console.log(error);
		}
	}
	exit.tty = tty;
	module.exports = exit;

	// Handle stop signals, and read the keyboard when we own the terminal.
	function hookSignals() {
		try {
			process.on('exit', releaseTerminal);
			process.on('SIGTERM', () => {
				stopRelay(false);
			});
			process.on('SIGHUP', () => {
				stopRelay(false);
			});
			const onKey = tty({
				stop: function () {
					stopRelay(true);
				},
				keep
			});
			if (
				process.stdin &&
				process.stdin.isTTY &&
				process.stdout &&
				process.stdout.isTTY &&
				typeof process.stdin.setRawMode === 'function' &&
				inForeground()
			) {
				try {
					process.stdin.setRawMode(true);
					rawMode = true;
					process.stdin.resume();
					process.stdin.on('data', onKey);
				} catch (error) {
					releaseTerminal();
				}
			}
			// In raw mode CTRL+C arrives as a key press instead of SIGINT.
			process.on('SIGINT', () => {
				if (rawMode) {
					return;
				}
				if (process.stdin && process.stdin.isTTY) {
					onKey('\x03');
				} else {
					stopRelay(false);
				}
			});
		} catch (error) {
			console.log(error);
		}
	}

	// Create the key handler. CTRL+C (or CTRL+D, CTRL+\) twice within options.ms calls options.stop();
	// once and then 'q' calls options.keep(). It returns what it did: 'stop', 'arm', 'keep', 'drop'
	// (any other key disarms) or '' (ignored).
	function tty(options) {
		let armed = false;
		let disarmTimer = null;
		const print = (options && options.say) || console.log;
		const timeoutMs = (options && options.ms) || 10000;
		return function onKey(input) {
			const text = '' + (input || '');
			if (text === '\x03' || text === '\x04' || text === '\x1c') {
				if (armed) {
					armed = false;
					clearTimeout(disarmTimer);
					options.stop();
					return 'stop';
				}
				armed = true;
				clearTimeout(disarmTimer);
				disarmTimer = setTimeout(() => {
					armed = false;
				}, timeoutMs);
				if (disarmTimer && disarmTimer.unref) {
					disarmTimer.unref();
				}
				print("\nCTRL+C again to stop GUN relay & exit.\nOr press 'q' to quit shell & keep relay alive.");
				return 'arm';
			}
			if (!armed) {
				return '';
			}
			armed = false;
			clearTimeout(disarmTimer);
			if (text === 'q' || text === 'Q') {
				options.keep();
				return 'keep';
			}
			print('resuming');
			return 'drop';
		};
	}

	// Stop the workers and exit. With `pause`, lib/exit.js also pauses the relay service.
	function stopRelay(pause) {
		stopWorkers(() => {
			if (pause) {
				runDetached(path.join(root, 'lib', 'exit.js'), ['pause']);
			}
			process.exit(0);
		});
	}

	// Leave the terminal but keep the relay: start it again in the background, then exit.
	function keep() {
		try {
			console.log('stop it later: npx gun stop' + (port ? ' ' + port : ''));
			stopWorkers(() => {
				const args = ['up'].concat(extra.length ? extra : port ? [port] : []);
				const env = Object.assign(Object.create(null), process.env, port ? { PORT: port } : null);
				runDetached(path.join(root, 'lib', 'service.js'), args, env);
				process.exit(0);
			});
		} catch (error) {
			console.log(error);
		}
	}

	// Ask all workers to stop; calls callback when they are gone, or after 1.5 seconds.
	function stopWorkers(callback) {
		let timer;
		stopping = true;
		releaseTerminal();
		const workerIds = Object.keys(cluster.workers || {});
		let i;
		if (!workerIds.length) {
			return callback && callback();
		}
		timer = setTimeout(
			(onAllStopped = function () {
				onAllStopped = null;
				clearTimeout(timer);
				if (callback) {
					callback();
				}
			}),
			1500
		);
		if (timer && timer.unref) {
			timer.unref();
		}
		for (i = 0; i < workerIds.length; i++) {
			try {
				cluster.workers[workerIds[i]].kill('SIGTERM');
			} catch (error) {}
		}
	}

	// Give the keyboard back to the shell.
	function releaseTerminal() {
		if (!rawMode) {
			return;
		}
		rawMode = false;
		try {
			process.stdin.setRawMode(false);
		} catch (error) {}
		try {
			process.stdin.pause();
		} catch (error) {}
	}

	// Run a node script in the background, independent of this process.
	function runDetached(file, args, env) {
		try {
			childProcess
				.spawn(process.execPath, [file].concat(args || []), {
					detached: true,
					stdio: 'ignore',
					env: Object.assign(Object.create(null), env || process.env)
				})
				.unref();
		} catch (error) {
			console.log(error);
		}
	}

	// Is this process in the foreground of its terminal? True when that cannot be determined.
	function inForeground() {
		try {
			if (process.platform === 'win32') {
				return true;
			}
			const state = childProcess
				.execFileSync('ps', ['-o', 'stat=', '-p', '' + process.pid], {
					encoding: 'utf8',
					env: Object.assign(Object.create(null), process.env),
					stdio: ['ignore', 'pipe', 'ignore'],
					timeout: 1000
				})
				.trim();
			return !state || state.indexOf('+') >= 0;
		} catch (error) {
			return true;
		}
	}
})();
