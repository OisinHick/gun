// gun/lib/space.js: index space (beta, unfinished). Finds data by key, or by the start of a key.
//
// Load it after gun.js with a <script> tag, or with require('gun/lib/space') in Node.
//
//   gun.space(key, data, callback)       save data under key
//   gun.space(key, (ack, id, msg, event) => ..., opt)   read once; ack = {key, data, tree}
//
// The node itself holds key -> data. Index nodes 'soul"' + prefix hold the next piece of the key
// with the record {get: key, put: data} as text; ack.tree is one such node as {key: data}. An index
// node keeps one record for each piece, the last one written, so the tree does not have every key.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
	console.log('Index space is beta, API may change!');

	Gun.chain.space = function (key, data, opt) {
		const callback = opt instanceof Function && opt;
		if (data instanceof Function) {
			return travel(key, data, opt, this);
		}
		const gun = this;
		if (Gun.is(data)) {
			data.get((soul) => {
				if (!soul) {
					return callback && callback({ err: 'Indexspace cannot link `undefined`!' });
				}
				gun.space(key, { '#': soul }, opt);
			}, true);
			return gun;
		}
		gun.get((soul) => {
			soul = soul || (gun.back('opt.uuid') || String.random)(9);
			// All nodes to write: `$` is the node itself, the numbers are the index nodes.
			const shell = {};
			const record = JSON.stringify({ get: key, put: data });
			shell.$ = nodeWith(soul, key, data);
			shell[0] = nodeWith(soul + '"', key.slice(0, 1), record);
			let prefixEnd = 1;
			cuts(1, key.length).forEach((cut) => {
				shell[cut] = nodeWith(soul + '"' + key.slice(0, prefixEnd), key.slice(prefixEnd, cut), record);
				prefixEnd = cut;
			});
			shell[prefixEnd + 1] = nodeWith(soul + '"' + key.slice(0, prefixEnd), key.slice(prefixEnd), record);
			gun.put(shell, callback, { soul, shell });
		}, true);
		return gun;
	};

	// A node with one property. Data that is not a plain value or a link is only in the index.
	function nodeWith(soul, key, value) {
		const node = { _: { '#': soul } };
		if (Gun.valid(value)) {
			node[key] = value;
		}
		return node;
	}

	// Reading form: gets the exact key, and the index node for the longest prefix of it. The callback
	// runs when both have arrived.
	function travel(key, callback, opt, chain) {
		const root = chain.back(-1);
		const ack = (opt || {}).ack || {};
		let waiting = 2;
		function done(id, msg, event) {
			event.off();
			if (--waiting === 0) {
				callback(ack, id, msg, event);
			}
		}
		chain.get((soul) => {
			if (!soul) {
				callback(Object.assign(ack, { key, data: undefined, tree: {} }), key);
				return;
			}
			chain.get(key).get((msg, event) => {
				ack.key = key;
				ack.data = msg.put;
				done(key, msg, event);
			});
			const id = soul + '"' + key.slice(0, cuts(0, (opt || {}).find).pop());
			root.get(id).get((msg, event) => {
				ack.tree = {};
				Object.keys(msg.put || {}).forEach((piece) => {
					const record = piece !== '_' && parse(msg.put[piece]);
					if (record && record.get) {
						ack.tree[record.get] = record.put;
					}
				});
				done(id, msg, event);
			});
		}, true);
	}

	function parse(text) {
		try {
			return JSON.parse(text);
		} catch (error) {
			return; // not a record of ours
		}
	}

	// Positions at which keys are cut, between `from` and `to` (both exclusive). Each step is a tenth
	// of the position, rounded up.
	function cuts(from, to) {
		const positions = [];
		if (!to) {
			return positions;
		}
		let next = from + Math.ceil((from || 1) / 10);
		while (next < to) {
			positions.push(next);
			next += Math.ceil(next / 10);
		}
		return positions;
	}
})();
