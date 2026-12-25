// gun/lib/debug.js: development monitor. When GUN_ENV is 'debug' it prints memory use, peers,
// nodes and message counts every 2.5 seconds, and counts how often each put hash is seen.
//
// Not loaded by lib/server.js; require it by hand. Exports nothing; the numbers are on root.debug.
(function () {
	let Gun;
	if (process.env.GUN_ENV !== 'debug') {
		return;
	}

	const monitor = { length: 0, hash: {} };

	console.log('start :)');
	global.DEBUG = 1;
	setInterval(() => {
		let i;
		let print = '';
		let msgsLength;
		const memory = process.memoryUsage();
		let used = memory.rss / 1024 / 1024;
		used = used.toFixed(1);
		print += used + ' MB rss. ';
		used = memory.heapTotal / 1024 / 1024;
		used = used.toFixed(1);
		print += used + ' MB hT. ';
		used = memory.heapUsed / 1024 / 1024;
		used = used.toFixed(1);
		print += used + ' MB hU. ';
		if (monitor.root) {
			monitor.concurrency = Object.keys(monitor.peers || {}).length;
			print += monitor.concurrency + ' peers. ';
			monitor.nodes = Object.keys(monitor.root.graph || {}).length;
			print += monitor.nodes + ' nodes. ';
			if (monitor.count) {
				print += monitor.count + ' msgs. ';
			}
			msgsLength = monitor.root.msgsLength;
			if (msgsLength) {
				msgsLength = (msgsLength / 1024 / 1024).toFixed(2);
				print += msgsLength + ' length MB. ';
			}
			if (monitor.last) {
				print += '\n' + JSON.stringify(monitor.last, null, 2);
			}
			if (monitor.hash) {
				print += '\nSome 100 Fast Hash Counts: \n' + JSON.stringify(monitor.hash, null, 2);
				const hashes = Object.keys(monitor.hash);
				i = hashes.length;
				if (i > 100) {
					// Forget the oldest hashes so the list stays around 100.
					i = i - 100;
					hashes.forEach((oldHash) => {
						if (--i <= 0) {
							return;
						}
						delete monitor.hash[oldHash];
					});
				}
			}
		}
		monitor.print = print;
		print = print.split('\n')[0];
		console.log(print);
	}, 2500);

	Gun = require('../gun');
	Gun.on('opt', function (root) {
		this.to.next(root);
		if (root.once) {
			return;
		}
		console.log('>>>>>>>>>', root);
		root.debug = monitor;
		monitor.root = root;
		monitor.peers = root.opt.peers;

		monitor.count = 0;
		root.on('in', function (msg) {
			this.to.next(msg);
			if (!msg.NTS) {
				monitor.last = msg;
			}
			monitor.count++;
			const hash = msg['##'];
			if (hash && msg.put) {
				if (!monitor.hash[hash]) {
					monitor.hash[hash] = [0, ''];
				}
				monitor.hash[hash][0] = (monitor.hash[hash][0] || 0) + 1;
				const preview = Object.keys(msg.put || {});
				monitor.hash[hash][1] = preview.toString(', ').slice(0, 500) + ' ...';
			}
		});
	});
})();
