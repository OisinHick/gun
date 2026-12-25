// gun/lib/level.js: storage adapter for LevelDB-like stores (levelup and compatible).
//
// Not loaded by lib/server.js. Pass the store as opt.level; it needs get(key, callback) and
// put(key, value, callback). Each soul is one entry that holds the whole node.
// In Node it exports an EventEmitter that emits 'create', 'put', 'get' and 'error', for debugging.
//
// CAUTION: this adapter does NOT handle encoding. Give it a store with an encoding mechanism, like
// the encoding-down package. Based on the localStorage adapter in 05349a5.
const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
let debug = false;

Gun.on('opt', function (root) {
	const opt = root.opt;
	const nextHandler = this.to;

	if (debug) {
		debug.emit('create');
	}
	if (root.once) {
		return nextHandler.next(root);
	}

	// Check that opt.level implements what we need. It intentionally does not check for levelup itself,
	// to allow other stores with the same API.
	if (
		!opt.level ||
		typeof opt.level !== 'object' ||
		typeof opt.level.get !== 'function' ||
		typeof opt.level.put !== 'function'
	) {
		return nextHandler.next(root);
	}

	root.on('put', function (msg) {
		this.to.next(msg);

		// Extract data from message
		const put = msg.put;
		const soul = put['#'];
		const key = put['.'];
		const value = put[':'];
		const state = put['>'];

		if (debug) {
			debug.emit('put', soul, value);
		}

		// Fetch previous version
		opt.level.get(soul, (err, data) => {
			if (err && err.name === 'NotFoundError') {
				err = undefined;
			}
			if (debug && err) {
				debug.emit('error', err);
			}
			if (err) {
				return;
			}

			// Merge the value into the stored node
			data = Gun.state.ify(data, key, state, value, soul);

			// Write into storage
			opt.level.put(soul, data, (err) => {
				if (err) {
					return;
				}
				if (debug) {
					debug.emit('put', soul, value);
				}

				// Bail if message was an ack
				if (msg['@']) {
					return;
				}

				// Send ack back
				root.on('in', {
					'@': msg['#'],
					ok: 0
				});
			});
		});
	});

	root.on('get', function (msg) {
		this.to.next(msg);

		// Extract soul from message
		const lex = msg.get;
		let soul;
		if (!lex || !(soul = lex['#'])) {
			return;
		}
		const key = lex['.'];

		if (debug) {
			debug.emit('get', soul);
		}

		// Fetch data from storage
		opt.level.get(soul, (err, data) => {
			if (err) {
				return;
			}

			// Only one key was asked for: keep just that one
			if (data && key) {
				data = Gun.state.ify({}, key, Gun.state.is(data, key), data[key], soul);
			}

			// Emulate incoming ack
			root.on('in', {
				'@': msg['#'],
				put: data && { [soul]: data }
			});
		});
	});

	nextHandler.next(root);
});

// Export debug interface
if (typeof window === 'undefined') {
	const EventEmitter = require('events').EventEmitter;
	module.exports = debug = new EventEmitter();
}
