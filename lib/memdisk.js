// gun/lib/memdisk.js: keeps the graph in memory and writes all of it to one JSON file.
//
// Take caution running this in production: it ONLY saves to disk what is in memory.
// Not loaded by lib/server.js. opt.file names the file (default 'data.json'), opt.wait / opt.batch
// control how writes are batched. It relies on Gun.obj and Gun.graph, which current GUN no longer
// has. Exports nothing.
const Gun = require('../gun');
const fs = require('fs');

Gun.on('opt', function (root) {
	let wait;
	let flush;
	let map;
	let flushTimer;
	this.to.next(root);
	const opt = root.opt;
	if (root.once) {
		return;
	}
	opt.file = String(opt.file || 'data.json');
	let acks = {};
	let count = 0;
	const disk =
		Gun.obj.ify(
			(fs.existsSync || require('path').existsSync)(opt.file) ? fs.readFileSync(opt.file).toString() : null
		) || {};

	root.on('put', function (msg) {
		this.to.next(msg);
		Gun.graph.is(msg.put, null, map);
		// Only acknowledge messages that are not acks themselves.
		if (!msg['@']) {
			acks[msg['#']] = true;
		}
		count += 1;
		if (count >= (opt.batch || 10000)) {
			return flush();
		}
		if (flushTimer) {
			return;
		}
		flushTimer = setTimeout(flush, opt.wait || 1);
	});

	root.on('get', function (msg) {
		this.to.next(msg);
		const lex = msg.get;
		let soul;
		let data;
		if (!lex || !(soul = lex['#'])) {
			return;
		}
		const field = lex['.'];
		data = disk[soul] || undefined;
		if (data && field) {
			data = Gun.state.to(data, field);
		}
		root.on('in', { '@': msg['#'], put: Gun.graph.node(data) });
	});

	// Called for each value of a put: merge it into the copy in memory.
	map = function (value, key, node, soul) {
		disk[soul] = Gun.state.to(node, key, disk[soul]);
	};

	// Write everything to the file, then acknowledge the messages it contains.
	flush = function () {
		if (wait) {
			return;
		}
		wait = true;
		clearTimeout(flushTimer);
		flushTimer = false;
		const flushedAcks = acks;
		acks = {};
		fs.writeFile(opt.file, JSON.stringify(disk, null, 2), (err, unused) => {
			wait = false;
			const flushedCount = count;
			count = 0;
			Gun.obj.map(flushedAcks, (yes, msgId) => {
				root.on('in', {
					'@': msgId,
					err,
					ok: 0 // memdisk should not be relied upon as permanent storage.
				});
			});
			if (flushedCount > 1) {
				flush();
			}
		});
	};
});
