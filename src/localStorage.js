;(function(){

const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
const Gun = require('./root');

const EMPTY = Object.create(null);
const diskCache = Object.create(null);
const hasOwn = Object.prototype.hasOwnProperty;

// Without any storage adapter nobody replies "not found", and a put that first has to look up
// the souls on its path would wait forever. So answer it here, unless there are peers to ask.
// An adapter is anything that listens to 'get'.
function answerWithoutStorage(root) {
	root.on('get', function (msg) {
		this.to.next(msg);
		if (this.the.to !== this || this.the.last !== this) {
			return;
		}
		const peers = root.opt.peers || {};
		const via = (msg._ || '').via;
		if (Object.keys(peers).some((id) => peers[id] !== via)) {
			return; // one of them may have it
		}
		const query = msg.get;
		const soul = (query || '')['#'];
		if (typeof soul !== 'string') {
			return;
		}
		const node = root.graph[soul];
		const field = query['.'];
		let found;
		if (node && Object.plain(field)) {
			Object.keys(node).forEach((key) => {
				if (key !== '_' && (String.match.open(field) || String.match(key, field))) {
					found = Gun.state.ify(found, key, Gun.state.is(node, key), node[key], soul);
				}
			});
		} else if (node && (!field || Object.has(node, field))) {
			return; // gun.js has answered from memory
		}
		Gun.on.get.ack(msg, found);
	});
}

// Loads the whole store from localStorage[opt.prefix] into `disk`. 'get' replies from disk via
// Gun.on.get.ack. 'put' merges fields into disk (only for souls in root.next, i.e. in use) and
// writes the store after a delay that grows with its size. Its acks use ok: 0 because
// localStorage is not reliable. Writes stop with an error ack near the ~5MB limit.
Gun.on('create', function attachLocalStorage(root) {
	let stringify;
	let store;
	let scratch;
	let storageFull;
	let size;
	let flushTimer;
	let disk;
	let acks;
	let opt;
	this.to.next(root);
	opt = root.opt;
	acks = [];
	let browserStorage;
	if (opt.localStorage === false) {
		answerWithoutStorage(root);
		return;
	}
	try {
		browserStorage = localStorage;
	} catch (e) {}
	scratch = opt.localStorage;
	store =
		(scratch && scratch.setItem && scratch) ||
		browserStorage ||
		(Gun.window &&
			(function () {
				Gun.log('Warning: No localStorage exists to persist data to!');
				return {
					setItem: function (key, value) {
						this[key] = value;
					},
					removeItem: function (key) {
						delete this[key];
					},
					getItem: function (key) {
						return this[key];
					}
				};
			})());
	if (!store) {
		answerWithoutStorage(root);
		return;
	}
	stringify =
		opt.stringifyAsync ||
		JSON.stringifyAsync ||
		function (value, callback, replacer, space) {
			let text;
			try {
				text = JSON.stringify(value, replacer, space);
			} catch (e) {
				return callback(e);
			}
			// Outside of the try: an error thrown by an ack is not a storage error.
			callback(undefined, text);
		};

	opt.prefix = opt.file || 'gun/';
	try {
		scratch = diskCache[opt.prefix];
		if (!scratch) {
			scratch = Object.create(null);
			const loaded = JSON.parse((size = store.getItem(opt.prefix)));
			if (loaded && typeof loaded === 'object') {
				Object.keys(loaded).forEach((soul) => {
					scratch[soul] = loaded[soul];
				});
			}
			diskCache[opt.prefix] = scratch;
		}
		disk = scratch;
	} catch (e) {
		disk = diskCache[opt.prefix] = Object.create(null);
	}
	size = (size || '').length;

	root.on('get', function (msg) {
		this.to.next(msg);
		const query = msg.get;
		let soul;
		let data;
		let field;
		if (!query || typeof (soul = query['#']) !== 'string') {
			return;
		}
		data = disk[soul] || undefined;
		if (data && typeof (field = query['.']) === 'string') {
			// Only one field was asked for.
			data =
				data[field] !== undefined && hasOwn.call(data, field)
					? Gun.state.ify({}, field, Gun.state.is(data, field), data[field], soul)
					: undefined;
		}
		Gun.on.get.ack(msg, data);
	});

	root.on('put', function (msg) {
		this.to.next(msg);
		const put = msg.put;
		const soul = put['#'];
		const key = put['.'];
		const id = msg['#'];
		const ok = msg.ok || '';
		// Do not store data nobody here asked for: https://github.com/amark/gun/issues/1377
		if (!(root.next || EMPTY)[soul]) {
			return;
		}
		disk[soul] = Gun.state.ify(disk[soul], key, put['>'], put[':'], soul);
		if (storageFull && size > 4999880) {
			root.on('in', { '@': id, err: 'localStorage max!' });
			return;
		}
		// Only ack original writes, and those relayed by peers with a probability that keeps the total
		// number of acks near what was asked for. TODO: use a batch id.
		if (!msg['@'] && (!msg._.via || Math.random() < ok['@'] / ok['/'])) {
			acks.push(id);
		}
		if (flushTimer) {
			return;
		}
		flushTimer = setTimeout(flush, 9 + size / 333); // 0.1MB = 0.3s, 5MB = 15s
	});
	function flush() {
		// Still busy and nothing to ack: write later.
		if (!acks.length && ((scheduler.turn || '').s || '').length) {
			setTimeout(flush, 99);
			return;
		}
		const ackIds = acks;
		clearTimeout(flushTimer);
		flushTimer = false;
		acks = [];
		stringify(disk, (err, text) => {
			try {
				if (!err) {
					store.setItem(opt.prefix, text);
				}
			} catch (e) {
				storageFull = e || 'localStorage failure';
				err = storageFull;
			}
			if (err) {
				Gun.log(
					err +
						" Consider using GUN's IndexedDB plugin for RAD for more storage space, https://gun.eco/docs/RAD#install"
				);
				root.on('localStorage:error', { err, get: opt.prefix, put: disk });
			}
			size = (text || '').length;

			scheduler.each(
				ackIds,
				(id) => {
					// A low ok value, because localStorage is not reliable.
					root.on('in', { '@': id, err, ok: 0 });
				},
				0,
				99
			);
		});
	}
});
	
}());