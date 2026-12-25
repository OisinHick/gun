// gun/rad.js: experimental rewrite of RAD (sorted storage in chunk files) on top of Book.
//
// Not loaded by gun; very alpha and not API compatible with lib/radisk.js. RAD is also available as
// setTimeout.RAD and module.exports.
//   const store = RAD({file: 'radata', log});
//   store(word, value, (err, ok) => ...)    write
//   store(word, (page, err) => ...)         load the page that holds the word
//   await store(word)                       the same, as a promise
// Pages are saved in one file each. The file ' ' holds the list of all pages.
// Storage goes through RAD.put(file, data, callback, opt) and RAD.get(file, callback, opt), which the
// two plugins below set for Node (fs) and browsers (localStorage).
(function () {
	let RAD;
	console.log(
		'Warning: Experimental rewrite of RAD to use Book. It is not API compatible with RAD yet and is very alpha.'
	);
	const timeout = setTimeout;
	const Book = timeout.Book || require('gun/src/book');
	RAD =
		timeout.RAD ||
		(timeout.RAD = function (opt) {
			let book;
			let store;
			let log;
			opt = opt || {};
			opt.file = String(opt.file || 'radata');
			log = opt.log || console.log;

			const existing = (timeout.RAD.has || (timeout.RAD.has = {}))[opt.file];
			// TODO: BUG? Nothing is ever stored here, so instances are not reused.
			if (existing) {
				return existing;
			}
			store = function rad(word, value, reply) {
				store.word = word;
				if (!book) {
					start(word, value, reply);
					return store;
				}
				if (value === undefined || typeof value === 'function') {
					// Read.
					const page = book.page(word);
					if (page.from) {
						if (value) {
							value(page, null);
						}
						return store;
					}
					read(word, value, page);
					return store;
				}
				// Write to memory now; the file follows once its page is loaded and any earlier write is
				// done.
				book(word, value);
				write(word, reply);
				return store;
			};
			// Makes `await store(word)` work. `promise` is only a local variable.
			store.then = function (callback, promise) {
				promise = new Promise((resolve, reject) => {
					store(store.word, resolve);
				});
				return callback ? promise.then(callback) : promise;
			};
			store.read = store.results = function (callback) {
				return new Promise(async (resolve, reject) => {
					resolve((await store(store.word)).read(callback));
				});
			};

			// Loads the page from disk, then calls reply(page, null, book) or reply(page.no, err).
			async function read(word, reply, page) {
				if (!reply) {
					return;
				}
				const target = page || book.page(word);
				get(target, (err, disk) => {
					if (err) {
						log('ERR! in read() get() cb', err);
						reply(target.no, err);
						return;
					}
					target.from = disk || target.from;
					reply(target, null, book);
				});
			}

			// Saves the page of `word`. Callbacks that arrive while it is being saved wait in
			// page.saving for the next round.
			function write(word, reply) {
				const page = book.page(word);
				// TODO: PERF: concat is slow (Rogowski). BUG? Unclear why the recursion gets here before
				// `saving` is 0.
				let callbacks = page.saving;
				if (callbacks) {
					if (reply || !callbacks.length) {
						page.saving = callbacks.concat(reply);
					}
					return;
				}
				page.saving = typeof reply === 'function' ? [reply] : reply || [];
				get(
					page,
					(err, disk) => {
						// TODO: BUG: the callbacks are never called.
						if (err) {
							log('ERR! in write() get() cb ', err);
							return;
						}
						page.from = disk || page.from;
						callbacks = page.saving;
						page.saving = [];
						put(page, '' + page, (err, ok) => {
							timeout.each(callbacks, (callback) => {
								if (callback) {
									callback(err, ok);
								}
							});
							callbacks = page.saving;
							page.saving = 0;
							if (callbacks.length) {
								write(word, callbacks);
							}
						});
					},
					page
				);
			}
			// Writes a file. put[name] holds the data meanwhile, so that get() can use it.
			function put(file, data, callback) {
				put[(file = fileName(file))] = { data };
				RAD.put(
					file,
					data,
					(err, ok) => {
						delete put[file];
						if (callback) {
							callback(err, ok);
						}
					},
					opt
				);
			}
			// Reads a page's file. get[name] lists the callbacks waiting for the same file.
			function get(file, callback) {
				// TODO: handle the error.
				if (!file) {
					return;
				}
				if (file.from) {
					callback(null, file.from);
					return;
				}
				// Gives the first page a common file name. TODO: BUG: keys with invisible ASCII characters
				// are untested and will likely be corrupted.
				if (book && book.list.length == 1) {
					file.first = file.first < '!' ? file.first : '!';
				}
				let pending = put[(file = fileName(file))];
				if (pending) {
					callback(undefined, pending.data);
					return;
				}
				pending = get[file];
				if (pending) {
					pending.push(callback);
					return;
				}
				get[file] = [callback];
				RAD.get(
					file,
					(err, data) => {
						pending = get[file] || '';
						delete get[file];
						timeout.each(pending, (callback) => {
							if (callback) {
								callback(err, data);
							}
						});
					},
					opt
				);
			}

			// Loads the list of pages, creates the book, then repeats the call that was waiting.
			function start(word, value, reply) {
				if (book) {
					store(word, value, reply);
					return;
				}
				get(' ', (err, listing) => {
					if (err) {
						log('ERR! in start() get()', err);
						if (reply) {
							reply(err);
						}
						return;
					}
					if (book) {
						store(word, value, reply);
						return;
					}
					book = store.book = Book();
					// TODO: check for corrupted data.
					listing = Book.slot(listing);
					if (listing.length) {
						book.list = listing;
					}
					// TODO: necessary, but this belongs in Book, not RAD.
					watch(book).parse = function (text) {
						return typeof text === 'string' ? Book.decode(Book.slot(text)[0]) : text;
					};
					store(word, value, reply);
				});
			}
			// Makes the book write its page list as text, and save it whenever a page splits.
			function watch(book) {
				book.list.toString = function () {
					let i = -1;
					let text = '';
					let page;
					while ((page = this[++i])) {
						text += '|' + '`' + Book.encode(page.substring()) + '`' + Book.encode(page.meta || null) + '`';
					}
					text += '|';
					return text;
				};
				book.split = function (next, page) {
					put(' ', '' + book.list, (err, ok) => {
						if (err) {
							console.log('ERR!');
						}
					});
				};
				return book;
			}

			// Text as a safe file name of at most 250 characters.
			function encodeName(text) {
				return encodeURIComponent(text).replace(/\*/g, '%2A').slice(0, 250);
			}
			function fileName(page) {
				return encodeName(page.substring());
			}

			return store;
		});
	timeout.each =
		timeout.each ||
		function (list, callback) {
			list.forEach(callback);
		};

	try {
		module.exports = RAD;
	} catch (error) {}
})();

// Storage in files, for Node.
// TODO: temporary; should use the actual RAD plugin interface.
(function () {
	let fs;

	try {
		fs = require('fs');
	} catch (error) {}
	if (!fs) {
		return;
	}

	const timeout = setTimeout;
	const RAD = timeout.RAD;
	RAD.put = function (file, data, callback, opt) {
		fs.writeFile(opt.file + '/' + file, data, callback);
	};
	RAD.get = function (file, callback, opt) {
		fs.readFile(opt.file + '/' + file, (err, data) => {
			if (err && (err.code || '').toUpperCase() === 'ENOENT') {
				return callback();
			}
			callback(err, (data || '').toString() || data);
		});
	};
})();

// Storage in localStorage, for browsers.
// TODO: temporary; should use the actual RAD plugin interface.
(function () {
	let storage;

	try {
		storage = localStorage;
	} catch (error) {}
	if (!storage) {
		return;
	}

	const timeout = setTimeout;
	const RAD = timeout.RAD;
	RAD.put = function (file, data, callback, opt) {
		setTimeout(() => {
			storage[opt.file + '/' + file] = data;
			callback(null, 1);
		}, 1);
	};
	RAD.get = function (file, callback, opt) {
		setTimeout(() => {
			callback(null, storage[opt.file + '/' + file]);
		}, 1);
	};
})();
