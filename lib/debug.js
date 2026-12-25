// gun/lib/debug.js: development monitor. When GUN_ENV is 'debug' it prints memory use, peers,
// nodes and message counts every 2.5 seconds, and counts how often each put hash is seen.
//
// Not loaded by lib/server.js; require it by hand. Exports nothing; the numbers are on root.debug,
// and root.debug.print is the full report with the last message and the hash counts.
(function () {
	if (process.env.GUN_ENV !== 'debug') {
		return;
	}
	const MAX_HASHES = 100;
	// hash: put hash -> [times seen, souls]
	const monitor = { count: 0, hash: {} };

	global.DEBUG = 1;
	setInterval(() => {
		const memory = process.memoryUsage();
		let line = `${toMB(memory.rss)} MB rss. ${toMB(memory.heapTotal)} MB hT. ${toMB(memory.heapUsed)} MB hU. `;
		let details = '';
		if (monitor.root) {
			monitor.concurrency = Object.keys(monitor.peers || {}).length;
			monitor.nodes = Object.keys(monitor.root.graph || {}).length;
			line += `${monitor.concurrency} peers. ${monitor.nodes} nodes. ${monitor.count} msgs. `;
			if (monitor.last) {
				details += '\n' + JSON.stringify(monitor.last, null, 2);
			}
			// Forget the oldest hashes.
			Object.keys(monitor.hash)
				.slice(0, -MAX_HASHES)
				.forEach((hash) => {
					delete monitor.hash[hash];
				});
			details += '\nLast ' + MAX_HASHES + ' hash counts:\n' + JSON.stringify(monitor.hash, null, 2);
		}
		monitor.print = line + details;
		console.log(line);
	}, 2500);

	function toMB(bytes) {
		return (bytes / 1024 / 1024).toFixed(1);
	}

	const Gun = require('../gun');
	Gun.on('opt', function (root) {
		this.to.next(root);
		if (root.once) {
			return;
		}
		root.debug = monitor;
		monitor.root = root;
		monitor.peers = root.opt.peers;

		root.on('in', function (msg) {
			this.to.next(msg);
			if (!msg.NTS) {
				monitor.last = msg;
			}
			monitor.count++;
			const hash = msg['##'];
			if (hash && msg.put) {
				const seen = monitor.hash[hash] || (monitor.hash[hash] = [0, '']);
				seen[0]++;
				seen[1] = Object.keys(msg.put).join(', ').slice(0, 500);
			}
		});
	});
})();
