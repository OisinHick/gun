// gun/lib/file.js: keeps the whole graph in one JSON file. For simple local development only,
// not designed for production. Written by Forrest Tait, modified by Mark to be part of core.
//
// Not loaded by lib/server.js. Active when opt.localStorage is true; opt.file names the file
// (default 'data.json'), opt.wait / opt.batch control how writes are batched. It relies on
// Gun.obj, Gun.graph and Gun.text, which current GUN no longer has. Exports nothing.

const Gun = require('../gun');
const fs = require('fs');

Gun.on('create', function (root) {
	let wait;
	let flush;
	let map;
	let disk;
	let flushTimer;
	this.to.next(root);
	const opt = root.opt;
	if (opt.localStorage !== true) {
		return;
	}
	if (opt.localStorage === false) {
		return;
	}
	opt.file = String(opt.file || 'data.json');
	let acks = {};
	let count = 0;
	disk =
		Gun.obj.ify(
			(fs.existsSync || require('path').existsSync)(opt.file) ? fs.readFileSync(opt.file).toString() : null
		) || {};

	Gun.log.once(
		'file-warning',
		'WARNING! This `file.js` module for gun is ' + 'intended for local development testing only!'
	);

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
		if (Gun.obj.is(soul)) {
			return match(msg);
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

	// Write the whole graph to the file, then acknowledge the messages it contains.
	flush = function () {
		if (wait) {
			return;
		}
		clearTimeout(flushTimer);
		flushTimer = false;
		const flushedAcks = acks;
		acks = {};
		fs.writeFile(opt.file, JSON.stringify(disk), (err, unused) => {
			wait = false;
			const flushedCount = count;
			count = 0;
			Gun.obj.map(flushedAcks, (yes, msgId) => {
				root.on('in', {
					'@': msgId,
					err,
					ok: err ? undefined : 1
				});
			});
			if (flushedCount > 1) {
				flush();
			}
		});
	};

	// Answer a get whose soul is a match pattern: one reply per matching node.
	function match(msg) {
		const pattern = msg.get['#'];
		const has = msg.get['.'];
		Gun.obj.map(disk, (node, soul, put) => {
			if (!Gun.text.match(soul, pattern)) {
				return;
			}
			if (has) {
				node = Gun.state.to(node, has);
			}
			put = {};
			put[soul] = node;
			root.on('in', { put, '@': msg['#'] });
		});
	}
});
