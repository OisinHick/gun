// gun/rad.js: experimental rewrite of RAD (sorted storage in chunk files) on top of Book.
//
// Not loaded by gun; very alpha and not API compatible with lib/radisk.js. RAD is also available as
// setTimeout.RAD and module.exports.
//   const store = RAD({file: 'radata', log});
//   store(word, value, (err, ok) => ...)    write; text, numbers, BigInt, booleans, null, and
//                                           objects and lists of those. NaN gives an error.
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
	const Book = timeout.Book || require('./src/book');
	RAD =
		timeout.RAD ||
		(timeout.RAD = function (opt) {
			let book;
			let store;
			let log;
			// The first page keeps this file name, also when a word is added that sorts before all others.
			let firstFile = '!';
			opt = opt || {};
			opt.file = String(opt.file || 'radata');
			log = opt.log || console.log;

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
				const invalid = unstorable(value);
				if (invalid) {
					if (reply) {
						reply(invalid);
					} else {
						log('ERR! ' + invalid);
					}
					return store;
				}
				// Write to memory now; the file follows once its page is loaded and any earlier write is
				// done.
				book(word, value);
				write(word, reply);
				return store;
			};
			// Makes `await store(word)` work.
			store.then = function (callback, onError) {
				const promise = new Promise((resolve, reject) => {
					store(store.word, (page, err) => (err ? reject(err) : resolve(page)));
				});
				return callback ? promise.then(callback, onError) : promise;
			};
			store.read = store.results = function (callback) {
				return store.then((page) => page.read(callback));
			};

			// Why a value cannot be stored, or undefined when it can. Text, numbers, BigInt, booleans and
			// null can, and objects and lists of them. NaN cannot: it is not equal to itself, so what is
			// read back could never be compared with what was written. `parents` is only passed when it
			// calls itself.
			function unstorable(value, parents) {
				switch (typeof value) {
					case 'number':
						return value === value ? undefined : 'Invalid value: NaN cannot be stored.';
					case 'symbol':
						return 'Invalid value: a symbol cannot be stored.';
					case 'object':
						break;
					default:
						return;
				}
				if (!value) {
					return;
				}
				parents = parents || [];
				if (parents.indexOf(value) >= 0) {
					return 'Invalid value: an object that contains itself cannot be stored.';
				}
				parents.push(value);
				const keys = Object.keys(value);
				for (let i = 0; i < keys.length; i++) {
					const invalid = unstorable(value[keys[i]], parents);
					if (invalid) {
						return invalid;
					}
				}
				parents.pop();
			}

			// Loads the page from disk, then calls reply(page, null, book) or reply(undefined, err).
			async function read(word, reply, page) {
				if (!reply) {
					return;
				}
				const target = page || book.page(word);
				get(target, (err, disk) => {
					if (err) {
						log('ERR! in read() get() cb', err);
						reply(undefined, err);
						return;
					}
					load(target, disk);
					reply(target, null, book);
				});
			}

			// Puts the text that was read from disk on its page.
			function load(page, disk) {
				if (!disk || page.loaded || disk === page.from) {
					return;
				}
				page.loaded = true;
				if (!page.from) {
					page.from = disk;
					page.size += disk.length;
					return;
				}
				// The page was split while its file was being read: add what memory does not have yet, to
				// whichever page it belongs on now.
				timeout.each(Book.slot(disk), (entry) => {
					const fields = Book.slot(entry);
					const word = Book.decode(fields[0]);
					if (!book.all[word]) {
						book(word, Book.decode(fields[1]));
						write(word);
					}
				});
			}

			// Saves the page of `word`.
			function write(word, reply) {
				save(book.page(word), reply);
			}
			// Saves a page. Callbacks that arrive while it is being saved wait in page.saving for the next
			// round. It goes by page, because its words can move to another page meanwhile.
			function save(page, reply) {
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
						if (err) {
							log('ERR! in write() get() cb ', err);
							callbacks = page.saving;
							page.saving = 0;
							timeout.each(callbacks, (callback) => {
								if (callback) {
									callback(err);
								}
							});
							return;
						}
						load(page, disk);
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
								save(page, callbacks);
							}
						});
					},
					page
				);
			}
			// Writes a file. put[name] = {data, next, callbacks} exists while it is being written, so that
			// get() can use the data. Only one write per file runs at a time, or an older one could finish
			// last; data that arrives meanwhile waits in `next`, and newer data replaces it.
			function put(file, data, callback) {
				const name = fileName(file);
				const active = put[name];
				if (active) {
					active.data = active.next = data;
					active.callbacks.push(callback);
					return;
				}
				const job = (put[name] = { data, callbacks: [] });
				RAD.put(
					name,
					data,
					(err, ok) => {
						delete put[name];
						if (job.next !== undefined) {
							put(file, job.next, (err, ok) => {
								timeout.each(job.callbacks, (callback) => callback(err, ok));
							});
						}
						callback(err, ok);
					},
					opt
				);
			}
			// Reads a page's file. get[name] lists the callbacks waiting for the same file.
			function get(file, callback) {
				if (file.from) {
					callback(null, file.from);
					return;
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
						if (typeof value === 'function') {
							value(undefined, err); // a read
						} else if (reply) {
							reply(err);
						}
						return;
					}
					if (book) {
						store(word, value, reply);
						return;
					}
					book = store.book = Book();
					// A damaged list reads as an empty one: the store starts again, and the old files stay on disk.
					listing = Book.slot(listing);
					if (listing.length) {
						book.list = listing;
						firstFile = Book.decode(Book.slot(listing[0])[0]);
					}
					// Book finds pages by their first word, and only RAD knows how the list writes it.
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
						// A page that was not used yet is still the text from the file.
						text +=
							'|' +
							(typeof page === 'string'
								? page
								: '`' + Book.escape(pageName(page)) + '`' + Book.encode(page.meta || null) + '`');
					}
					text += '|';
					return text;
				};
				book.split = function (next, page) {
					// The words that moved are not in any file yet. Wait until set() is done with the page.
					setTimeout(() => {
						save(next);
						save(page);
					}, 0);
					put(' ', '' + book.list, (err) => {
						if (err) {
							log('ERR! page list not saved', err);
						}
					});
				};
				return book;
			}

			// Text as a safe file name of at most 250 characters.
			function encodeName(text) {
				return encodeURIComponent(text).replace(/\*/g, '%2A').slice(0, 250);
			}
			function pageName(page) {
				return book && page === book.list[0] ? firstFile : page.substring();
			}
			function fileName(page) {
				return encodeName(typeof page === 'string' ? page : pageName(page));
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
// It does not use the storage plugins of lib/radisk.js, which have another interface.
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
		fs.mkdir(opt.file, { recursive: true }, (err) => {
			if (err) {
				return callback(err);
			}
			fs.writeFile(opt.file + '/' + file, data, callback);
		});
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
// It does not use the storage plugins of lib/radisk.js, which have another interface.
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
			try {
				storage[opt.file + '/' + file] = data;
			} catch (error) {
				callback(error); // full
				return;
			}
			callback(null, 1);
		}, 1);
	};
	RAD.get = function (file, callback, opt) {
		setTimeout(() => {
			callback(null, storage[opt.file + '/' + file]);
		}, 1);
	};
})();
