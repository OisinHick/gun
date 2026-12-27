// gun/lib/file.js: keeps the whole graph in one JSON file. For simple local development only,
// not designed for production. Written by Forrest Tait, modified by Mark to be part of core.
//
// Not loaded by lib/server.js. Active when opt.localStorage is true. Options: `file` names the file
// (default 'data.json'), and writes are saved together after `wait` milliseconds (default 1) or
// `batch` changes (default 10000). Exports attach(root, options), which lib/memdisk.js uses too.
const Gun = require('../gun');
const fs = require('fs');
const { ackError } = require('./radisk');

// Connects one GUN root to its file. `ok` is what an acknowledgement reports after a successful save,
// `indent` is passed to JSON.stringify().
function attach(root, { ok = 1, indent } = {}) {
	const opt = root.opt;
	const file = (opt.file = String(opt.file || 'data.json'));
	// This file replaces the RAD storage of lib/server.js, which would make a folder with the same name.
	if (!opt.store) {
		opt.rfs = false;
		opt.radisk = false;
	}
	// A damaged file throws here, instead of being replaced by an empty graph.
	const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
	const graph = Object.assign(Object.create(null), text ? JSON.parse(text) : {});
	let waitingAcks = new Set();
	let changes = 0;
	let isWriting = false;
	let flushTimer;

	// `put` has one property at a time: {'#': soul, '.': key, ':': value, '>': state}.
	root.on('put', function (msg) {
		this.to.next(msg);
		const { '#': soul, '.': key, ':': value, '>': state } = msg.put;
		const known = graph[soul];
		// Only acknowledge messages that are not acks themselves.
		if (!msg['@']) {
			waitingAcks.add(msg['#']);
		} else if (known && Gun.state.is(known, key) === state && known[key] === value) {
			return; // our own answer to a get comes back as a put
		}
		graph[soul] = Gun.state.ify(known, key, state, value, soul);
		changes += 1;
		if (changes >= (opt.batch || 10000)) {
			flush();
		} else if (!flushTimer) {
			flushTimer = setTimeout(flush, opt.wait || 1);
		}
	});

	root.on('get', function (msg) {
		this.to.next(msg);
		const lex = msg.get;
		const soul = lex && lex['#'];
		if (!soul) {
			return;
		}
		const souls =
			typeof soul === 'string' ? [soul] : Object.keys(graph).filter((name) => String.match(name, soul));
		const found = Object.create(null);
		for (const name of souls) {
			const node = select(graph[name], lex['.'], name);
			if (node) {
				found[name] = node;
			}
		}
		root.on('in', { '@': msg['#'], put: Object.keys(found).length ? found : undefined });
	});

	// Write the whole graph to the file, then acknowledge the messages it contains.
	function flush() {
		clearTimeout(flushTimer);
		flushTimer = null;
		if (isWriting || !changes) {
			return;
		}
		isWriting = true;
		changes = 0;
		const acks = waitingAcks;
		waitingAcks = new Set();
		save(file, JSON.stringify(graph, null, indent), (err) => {
			isWriting = false;
			for (const id of acks) {
				root.on('in', { '@': id, err: ackError(err, opt.log), ok: err ? undefined : ok });
			}
			flush();
		});
	}
}

// Replace the file at once, so that a crash or a full disk halfway cannot damage the only copy.
function save(name, text, callback) {
	// Write behind a symbolic link, instead of replacing the link. The file may not exist yet.
	fs.realpath(name, (missing, realName) => {
		const file = missing ? name : realName;
		const tmpFile = file + '.tmp';
		// The error that matters is the one we have; the temporary file may not even exist.
		function fail(err) {
			fs.unlink(tmpFile, () => callback(err));
		}
		fs.open(tmpFile, 'w', (openError, fd) => {
			if (openError) {
				callback(openError);
				return;
			}
			fs.writeFile(fd, text, (writeError) => {
				fs.fsync(fd, (syncError) => {
					fs.close(fd, (closeError) => {
						const err = writeError || syncError || closeError;
						if (err) {
							fail(err);
							return;
						}
						fs.rename(tmpFile, file, (renameError) => {
							if (renameError && renameError.code === 'EBUSY') {
								// The file itself is a mount (as in a container) and can only be written in place.
								fs.writeFile(file, text, fail);
								return;
							}
							if (renameError) {
								fail(renameError);
								return;
							}
							callback();
						});
					});
				});
			});
		});
	});
}

// A copy of the node with the properties that match `key`: a name, a match pattern or nothing for all.
// Returns undefined when there are none.
function select(node, key, soul) {
	let copy;
	for (const name of Object.keys(node || {})) {
		if (name !== '_' && (key === undefined || String.match(name, key))) {
			copy = Gun.state.ify(copy, name, Gun.state.is(node, name), node[name], soul);
		}
	}
	return copy;
}

Gun.on('create', function (root) {
	this.to.next(root);
	if (root.opt.localStorage !== true) {
		return;
	}
	Gun.log.once(
		'file-warning',
		'WARNING! This `file.js` module for gun is intended for local development testing only!'
	);
	attach(root);
});

module.exports = attach;
