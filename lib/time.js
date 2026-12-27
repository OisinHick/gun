// gun/lib/time.js: time graphs. Stores data under its time and reads the latest items back.
//
// Load it after gun.js with a <script> tag, or with require('gun/lib/time') in Node.
//
//   gun.time(data, callback, key | {key})         add data at the current time
//   gun.time((data, key, time, event) => ..., n | {last: n})   read the last n items, then new ones
//
// More options for reading: start (a date: read back from there, and forward again up to now) and
// next (false: no new items; it can also be set later, to stop).
//
// The graph is a tree: the node 'soul' holds years, 'soul:2024' holds months, then days, hours,
// minutes, seconds and milliseconds. The last level holds the data under `key` or a random id.
(function () {
	const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
	const MILLISECOND = 8; // length of a full path: the soul and seven parts of the time
	// How long to wait for a missing node, in milliseconds, when there are peers that may have it.
	const PATIENCE = 2000;

	// See the header. In the writing form the callback and options may come in either order.
	Gun.chain.time = function (data, callbackOrOpt, optOrCallback) {
		if (data instanceof Function) {
			return travel(data, callbackOrOpt, this);
		}
		const gun = this;
		const callback = [callbackOrOpt, optOrCallback].find((value) => value instanceof Function);
		if (Gun.is(data)) {
			data.get((soul) => {
				if (!soul) {
					return callback && callback({ err: 'Timegraph cannot link `undefined`!' });
				}
				gun.time({ '#': soul }, callbackOrOpt, optOrCallback);
			}, true);
			return gun;
		}
		let opt = callback === callbackOrOpt ? optOrCallback : callbackOrOpt;
		opt = typeof opt === 'string' ? { key: opt } : opt || {};
		const time = timeParts();
		gun.get((soul) => {
			const randomId = gun.back('opt.uuid') || String.random;
			const path = [soul || randomId(9)].concat(time);
			// Build the nodes from the millisecond up to the root, each linking to the one below.
			let node = nodeAt(path);
			node[opt.key || randomId(9)] = data;
			while (path.length > 1) {
				const part = path.pop();
				const parent = nodeAt(path);
				parent[part] = node;
				node = parent;
			}
			gun.put(node, callback);
		}, true);
		return gun;
	};

	function nodeAt(path) {
		return { _: { '#': path.join(':') } };
	}

	// A time (default: now) as [year, month, day, hour, minute, second, millisecond] strings.
	function timeParts(time) {
		return new Date(time || Gun.state())
			.toISOString()
			.split(/[-t:.z]/gi)
			.slice(0, -1);
	}

	// The Date of a full path; ignores the soul in front.
	function toDate(path) {
		const [year, month, ...rest] = path.slice(1);
		return new Date(Date.UTC(year, month - 1, ...rest));
	}

	// Paths of the same length compare like their times, because every part has a fixed width.
	function isBefore(path, other) {
		return path.join(':') < other.slice(0, path.length).join(':');
	}

	// Reading form.
	function travel(callback, opt, gun) {
		const root = gun.back(-1);
		opt = opt && typeof opt === 'object' ? opt : { last: +opt || 0 };
		const startTime = timeParts(opt.start);
		const watched = Object.create(null); // souls with a subscription
		const passedOn = new Set(); // items that the callback has had
		let id; // soul of the root node
		let start; // path

		gun.on((data, key, msg) => {
			const context = msg.$._;
			const soul = context.link || context.soul || (data._ || '')['#'];
			if (!soul || soul === id) {
				return;
			}
			id = soul;
			start = [id].concat(startTime);
			if (opt.last > 0) {
				readBack([id], true);
			}
			watch([id]);
		});
		return gun;

		// Give an item to the callback, once. Returns false if it had it already.
		function passOn(node, path, key, event) {
			const item = path.join(':') + '/' + key;
			if (key === '_' || passedOn.has(item)) {
				return false;
			}
			passedOn.add(item);
			callback(node[key], key, +toDate(path), event);
			return true;
		}

		// Pass on the last items below `path`, newest first, until there are opt.last. `isEdge`: the path
		// is a part of the start time, so its later branches do not count.
		async function readBack(path, isEdge) {
			const { node, event } = await read(path.join(':'));
			if (path.length === MILLISECOND) {
				Object.keys(node).forEach((key) => {
					if (opt.last > 0 && passOn(node, path, key, event)) {
						opt.last--;
					}
				});
				return;
			}
			const edge = isEdge ? start[path.length] : undefined;
			const branches = Object.keys(node)
				.filter((key) => key !== '_' && (!isEdge || key <= edge))
				.sort()
				.reverse();
			for (const key of branches) {
				if (!(opt.last > 0)) {
					return;
				}
				await readBack(path.concat(key), key === edge);
			}
		}

		// Read a node one time.
		function read(soul) {
			return new Promise((resolve) => {
				let timer;
				root.get(soul).get((msg, event) => {
					clearTimeout(timer);
					if (msg.put !== undefined) {
						event.off();
						resolve({ node: msg.put, event });
						return;
					}
					// Our own storage answers first. A peer may still have it.
					const hasPeers = Object.keys(root._.opt.peers || {}).length > 0;
					timer = setTimeout(
						() => {
							event.off();
							resolve({ node: {}, event });
						},
						hasPeers ? PATIENCE : 0
					);
				});
			});
		}

		// Subscribe to a node, and to its branches between the start time and now.
		function watch(path) {
			const soul = path.join(':');
			if (opt.next === false || watched[soul]) {
				return;
			}
			watched[soul] = true;
			root.get(soul).get((msg, event) => {
				if (opt.next === false) {
					event.off();
					return;
				}
				const node = msg.put;
				if (node === undefined) {
					return;
				}
				if (path.length === MILLISECOND) {
					Object.keys(node).forEach((key) => passOn(node, path, key, event));
					return;
				}
				const now = [id].concat(timeParts());
				Object.keys(node).forEach((key) => {
					const branch = path.concat(key);
					if (key !== '_' && !isBefore(branch, start) && !isBefore(now.slice(0, branch.length), branch)) {
						watch(branch);
					}
				});
			});
		}
	}
})();
