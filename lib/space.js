// gun/lib/space.js: index space (beta, unfinished). Finds data by key, or by the start of a key.
//
// Load it after gun.js with a <script> tag, or with require('gun/lib/space') in Node. Like
// lib/time.js it uses the old helpers (Gun.node, Gun.val, Gun.text, Gun.list, Gun.obj).
//
//   gun.space(key, data, callback)       save data under key
//   gun.space(key, (ack, id, msg, event) => ..., opt)   read; ack = {key, data, tree}
//
// The node itself holds key -> data. Index nodes 'soul"' + prefix hold the next piece of the key
// with the record {get: key, put: data} as text; ack.tree is one such node as {key: data}.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
	if (!Gun.node) {
		// Node: gun.js only adds the old helpers in browsers, and lib/utils.js wants a global Gun.
		const previousGun = globalThis.Gun;
		globalThis.Gun = Gun;
		require('./utils');
		globalThis.Gun = previousGun;
	}
	const nodeIfy = Gun.node.ify;
	const empty = {};
	console.log('Index space is beta, API may change!');
	Gun.chain.space = function (key, data, opt) {
		const callback = opt instanceof Function && opt;
		if (data instanceof Function) {
			return travel(key, data, opt, this);
		}
		const gun = this;
		if (data && typeof data === 'object' && !Gun.is(data) && !Gun.val.link.is(data)) {
			// Save an object as a node of its own and link to it: put() does not store a plain object
			// inside the nodes with fixed souls that are built below.
			const soul = Gun.node.soul(data) || Gun.text.random(24);
			gun.back(-1).get(soul).put(data);
			data = Gun.val.link.ify(soul);
		}
		if (Gun.is(data)) {
			data.get((soul) => {
				if (!soul) {
					return callback && callback({ err: 'Indexspace cannot link `undefined`!' });
				}
				gun.space(key, Gun.val.link.ify(soul), opt);
			}, true);
			return gun;
		}
		gun.get((soul) => {
			if (!soul) {
				soul = (gun.back('opt.uuid') || Gun.text.random)(9);
			}
			// All nodes to write: `$` is the node itself, the numbers are the index nodes.
			const shell = {};
			let prefixEnd = 0;
			const atom = Gun.text.ify({ get: key, put: data });
			let node = {};
			node[key] = data;
			shell.$ = nodeIfy(node, soul);
			node = {};
			node[key.slice(0, (prefixEnd = 1))] = atom;
			shell[0] = nodeIfy(node, soul + '"');
			Gun.list.map(index(1, key.length), (i) => {
				node = {};
				node[key.slice(prefixEnd, i)] = atom;
				shell[i] = nodeIfy(node, soul + '"' + key.slice(0, prefixEnd));
				prefixEnd = i;
			});
			node = {};
			node[key.slice(prefixEnd, key.length)] = atom;
			shell[prefixEnd + 1] = nodeIfy(node, soul + '"' + key.slice(0, prefixEnd));
			gun.put(shell, callback, { soul, shell });
		}, true);
		return gun;
	};
	// Reading form: gets the exact key, and the index node from find().
	function travel(key, callback, opt, chain) {
		const root = chain.back(-1);
		opt = opt || {};
		opt.ack = opt.ack || {};
		chain.get((soul) => {
			chain.get(key).get((msg, event) => {
				event.off();
				opt.exact = true;
				opt.ack.key = key;
				opt.ack.data = msg.put;
				if (opt.match) {
					callback(opt.ack, key, msg, event);
				}
			});
			opt.soul = soul;
			opt.start = soul + '"';
			opt.key = key;
			opt.top = index(0, opt.find);
			opt.low = opt.top.reverse();
			find(opt, callback, root);
		}, true);
	}
	// Loads one index node into opt.ack.tree. The callback runs when both the exact value and the
	// tree have arrived, whichever is last.
	function find(opt, callback, root) {
		const id = opt.start + opt.key.slice(0, opt.low[0]);
		root.get(id).get((msg, event) => {
			event.off();
			opt.ack.tree = {};
			if (msg.put === undefined) {
				if (!opt.exact) {
					return (opt.match = true);
				}
				callback(opt.ack, id, msg, event);
				return;
			}
			Gun.node.is(msg.put, (value, record) => {
				record = Gun.obj.ify(value) || empty;
				if (!record.get) {
					return;
				}
				opt.ack.tree[record.get] = record.put;
			});
			if (!opt.exact) {
				return (opt.match = true);
			}
			callback(opt.ack, id, msg, event);
		});
	}
	// Positions at which keys are cut, between `from` and `to` (both exclusive). Each step is a tenth
	// of the position, rounded up.
	function index(from, to, indexes, step) {
		indexes = indexes || [];
		if (!to) {
			return indexes;
		}
		step = Math.ceil((from || 1) / 10);
		if (from + step >= to) {
			return indexes;
		}
		indexes.push(from + step);
		return index(from + step, to, indexes);
	}
})();
