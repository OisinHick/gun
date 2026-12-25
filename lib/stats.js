// gun/lib/stats.js — Server stats collection & stashing (Node only).
//
// Loaded by default from lib/server.js; opt out with {stats: false}.
// Every 5 seconds it snapshots process/os stats, DAM mesh counters and rad
// store stats into `root.stats`, then persists them to a `stats.<file>`
// JSON file (file = basename of opt.file, default 'radata') beside the app
// root. Also installs `console.STAT(a, b, category)`, the log wrapper used
// by gun.js, lib/store.js, lib/wire.js, lib/radisk.js & friends to buffer
// per-category timing entries into the same stash (max 1000 per category).

let timings;
const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

Gun.on('opt', function (root) {
	let writing;
	let file;
	let env;
	let path;
	this.to.next(root);
	if (root.once) {
		return;
	}
	if (typeof process === 'undefined') {
		return;
	}
	if (typeof require === 'undefined') {
		return;
	}
	if (root.opt.stats === false) {
		return;
	}
	path = require('path') || {};
	try {
		env = require('./env');
	} catch (error) {}
	file = root.opt.file ? path.resolve(root.opt.file).split(path.sep).slice(-1)[0] : 'radata';
	// Path of the JSON file the stats are saved in.
	function statsPath() {
		return path.join((env && env.app) || path.join(__dirname, '..'), 'stats.' + file);
	}
	const noop = function () {};
	const os = require('os') || {};
	const fs = require('fs') || {};
	fs.existsSync = fs.existsSync || path.existsSync;
	if (!fs.existsSync) {
		return;
	}
	if (!process) {
		return;
	}
	process.uptime = process.uptime || noop;
	process.cpuUsage = process.cpuUsage || noop;
	process.memoryUsage = process.memoryUsage || noop;
	os.totalmem = os.totalmem || noop;
	os.freemem = os.freemem || noop;
	os.loadavg = os.loadavg || noop;
	os.cpus = os.cpus || noop;
	let startedAt = Date.now();
	const parseJson = function (text) {
		try {
			text = JSON.parse(text);
		} catch (error) {
			text = {};
		}
		return text;
	};
	// Load the saved stats once, then count this start.
	setTimeout(() => {
		const statsFile = statsPath();
		root.stats = parseJson(fs.existsSync(statsFile) && fs.readFileSync(statsFile).toString()) || {};
		root.stats.up = root.stats.up || {};
		root.stats.up.start = root.stats.up.start || Date.now();
		root.stats.up.count = (root.stats.up.count || 0) + 1;
		root.stats.stay = root.stats.stay || {};
		root.stats.over = Date.now();
	}, 1);
	setInterval(() => {
		if (!root.stats) {
			root.stats = {};
		}
		if (writing) {
			return;
		}
		const stats = root.stats;
		// `over` is the time since the previous snapshot.
		stats.over = -(startedAt - (startedAt = Date.now()));
		(stats.up || {}).time = process.uptime();
		stats.memory = process.memoryUsage() || {};
		stats.memory.totalmem = os.totalmem();
		stats.memory.freemem = os.freemem();
		stats.cpu = process.cpuUsage() || {};
		stats.cpu.loadavg = os.loadavg();
		// Length of the queue behind setTimeout.turn (see src/shim.js): work that is still waiting.
		stats.cpu.stack = (((setTimeout || '').turn || '').s || '').length;
		stats.peers = {};

		// TODO: .keys( is slow
		stats.peers.count = console.STAT.peers || Object.keys(root.opt.peers || {}).length;
		stats.node = {};
		// TODO: .keys( is slow
		stats.node.count = Object.keys(root.graph || {}).length;
		stats.all = timings;
		stats.sites = console.STAT.sites;
		// will this cause missing stats?
		timings = {};
		const mesh = root.opt.mesh;
		if (mesh) {
			stats.dam = {
				in: { count: mesh.hear.c, done: mesh.hear.d },
				out: { count: mesh.say.c, done: mesh.say.d }
			};
			mesh.hear.c = mesh.hear.d = mesh.say.c = mesh.say.d = 0; // reset
			stats.peers.time = mesh.bye.time || 0;
		}
		let radStats = root.opt.store;
		radStats = radStats && radStats.stats;
		if (radStats) {
			stats.rad = radStats;
			root.opt.store.stats = { get: { time: {}, count: 0 }, put: { time: {}, count: 0 } };
		}
		const corrupt = root.opt.store && root.opt.store.corrupted;
		if (corrupt && (corrupt.totalCorrupted || corrupt.totalRepaired)) {
			stats.stay = stats.stay || {};
			stats.stay.old_radata_corrupted = corrupt;
		}
		JSON.stringifyAsync(stats, (err, raw) => {
			if (err) {
				return;
			}
			writing = true;
			fs.writeFile(statsPath(), raw, (err) => {
				writing = false;
				if (err) {
					console.log((console.STAT.err = err));
				}
				if (console.STAT) {
					console.STAT(startedAt, Date.now() - startedAt, 'stats stash');
				}
			});
		});
	}, 1000 * 5);
});

require('./yson');

const log = Gun.log;
timings = {};
const max = 1000;
// console.STAT(start, duration, category): record one timing. All arguments are also passed on to
// GUN's logger when console.LOG is set.
console.STAT = function (start, duration, category, unused) {
	if (typeof start === 'number' && typeof duration === 'number' && typeof category === 'string') {
		const entries = timings[category] || (timings[category] = []);
		// Too many entries: start over.
		if (max < entries.push([start, duration])) {
			timings[category] = [];
		}
	}
	if (!console.LOG || log.off) {
		return start;
	}
	return log.apply(Gun, arguments);
};
