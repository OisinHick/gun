#!/usr/bin/env node
// gun/lib/exit.js: the `gun` command (package.json `bin`), and the crash reporter of lib/restart.js.
//
//   gun [port] | gun start [args]   run examples/http.js in the foreground
//   gun ls (or any other word)      list the running relays and what keeps them alive
//   gun stop [pid|port|all]         stop a relay, and its systemd / cron keep-alive
//   gun pause                       only turn off the keep-alive
//   gun drop | gun uncron           only remove the cron entry
//   gun crash <pid> <code> <signal> write a crash report (used internally)
//
// Exports {run, check, list, stop, drop, live, pick, pause, keys, boot}.
// WARNING: do not run this file for a test, it stops processes and changes systemd and cron.
(function () {
	let valid;
	let cron;
	const childProcess = require('child_process');
	const fs = require('fs');
	const os = require('os');
	const path = require('path');
	const joinPath = path.join;
	const env = require('./env');
	const is = env.is;
	const MENU_KEYS = '123456789abcdefghijklmnopqrstuvwxyz';
	const UNIT_FILES = [
		'/etc/systemd/system/relay.service',
		'/lib/systemd/system/relay.service',
		'/usr/lib/systemd/system/relay.service'
	];

	// Start examples/http.js as a child process and pass signals and the exit code through.
	function boot(args, opt) {
		const gunDir = gun();
		const appDir = app();
		const nodeArgs = [joinPath(gunDir, 'examples', 'http.js')].concat(args || []);
		const port = args && /^\d+$/.test(args[0] || '') ? args[0] : '';
		const childEnv = env.copy(appDir !== gunDir ? { BASE: appDir } : null, port ? { PORT: port } : null);
		const spawnOpt = { cwd: appDir, stdio: 'inherit', env: childEnv };
		const customRun = is(opt, 'run');
		if (customRun) {
			return customRun(process.execPath, nodeArgs, spawnOpt);
		}
		const child = childProcess.spawn(process.execPath, nodeArgs, spawnOpt);
		process.on('SIGINT', noop);
		process.on('SIGTERM', () => {
			try {
				child.kill('SIGTERM');
			} catch (error) {}
		});
		process.on('SIGHUP', () => {
			try {
				child.kill('SIGHUP');
			} catch (error) {}
		});
		child.on('exit', (code, signal) => process.exit(typeof code === 'number' ? code : signal ? 1 : 0));
		return child;
	}

	// Write a crash report to <dir>/.crash, together with the V8 log if there is one, and mail it.
	// Returns the report.
	function reportCrash(dir, pid, code, signal) {
		const now = new Date();
		const reportId = stamp(now);
		const crashDir = joinPath(dir, '.crash');
		const v8Log = findV8Log(dir, pid);
		let dumpUrl = '';
		try {
			fs.mkdirSync(crashDir, { recursive: true, mode: 0o700 });
		} catch (error) {
			try {
				fs.mkdirSync(crashDir, 0o700);
			} catch (ignored) {}
		}
		// Moving fails across file systems; then copy and delete.
		if (v8Log) {
			const source = joinPath(dir, v8Log);
			const target = joinPath(crashDir, reportId + '.v8.log');
			try {
				fs.renameSync(source, target);
				dumpUrl = '/gun/.crash/' + reportId + '.v8.log';
			} catch (error) {
				try {
					if (fs.copyFileSync) {
						fs.copyFileSync(source, target);
					} else {
						fs.writeFileSync(target, fs.readFileSync(source));
					}
					fs.unlinkSync(source);
					dumpUrl = '/gun/.crash/' + reportId + '.v8.log';
				} catch (innerError) {}
			}
		}
		const report = {
			id: reportId,
			at: now.toISOString(),
			pid: pid || 0,
			code: code || '',
			sig: signal || '',
			host: os.hostname(),
			node: process.version,
			os: process.platform + '/' + process.arch,
			up: os.uptime(),
			load: os.loadavg(),
			mem: { total: os.totalmem(), free: os.freemem() },
			stats: readStats(dir),
			report: '/gun/.crash/' + reportId + '.json',
			dump: dumpUrl
		};
		try {
			fs.writeFileSync(joinPath(crashDir, reportId + '.json'), JSON.stringify(report, null, 2), {
				mode: 0o600
			});
		} catch (error) {}
		trimReports(crashDir);
		mailReport(dir, crashDir, report);
		return report;
	}

	// Handler for a cluster 'exit' event: report the crash from a separate process.
	function check(worker, code, signal) {
		try {
			if (worker && !code && !signal) {
				return;
			}
			const pid = is(worker, 'process', 'pid') || (typeof worker === 'number' ? worker : 0);
			childProcess
				.spawn(process.execPath, [__filename, 'crash', '' + pid, '' + (code || ''), '' + (signal || '')], {
					detached: true,
					stdio: 'ignore',
					env: env.copy()
				})
				.unref();
		} catch (error) {}
	}

	// Stop relays. `target` is 'all', a pid or port, or empty for the only relay running (with several,
	// ask which). Calls options.done(count); also returns the count when it did not have to ask.
	function stop(target, dir, opt) {
		let stopped;
		const baseDir = dir || app();
		const exampleFile = joinPath(dir ? baseDir : gun(), 'examples', 'http.js');
		stopped = 0;
		let relays;
		let i;
		const done = is(opt, 'done');
		const force = is(opt, 'force');
		if (target === 'all') {
			relays = list();
			for (i = 0; i < relays.length; i++) {
				if (terminate(relays[i].pid)) {
					stopped++;
				}
			}
			try {
				fs.unlinkSync(joinPath(baseDir, '.relay.pid'));
			} catch (error) {}
			pause(
				'all',
				force,
				() => {
					if (done) {
						done(stopped);
					}
				},
				opt
			);
			return stopped;
		}
		if (target && /^\d+$/.test(target)) {
			const number = +target;
			relays = list();
			let savedPid = 0;
			try {
				savedPid = +fs.readFileSync(joinPath(baseDir, '.relay.pid'), 'utf8').trim() || 0;
			} catch (error) {}
			const found =
				relays.find((relay) => relay.pid === number || relay.kid === number) ||
				relays.find((relay) => relay.port === number);
			// Only stop a relay: the number may belong to any other process.
			const pid = found ? found.pid : number === savedPid ? savedPid : 0;
			stopped = terminate(pid) ? 1 : 0;
			if (stopped && pid === savedPid) {
				try {
					fs.unlinkSync(joinPath(baseDir, '.relay.pid'));
				} catch (error) {}
			}
			if (done) {
				done(stopped);
			}
			return stopped;
		}
		relays = list();
		if (relays.length > 1) {
			pick(
				relays,
				Object.assign({}, opt, {
					all: function (count) {
						try {
							fs.unlinkSync(joinPath(baseDir, '.relay.pid'));
						} catch (error) {}
						pause(
							'all',
							force,
							() => {
								if (done) {
									done(count);
								}
							},
							opt
						);
					}
				})
			);
			return 0;
		}
		if (relays.length === 1 && terminate(relays[0].pid)) {
			stopped++;
		}
		try {
			const savedPid = +fs.readFileSync(joinPath(baseDir, '.relay.pid'), 'utf8').trim();
			if (savedPid && (!relays.length || savedPid !== relays[0].pid) && terminate(savedPid)) {
				stopped++;
			}
		} catch (error) {}
		try {
			fs.unlinkSync(joinPath(baseDir, '.relay.pid'));
		} catch (error) {}
		// Nothing stopped yet: look for a relay of this app by its command or working folder.
		if (!stopped) {
			for (i = 0; i < relays.length; i++) {
				if (relays[i].cmd.indexOf(exampleFile) >= 0 || workingDir(relays[i].pid) === path.resolve(baseDir)) {
					if (terminate(relays[i].pid)) {
						stopped++;
					}
				}
			}
		}
		pause(
			baseDir,
			force,
			() => {
				if (done) {
					done(stopped);
				}
			},
			opt
		);
		return stopped;
	}

	// Turn off the keep-alive (systemd and cron) for `dir`, or for 'all'. When there is a TLS
	// certificate this is likely a production server, so ask first unless `force` is set.
	// Calls callback(true) when it was turned off and callback(false) when it was kept.
	function pause(dir, force, callback, opt) {
		let baseDir;
		let appDir;
		appDir = app();
		baseDir = dir === 'all' ? appDir : dir || appDir;
		const certFile = findCert(baseDir);
		const say = is(opt, 'say') || console.log;
		let option = is(opt, 'tty');
		const hasTerminal = option !== undefined ? option : !!(process.stdin && process.stdin.isTTY);
		if (!certFile || force) {
			return apply();
		}
		say(
			'WARNING: HTTPS cert (' +
				certFile +
				') detected — this relay is likely connected to a live production server!\nDisabling systemd/cron will stop automatic restarts on reboot or crash.'
		);
		option = is(opt, 'ask');
		const question = typeof option === 'function' ? option : callback && hasTerminal ? ask : null;
		if (!question) {
			say('Refusing to disable systemd/cron automatically because HTTPS certs exist.');
			if (callback) {
				callback(false);
			}
			return false;
		}
		question('Disable systemd/cron keep-alive anyway? [y/N]: ', (answer) => {
			const reply = ('' + answer).toLowerCase();
			if (reply === 'y' || reply === 'yes') {
				return apply();
			}
			say('Kept systemd/cron keep-alive active.');
			if (callback) {
				callback(false);
			}
		});
		return false;

		function apply() {
			let changed = cron.drop(
				dir === 'all'
					? ['lib/tune.sh', 'examples/tune.sh']
					: baseDir === appDir
						? appDir
						: [joinPath(baseDir, 'lib', 'tune.sh'), joinPath(baseDir, 'examples', 'tune.sh')]
			);
			const unitInfo = unitState(dir === 'all' ? '' : baseDir);
			if (unitInfo.act && (dir === 'all' || unitInfo.same)) {
				try {
					childProcess.execFileSync('systemctl', ['stop', 'relay'], {
						env: env.copy(),
						stdio: 'ignore',
						timeout: 3000
					});
					changed = true;
				} catch (error) {}
			}
			if (callback) {
				callback(true);
			}
			return changed;
		}
	}

	// Menu to choose which of several relays to stop.
	function pick(items, opt) {
		let i;
		const say = is(opt, 'say') || console.log;
		const stopOne = is(opt, 'kill') || terminate;
		const done = is(opt, 'done');
		const onAll = is(opt, 'all');
		const customAsk = is(opt, 'ask');
		const lines = ['which? press:'];
		for (i = 0; i < items.length && i < MENU_KEYS.length; i++) {
			const key = MENU_KEYS[i];
			const relay = items[i];
			const extra =
				(relay.up ? 'up ' + relay.up : '') +
				(relay.kid ? (relay.up ? ', ' : '') + 'worker ' + relay.kid : '');
			lines.push(
				key +
					' = ' +
					relay.pid +
					(relay.port ? ' :' + relay.port : '') +
					(relay.dir ? ' ' + relay.dir : '') +
					(extra ? ' (' + extra + ')' : '')
			);
		}
		lines.push('0 = all');
		say(lines.join('\n'));
		(customAsk || ask)('Choice: ', (answer) => {
			const choice = ('' + (answer || '')).trim().toLowerCase();
			if (choice === '0' || choice === 'all') {
				let stopped = 0;
				for (i = 0; i < items.length; i++) {
					if (stopOne(items[i].pid)) {
						stopped++;
					}
				}
				if (onAll) {
					return onAll(stopped);
				}
				say(stopped + ' GUN relay(s) stopped.');
				if (done) {
					done(items);
				}
				return;
			}
			const index = MENU_KEYS.indexOf(choice);
			if (index < 0 || index >= items.length) {
				say('Cancelled.');
				if (done) {
					done(null);
				}
				return;
			}
			const chosen = items[index];
			const wasStopped = stopOne(chosen.pid);
			say(
				(wasStopped ? 'Stopped ' : 'Could not stop ') +
					chosen.pid +
					'. Keep-alive (systemd/cron) left active for other relays.'
			);
			if (done) {
				done(chosen);
			}
		});
	}

	// Print the running relays, cron entries and the systemd unit.
	function show() {
		const relays = list();
		const cronLines = cron.list();
		const unitInfo = unitState(app());
		let i;
		if (!relays.length && !cronLines.length && !unitInfo.act) {
			return console.log('No GUN relays running.');
		}
		if (relays.length) {
			console.log('Running GUN relays:');
			for (i = 0; i < relays.length; i++) {
				const relay = relays[i];
				const extra =
					(relay.up ? 'up ' + relay.up : '') +
					(relay.kid ? (relay.up ? ', ' : '') + 'worker ' + relay.kid : '');
				console.log(
					'  ' +
						relay.pid +
						(relay.port ? '  :' + relay.port : '') +
						(relay.dir ? '  ' + relay.dir : '') +
						(extra ? '  (' + extra + ')' : '')
				);
			}
		}
		if (cronLines.length) {
			console.log('Cron keep-alive:');
			cronLines.forEach((line) => console.log('  ' + line));
		}
		if (unitInfo.act) {
			console.log('Systemd relay.service: active (' + unitInfo.file + ')');
		}
		console.log('Start: npx gun [port] | List: npx gun ls | Stop: npx gun stop [pid|port|all]');
	}

	// Find running examples/http.js processes: [{pid, ppid, up, cmd, kid, port, dir}], where `kid` is
	// the pid of the cluster worker. Workers are folded into their master.
	function list() {
		const rows = [];
		const byPid = Object.create(null);
		const relays = [];
		const withoutPort = [];
		let output = '';
		let i;
		let pid;
		let row;
		const psOpt = {
			encoding: 'utf8',
			env: env.copy(),
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: 2000,
			maxBuffer: 1e7
		};
		// Not every `ps` knows these options (BusyBox, for example), so try simpler forms.
		try {
			output = childProcess.execFileSync('ps', ['-ww', '-eo', 'pid=,ppid=,etime=,args='], psOpt);
		} catch (error) {
			try {
				output = childProcess.execFileSync('ps', ['-eo', 'pid=,ppid=,etime=,args='], psOpt);
			} catch (ignored) {
				try {
					output = childProcess.execFileSync('ps', ['w'], psOpt);
				} catch (ignored) {
					output = '';
				}
			}
		}
		const lines = output.split(/\r?\n/);
		for (i = 0; i < lines.length; i++) {
			const line = lines[i].trim();
			if (!line || (line.indexOf('examples/http.js') < 0 && line.indexOf('examples\\http.js') < 0)) {
				continue;
			}
			let match = /^(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
			if (match) {
				pid = +match[1];
				if (!pid || pid === process.pid) {
					continue;
				}
				// Only a JavaScript runtime that runs the file, not an editor, grep or `node -e`.
				if (!/^(?:\S*[/\\])?(?:node|nodejs|bun|deno)(?:\.exe)?\s+(?!-e\b|--eval\b)/i.test(match[4])) {
					continue;
				}
				row = { pid, ppid: +match[2], up: match[3], cmd: match[4], kid: 0, port: 0, dir: '' };
			} else if ((match = /^(\d+)\s+(.+)$/.exec(line))) {
				pid = +match[1];
				if (!pid || pid === process.pid) {
					continue;
				}
				if (!/(?:^|\s)(?:\S*[/\\])?(?:node|nodejs|bun|deno)(?:\.exe)?\s+(?!-e\b|--eval\b)/i.test(match[2])) {
					continue;
				}
				row = { pid, ppid: 0, up: '', cmd: match[2], kid: 0, port: 0, dir: '' };
			} else {
				continue;
			}
			rows.push(row);
			byPid[pid] = row;
		}
		for (i = 0; i < rows.length; i++) {
			row = rows[i];
			if (row.ppid && byPid[row.ppid]) {
				byPid[row.ppid].kid = row.pid;
				continue;
			}
			const dirMatch = /([^\s'"]+)[/\\]examples[/\\]http\.js/.exec(row.cmd);
			row.dir = (dirMatch && dirMatch[1]) || workingDir(row.pid) || '';
			const portMatch = /examples[/\\]http\.js\s+(\d+)\b/.exec(row.cmd);
			if (portMatch && +portMatch[1]) {
				row.port = +portMatch[1];
			} else {
				withoutPort.push(row);
			}
			relays.push(row);
		}
		if (withoutPort.length) {
			findPorts(withoutPort);
		}
		return relays;
	}

	// The cron entries that keep relays alive; they run lib/tune.sh.
	cron = Object.create(null);
	cron.list = function () {
		try {
			const output = childProcess.execFileSync('crontab', ['-l'], {
				encoding: 'utf8',
				env: env.copy(),
				stdio: ['ignore', 'pipe', 'ignore'],
				timeout: 2000
			});
			return output
				.split(/\r?\n/)
				.filter((line) => line.indexOf('lib/tune.sh') >= 0 || line.indexOf('examples/tune.sh') >= 0);
		} catch (error) {
			return [];
		}
	};
	// Remove the crontab lines that contain any of the given texts (default: those of this app).
	// Returns true when something was removed.
	cron.drop = function (match) {
		try {
			const appDir = app();
			const gunDir = gun();
			const opt = { encoding: 'utf8', env: env.copy(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 };
			const markers = Array.isArray(match)
				? match
				: !match || match === appDir
					? [
							joinPath(gunDir, 'lib', 'tune.sh'),
							joinPath(gunDir, 'examples', 'tune.sh'),
							"BASE='" + appDir + "'"
						]
					: [match];
			const current = childProcess.execFileSync('crontab', ['-l'], opt);
			if (!current) {
				return false;
			}
			const rows = current.split(/\r?\n/).filter(Boolean);
			const keep = rows.filter((line) => !markers.some((marker) => marker && line.indexOf(marker) >= 0));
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
	};

	// State of relay.service: {act: running, dir, file, same: it belongs to `dir`}.
	function unitState(dir) {
		const info = { act: false, dir: '', file: '', same: false };
		const unitFile = UNIT_FILES.find((file) => {
			try {
				return fs.existsSync(file);
			} catch (error) {
				return false;
			}
		});
		if (unitFile) {
			try {
				info.file = unitFile;
				const text = fs.readFileSync(unitFile, 'utf8');
				const match = /^\s*WorkingDirectory\s*=\s*(.+)$/m.exec(text);
				if (match) {
					info.dir = match[1].trim();
				}
			} catch (error) {}
		}
		try {
			childProcess.execFileSync('systemctl', ['is-active', '--quiet', 'relay'], {
				env: env.copy(),
				stdio: 'ignore',
				timeout: 1500
			});
			info.act = true;
		} catch (error) {}
		if (dir) {
			info.same = !info.dir || path.resolve(info.dir) === path.resolve(dir);
		}
		return info;
	}

	const exit = {
		run: reportCrash,
		check,
		list,
		stop,
		drop: cron.drop,
		live: findCert,
		pick,
		pause: pause,
		keys: MENU_KEYS,
		boot
	};
	module.exports = exit;

	if (require.main === module) {
		const cmd = process.argv[2] || '';
		if (!cmd || cmd === 'start' || /^\d+$/.test(cmd)) {
			boot(cmd === 'start' ? process.argv.slice(3) : process.argv.slice(2));
		} else if (cmd === 'crash') {
			setTimeout(() => process.exit(0), 30000).unref();
			try {
				reportCrash(app(), +(process.argv[3] || 0), process.argv[4] || '', process.argv[5] || '');
			} catch (error) {}
		} else if (cmd === 'stop') {
			stop(process.argv[3] || '', app(), {
				done: (stopped) => typeof stopped === 'number' && console.log(stopped + ' GUN relay(s) stopped.')
			});
		} else if (cmd === 'pause') {
			pause(app(), false);
		} else if (cmd === 'drop' || cmd === 'uncron') {
			cron.drop();
		} else {
			show();
		}
	}

	// V8 fatal error log ("isolate-*-<pid>-v8.log") of the process, else the newest one, else ''.
	function findV8Log(dir, pid) {
		try {
			const list = fs.readdirSync(dir);
			let i;
			let exact = '';
			let newest = '';
			let newestTime = -1;
			let modifiedAt;
			for (i = 0; i < list.length; i++) {
				const file = list[i];
				if (file.indexOf('isolate-') !== 0 || file.slice(-4) !== '.log') {
					continue;
				}
				if (pid && file.indexOf('-' + pid + '-v8') >= 0) {
					exact = file;
				}
				try {
					const stat = fs.statSync(joinPath(dir, file));
					modifiedAt = +stat.mtimeMs || +stat.mtime || 0;
				} catch (error) {
					modifiedAt = 0;
				}
				if (modifiedAt >= newestTime) {
					newestTime = modifiedAt;
					newest = file;
				}
			}
			return exact || newest;
		} catch (error) {
			return '';
		}
	}

	// Part of the saved statistics (see lib/stats.js) for the report, or null.
	function readStats(dir) {
		const file = joinPath(dir, 'stats.radata');
		let data;
		let i;
		try {
			const info = fs.statSync(file);
			if (!info.isFile() || info.size > 262144) {
				return null;
			}
			const raw = fs.readFileSync(file, 'utf8');
			data = JSON.parse(raw);
		} catch (error) {
			return null;
		}
		if (!data || typeof data !== 'object') {
			return null;
		}
		const summary = Object.create(null);
		const sections = ['up', 'memory', 'cpu', 'peers', 'node', 'dam', 'rad'];
		for (i = 0; i < sections.length; i++) {
			const section = sections[i];
			if (is(data, section) !== undefined) {
				summary[section] = data[section];
			}
		}
		return summary;
	}

	// Keep only the 20 newest crash reports.
	function trimReports(crashDir) {
		try {
			const list = fs.readdirSync(crashDir);
			const files = list
				.filter((file) => /^\d{4}-\d{2}-\d{2}-/.test(file) && file.slice(-5) === '.json')
				.sort();
			while (files.length > 20) {
				const old = files.shift();
				try {
					fs.unlinkSync(joinPath(crashDir, old));
				} catch (error) {}
				try {
					fs.unlinkSync(joinPath(crashDir, old.slice(0, -5) + '.v8.log'));
				} catch (error) {}
			}
		} catch (error) {}
	}

	// Where to send reports: env EMAIL, or the `.email` file in the app folder (older versions wrote `email`).
	// '' when not valid.
	function emailAddress(dir) {
		let address = typeof env.EMAIL === 'string' ? env.EMAIL.trim() : '';
		['.email', 'email'].forEach((name) => {
			if (address) {
				return;
			}
			try {
				const file = joinPath(dir, name);
				const stat = fs.lstatSync(file);
				if (stat.isFile() && stat.size <= 512) {
					address = fs.readFileSync(file, 'utf8').trim();
				}
			} catch (error) {} // there is no such file
		});
		return valid.email(address) ? address : '';
	}

	// Mail the crash report, at most once every 5 minutes.
	function mailReport(dir, crashDir, report) {
		const address = emailAddress(dir);
		const lastSentFile = joinPath(crashDir, '.last');
		const now = Date.now();
		let last = 0;
		if (!address) {
			return false;
		}
		try {
			last = +fs.readFileSync(lastSentFile, 'utf8').trim() || 0;
		} catch (error) {}
		if (last && now - last < 300000) {
			return false;
		}
		try {
			fs.writeFileSync(lastSentFile, '' + now, { mode: 0o600 });
		} catch (error) {}
		// lib/email.js reads EMAIL when it is loaded, so set it just for that.
		const previousEmail = env.EMAIL;
		process.env.EMAIL = address;
		try {
			require('./email').send(
				{
					from: address,
					to: address,
					subject: 'GUN crashed (restarted): ' + report.id,
					text:
						'Relay crashed and restarted.\nReport: ' +
						report.report +
						(report.dump ? '\nDump: ' + report.dump : '') +
						'\nHost: ' +
						report.host +
						' | exit=' +
						report.code +
						' | sig=' +
						report.sig
				},
				noop
			);
		} catch (error) {}
		if (previousEmail === undefined) {
			delete process.env.EMAIL;
		} else {
			process.env.EMAIL = previousEmail;
		}
		return true;
	}

	// Path of the first TLS certificate found, or ''.
	function findCert(dir) {
		return (
			[
				env.HTTPS_CERT,
				env.pki && joinPath(env.pki, 'cert.pem'),
				env.HOME && joinPath(env.HOME, 'cert.pem'),
				dir && joinPath(dir, '.pki', 'cert.pem'),
				dir && joinPath(dir, 'cert.pem')
			].find((file) => {
				try {
					return file && fs.existsSync(file);
				} catch (error) {
					return false;
				}
			}) || ''
		);
	}

	// Working folder of a process, or ''.
	function workingDir(pid) {
		try {
			return fs.readlinkSync('/proc/' + pid + '/cwd');
		} catch (error) {}
		try {
			const output = childProcess.execFileSync('lsof', ['-a', '-p', '' + pid, '-d', 'cwd', '-Fn'], {
				encoding: 'utf8',
				env: env.copy(),
				stdio: ['ignore', 'pipe', 'ignore'],
				timeout: 1000
			});
			const match = /\nn(.+)/.exec(output);
			if (match) {
				return match[1].trim();
			}
		} catch (error) {}
		return '';
	}

	// Fill in the listening port of each relay by asking `lsof` about it and its worker.
	function findPorts(relays) {
		try {
			const pids = [];
			const byPid = Object.create(null);
			let i;
			let current = null;
			let match;
			for (i = 0; i < relays.length; i++) {
				const relay = relays[i];
				if (relay.pid) {
					pids.push(relay.pid);
					byPid[relay.pid] = relay;
				}
				if (relay.kid) {
					pids.push(relay.kid);
					byPid[relay.kid] = relay;
				}
			}
			if (!pids.length) {
				return;
			}
			const output = childProcess.execFileSync(
				'lsof',
				['-nP', '-a', '-p', pids.join(','), '-iTCP', '-sTCP:LISTEN', '-Fpn'],
				{ encoding: 'utf8', env: env.copy(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 }
			);
			const lines = output.split(/\r?\n/);
			for (i = 0; i < lines.length; i++) {
				const line = lines[i];
				if (line[0] === 'p') {
					current = byPid[+line.slice(1)] || null;
				} else if (current && line[0] === 'n' && (match = /:(\d+)$/.exec(line))) {
					const port = +match[1];
					// A relay on 443 also listens on 80 to redirect, so 443 wins.
					if (port && (!current.port || (current.port === 80 && port === 443))) {
						current.port = port;
					}
				}
			}
		} catch (error) {}
	}

	// Ask a question on the terminal and read one key press. Answers '' when there is no terminal.
	function ask(question, callback) {
		if (!(process.stdin && process.stdin.isTTY)) {
			return callback('');
		}
		if (question) {
			process.stdout.write(question);
		}
		const wasRaw = process.stdin.isRaw;
		try {
			if (process.stdin.setRawMode) {
				process.stdin.setRawMode(true);
			}
		} catch (error) {}
		process.stdin.resume();
		process.stdin.once('data', (input) => {
			try {
				if (process.stdin.setRawMode) {
					process.stdin.setRawMode(!!wasRaw);
				}
			} catch (error) {}
			process.stdin.pause();
			const answer = ('' + (input || '')).trim();
			console.log('');
			callback(answer);
		});
	}

	// Send SIGTERM; false when that failed.
	function terminate(pid) {
		if (!pid || pid === process.pid) {
			return false;
		}
		try {
			process.kill(pid, 'SIGTERM');
			return true;
		} catch (error) {
			return false;
		}
	}

	// UTC time as YYYY-MM-DD-hh-mm-ss-mmm, used as report id.
	function stamp(date) {
		return (
			date.getUTCFullYear() +
			'-' +
			pad(date.getUTCMonth() + 1) +
			'-' +
			pad(date.getUTCDate()) +
			'-' +
			pad(date.getUTCHours()) +
			'-' +
			pad(date.getUTCMinutes()) +
			'-' +
			pad(date.getUTCSeconds()) +
			'-' +
			pad(date.getUTCMilliseconds(), 3)
		);
	}
	function pad(number, width) {
		let digits = '' + number;
		while (digits.length < (width || 2)) {
			digits = '0' + digits;
		}
		return digits;
	}
	valid = {
		email: function (email) {
			return (
				typeof email === 'string' &&
				email.length <= 254 &&
				/^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/i.test(email)
			);
		}
	};
	function gun() {
		return env.gun || joinPath(__dirname, '..');
	}
	function app() {
		return env.app || gun();
	}
	function noop() {}
})();
