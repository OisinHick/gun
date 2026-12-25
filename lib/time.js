// gun/lib/time.js: time graphs. Stores data under its time and reads the latest items back.
//
// Load it after gun.js with a <script> tag, or with require('gun/lib/time') in Node. It uses the old
// helpers Gun.node, Gun.val, Gun.text, Gun.num and Gun.list, and in Node adds them with lib/utils.js.
//
//   gun.time(data, callback, key | {key})         add data at the current time
//   gun.time((data, key, time, event) => ..., n | {last: n})   read the last n items, then new ones
//
// The graph is a tree: the node 'soul' holds years, 'soul:2024' holds months, then days, hours,
// minutes, seconds and milliseconds. The last level holds the data under `key` or a random id.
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
	// See the header. In the writing form the callback and options may come in either order.
	Gun.chain.time = function (data, callbackOrOpt, optOrCallback) {
		let rootSoul;
		if (data instanceof Function) {
			return travel(data, callbackOrOpt, optOrCallback, this);
		}
		const gun = this;
		const callback =
			(callbackOrOpt instanceof Function && callbackOrOpt) ||
			(optOrCallback instanceof Function && optOrCallback);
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
					return callback && callback({ err: 'Timegraph cannot link `undefined`!' });
				}
				gun.time(Gun.val.link.ify(soul), callbackOrOpt, optOrCallback);
			}, true);
			return gun;
		}
		let opt = callback === callbackOrOpt ? optOrCallback : callbackOrOpt;
		opt = Gun.text.is(opt) ? { key: opt } : opt || {};
		// [year, month, day, hour, minute, second, millisecond, '']; pop() drops the empty last part.
		let timeParts = new Date(Gun.state()).toISOString().split(/[\-t\:\.z]/gi);
		let part = timeParts.pop();
		gun.get((soul) => {
			let id = soul;
			rootSoul = id;
			if (!rootSoul) {
				rootSoul = (gun.back('opt.uuid') || Gun.text.random)(9);
				id = rootSoul;
			}
			// Build the nodes from the millisecond up to the root, each linking to the one below.
			timeParts = [rootSoul].concat(timeParts);
			const entryId = opt.key || (gun.back('opt.uuid') || Gun.text.random)(9);
			const milli = nodeIfy({}, timeParts.join(':'));
			milli[entryId] = data;
			part = timeParts.pop();
			const sec = nodeIfy({}, timeParts.join(':'));
			sec[part] = milli;
			part = timeParts.pop();
			const min = nodeIfy({}, timeParts.join(':'));
			min[part] = sec;
			part = timeParts.pop();
			const hour = nodeIfy({}, timeParts.join(':'));
			hour[part] = min;
			part = timeParts.pop();
			const day = nodeIfy({}, timeParts.join(':'));
			day[part] = hour;
			part = timeParts.pop();
			const month = nodeIfy({}, timeParts.join(':'));
			month[part] = day;
			part = timeParts.pop();
			const year = nodeIfy({}, timeParts.join(':'));
			year[part] = month;
			part = timeParts.pop();
			const time = nodeIfy({}, timeParts.join(':') || id);
			time[part] = year;
			gun.put(time, callback);
		}, true);
		return gun;
	};
	// Reading form. Runs find() for every update of the root node; opt keeps the state between runs
	// (seen: soul -> true or number of items passed on; low: how far back we have read).
	function travel(callback, opt, unused, gun) {
		const root = gun.back(-1);
		opt = Gun.num.is(opt) ? { last: opt } : opt || {};
		opt.seen = opt.seen || {};
		const startParts = now(opt.start);
		gun.on((data, key, msg, event) => {
			const context = msg.$._;
			const id = context.link || context.soul || Gun.node.soul(data);
			if (!id) {
				return;
			}
			if (opt.next === false) {
				event.off();
			} else {
				opt.next = true;
			}
			opt.start = [(opt.id = id)].concat(startParts);
			opt.low = opt.low || opt.start;
			opt.top = opt.top || opt.start;
			opt.now = [id].concat(now());
			find(opt, callback, root, opt.at ? opt.now : (opt.at = opt.start));
		});
		return gun;
	}
	// A time (default: now) as [year, month, day, hour, minute, second, millisecond] strings.
	function now(time) {
		return new Date(time || Gun.state())
			.toISOString()
			.split(/[\-t\:\.z]/gi)
			.slice(0, -1);
	}
	// Loads the node at `path` ([root soul, year, ...]). At the millisecond level its items go to the
	// callback; above that it looks for the newest older branch while more past items are wanted
	// (opt.last), and subscribes to branches up to the current time.
	// `once`: true reads the node one time, for past items; otherwise the subscription stays.
	function find(opt, callback, root, path, once) {
		path = path || opt.at;
		if (!path.length) {
			return; // went up past the root node: there are no older items
		}
		const soul = path.join(':');
		if (!once) {
			if (opt.seen[soul]) {
				return;
			}
			opt.seen[soul] = true;
		}
		const lowKey = (opt.low || opt.start)[path.length];
		root.get(soul).get((msg, event) => {
			if (once) {
				event.off();
			}
			if (msg.put === undefined) {
				find(opt, callback, root, path.slice(0, -1), once);
				return;
			}
			if (path.length > 7) {
				const count = Object.keys(msg.put).length;
				if (count === opt.seen[soul]) {
					return;
				}
				const when = +toDate(path);
				Gun.node.is(msg.put, (value, key) => {
					callback(value, key, when, event);
					if (opt.last) {
						--opt.last;
					}
				});
				opt.seen[soul] = count;
				if (!opt.last) {
					return;
				}
				if (opt.last <= 0) {
					return;
				}
				opt.low = path;
				const parentPath = path.slice(0, -1);
				find(opt, callback, root, parentPath, true);
				return;
			}
			if (opt.last && once !== false) {
				const keys = Object.keys(msg.put).sort().reverse();
				const previousKey = Gun.list.map(keys, (key) => {
					if (parseFloat(key) < parseFloat(lowKey)) {
						return key;
					}
				});
				if (!previousKey) {
					find(opt, callback, root, path.slice(0, -1), true);
				} else {
					const previousPath = (path || opt.at).slice();
					previousPath.push(previousKey);
					(opt.low = previousPath.slice()).push(Infinity);
					find(opt, callback, root, previousPath, true);
				}
			}
			if (once) {
				return;
			}
			if (!opt.next) {
				return;
			}
			if (path < opt.start.slice(0, path.length)) {
				return;
			}
			const nowPath = [opt.id].concat(now());
			const newestKey = nowPath[path.length];
			Gun.node.is(msg.put, (value, key) => {
				if (key > newestKey) {
					return;
				}
				value = path.slice();
				value.push(key);
				find(opt, callback, root, value, false);
			});
		});
	}
	// The Date of a full path; ignores the soul in front.
	function toDate(path) {
		path = path.slice(-7);
		return new Date(Date.UTC(path[0], parseFloat(path[1]) - 1, path[2], path[3], path[4], path[5], path[6]));
	}
})();
