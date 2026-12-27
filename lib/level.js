// gun/lib/level.js: storage adapter for LevelDB-like stores (levelup and compatible).
//
// Not loaded by lib/server.js. Pass the store as opt.level; it needs get(key, callback) and
// put(key, value, callback). Each soul is one entry that holds the whole node.
// In Node it exports an EventEmitter that emits 'create', 'put', 'get' and 'error', for debugging.
//
// CAUTION: this adapter does NOT handle encoding. Give it a store with an encoding mechanism, like
// the encoding-down package. Based on the localStorage adapter in 05349a5.
const Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');
const Radisk = typeof window !== 'undefined' ? window.Radisk : require('./radisk');
let debug = false;
// The error for an ack, see lib/radisk.js. In browsers that file may not be loaded.
function ackError(err, log) {
	if (!err) {
		return undefined;
	}
	return Radisk && Radisk.ackError ? Radisk.ackError(err, log) : '' + err;
}
// An EventEmitter throws 'error' events that nobody listens to, which would stop the write queue.
function reportError(err) {
	if (debug && err && debug.listenerCount('error')) {
		debug.emit('error', err);
	}
}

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

	// The whole node is read, changed and written back, so writes to one soul must not overlap.
	// Maps a soul to its waiting writes.
	const waiting = new Map();
	function enqueue(soul, write) {
		const queue = waiting.get(soul);
		if (queue) {
			queue.push(write);
			return;
		}
		waiting.set(soul, [write]);
		next(soul);
	}
	function next(soul) {
		const queue = waiting.get(soul);
		if (!queue.length) {
			waiting.delete(soul);
			return;
		}
		queue.shift()(() => next(soul));
	}
	// callback(err, node); a missing node is not an error.
	function read(soul, callback) {
		opt.level.get(soul, (err, data) => {
			if (err && (err.notFound || err.name === 'NotFoundError' || err.code === 'LEVEL_NOT_FOUND')) {
				err = undefined;
			}
			reportError(err);
			callback(err, data);
		});
	}

	root.on('put', function (msg) {
		this.to.next(msg);

		const put = msg.put;
		const soul = put['#'];
		const value = put[':'];

		if (debug) {
			debug.emit('put', soul, value);
		}

		// Answers the message, unless it was an answer itself.
		function answer(err) {
			if (!msg['@']) {
				root.on('in', { '@': msg['#'], err: ackError(err, opt.log), ok: err ? undefined : 0 });
			}
		}

		enqueue(soul, (done) => {
			read(soul, (err, node) => {
				if (err) {
					done();
					return answer(err);
				}
				node = Gun.state.ify(node, put['.'], put['>'], value, soul);
				opt.level.put(soul, node, (err) => {
					reportError(err);
					done();
					answer(err);
				});
			});
		});
	});

	root.on('get', function (msg) {
		this.to.next(msg);

		const lex = msg.get;
		const soul = lex && lex['#'];
		if (typeof soul !== 'string') {
			return;
		}
		const key = lex['.'];

		if (debug) {
			debug.emit('get', soul);
		}

		read(soul, (err, node) => {
			let found = node;
			if (node && key) {
				// Keep only the key, or the keys that match the LEX, that was asked for.
				found = undefined;
				Object.keys(node).forEach((name) => {
					if (name !== '_' && String.match(name, key)) {
						found = Gun.state.ify(found, name, Gun.state.is(node, name), node[name], soul);
					}
				});
			}
			root.on('in', { '@': msg['#'], put: found && { [soul]: found }, err: ackError(err, opt.log) });
		});
	});

	nextHandler.next(root);
});

// Export debug interface
if (typeof window === 'undefined') {
	const EventEmitter = require('events').EventEmitter;
	module.exports = debug = new EventEmitter();
}
