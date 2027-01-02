/*
 * gun.js — the GUN core engine (realtime, decentralized graph sync).
 *
 * This single file bundles several small modules (each wrapped in USE(function(module){...})
 * so it can run unbuilt in both browsers and Node). Together they provide:
 *  - The chain API: gun.get / put / set / on / once / off / back / chain / map / opt
 *    (`val` is the old name for `once`; that alias is not defined here).
 *  - An in-memory graph (root.graph) of nodes keyed by "soul" (node id).
 *  - CRDT merge ("HAM"): every field carries a state number (a monotonic
 *    timestamp from Gun.state). Merges are per-field last-write-wins by state,
 *    with a deterministic tie-break on the serialized value and deferral of future states.
 *  - Mesh / DAM networking: dedup, ack routing, batching and relaying of messages
 *    between peers, plus a default WebSocket client transport and a
 *    localStorage persistence adapter for browsers.
 *  - At the bottom, deprecated legacy utility shims: module-local Type.fn/bi/num/
 *    text/list/obj/val/graph + Node/Val helpers, each warning via DEP().
 *
 * Entry points: browser.js simply re-exports this file. lib/server.js requires
 * this file and then layers Node-only plugins on top (serve, storage/RAD, wire,
 * SEA/AXE if present, etc.), defaulting opt.super and opt.faith to true.
 *
 * Internals communicate through the `onto` event emitter: each event is a
 * middleware chain, and every listener must call this.to.next(msg) to pass it on.
 */
(function () {
	let moduleRef;

	/* UNBUILD */
	// Minimal module loader for this bundle. Two call shapes:
	//   USE(function (module) {...})(USE, './name')  define a bundled module
	//   USE('./name')                                get a bundled module's exports
	function USE(pathOrFactory) {
		return pathOrFactory.slice
			? USE[moduleName(pathOrFactory)]
			: function (registeredModule, path) {
					pathOrFactory((registeredModule = { exports: {} }));
					USE[moduleName(path)] = registeredModule.exports;
				};
		function moduleName(modulePath) {
			return modulePath.split('/').slice(-1).toString().replace('.js', '');
		}
	}
	if (typeof module !== 'undefined') {
		moduleRef = module;
	}
	/* UNBUILD */

	// ============================================================
	// SECTION: shim — generic JS utilities (String.random/match/hash, Object.*, setTimeout.poll/turn/each CPU scheduling)
	// ============================================================
	USE((module) => {
		// Random text of `length` characters (default 24) picked from `alphabet`.
		String.random = function (length, alphabet) {
			let result = '';
			length = length || 24; // A random string of length 0 makes no sense, so 0 also means "use the default".
			alphabet = alphabet || '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
			while (length-- > 0) {
				result += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
			}
			return result;
		};
		const hasOwn = Object.prototype.hasOwnProperty;
		// Does `text` satisfy a LEX pattern? A string pattern means equality. An object pattern may hold
		// '=' (equal), '*' (prefix), '>' and '<' (inclusive lower and upper bound).
		String.match = function (text, pattern) {
			if (typeof text !== 'string') {
				return false;
			}
			if (typeof pattern === 'string') {
				return text === pattern;
			}
			if (!pattern || typeof pattern !== 'object') {
				return false;
			}
			let operand = pattern['='];
			if (operand !== undefined && hasOwn.call(pattern, '=')) {
				return text === operand;
			}
			operand = pattern['*'];
			if (operand !== undefined && hasOwn.call(pattern, '*')) {
				if (typeof operand !== 'string' || text.slice(0, operand.length) !== operand) {
					return false;
				}
				if (!hasOwn.call(pattern, '>') && !hasOwn.call(pattern, '<')) {
					return true;
				}
			}
			operand = pattern['>'];
			const lowerBound = operand !== undefined && hasOwn.call(pattern, '>') ? operand : undefined;
			operand = pattern['<'];
			const upperBound = operand !== undefined && hasOwn.call(pattern, '<') ? operand : undefined;
			if (lowerBound !== undefined && upperBound !== undefined) {
				return !!(text >= lowerBound && text <= upperBound);
			}
			if (lowerBound !== undefined) {
				return text >= lowerBound;
			}
			if (upperBound !== undefined) {
				return text <= upperBound;
			}
			return false;
		};
		// Is `pattern` a LEX object without a condition on the text? Then it only holds options, such as
		// '-' (reverse order) and '%' (byte limit), and a query with it asks for every key. String.match
		// itself matches nothing with such a pattern, which is what SEA needs for certificates.
		String.match.open = function (pattern) {
			return (
				!!pattern &&
				typeof pattern === 'object' &&
				!hasOwn.call(pattern, '=') &&
				!hasOwn.call(pattern, '*') &&
				!hasOwn.call(pattern, '>') &&
				!hasOwn.call(pattern, '<')
			);
		};
		// Does this LEX query, {'.': pattern} or a pattern, ask for the highest key first ('-')?
		String.match.reversed = function (lex) {
			const pattern = (lex && (lex['.'] || lex['#'])) || lex;
			return !!pattern && typeof pattern === 'object' && !!(pattern['-'] || lex['-']);
		};
		// 32-bit string hash (same algorithm as Java's hashCode). Pass a previous result as `hash` to
		// continue hashing a long text in chunks.
		String.hash = function (text, hash) {
			if (typeof text !== 'string') {
				return;
			}
			hash = hash || 0;
			if (!text.length) {
				return hash;
			}
			for (let i = 0, length = text.length; i < length; ++i) {
				const charCode = text.charCodeAt(i);
				hash = (hash << 5) - hash + charCode;
				hash |= 0;
			}
			return hash;
		};
		// True only for plain {...} objects (not arrays, dates, class instances with a tag, null...).
		Object.plain = function (value) {
			return value
				? typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]'
				: false;
		};
		// True if the object has no own keys, other than those listed in `ignoredKeys`.
		Object.empty = function (object, ignoredKeys) {
			for (const key in object) {
				if (hasOwn.call(object, key) && (!ignoredKeys || ignoredKeys.indexOf(key) == -1)) {
					return false;
				}
			}
			return true;
		};
		if (!Object.keys) {
			Object.keys = function (object) {
				const keys = [];
				for (const key in object) {
					if (hasOwn.call(object, key)) {
						keys.push(key);
					}
				}
				return keys;
			};
		}
		if (!Object.create) {
			Object.create = function () {
				return {};
			};
		}
		if (!Object.assign) {
			Object.assign = function (target) {
				for (let i = 1, key; i < arguments.length; i++) {
					const source = arguments[i];
					if (source) {
						for (key in source) {
							if (hasOwn.call(source, key)) {
								target[key] = source[key];
							}
						}
					}
				}
				return target;
			};
		}
		// Safe hasOwnProperty check: works for null and for objects without a prototype.
		Object.has = function (object, key) {
			return object && hasOwn.call(object, key);
		};
		// setTimeout.poll(fn): run fn now while this turn has been busy for less than `hold` ms,
		// otherwise give the event loop a chance to run first.
		(function () {
			const scheduler = setTimeout;
			let turnStartedAt = 0;
			let callsThisTurn = 0;
			const yieldToEventLoop =
				(typeof setImmediate !== 'undefined' && setImmediate) ||
				(function (channel, pendingFn) {
					if (typeof MessageChannel === 'undefined') {
						return scheduler;
					}
					channel = new MessageChannel();
					channel.port1.onmessage = function (event) {
						if (event.data == '') {
							pendingFn();
						}
					};
					return function (fn) {
						pendingFn = fn;
						channel.port2.postMessage('');
					};
				})();
			const clock = (scheduler.check = scheduler.check ||
				(typeof performance !== 'undefined' && performance) || {
					now: function () {
						return Date.now();
					}
				});
			scheduler.hold = scheduler.hold || 9; // Milliseconds of work per turn; about half a frame. Benchmarked faster than < 1ms.
			scheduler.poll =
				scheduler.poll ||
				function (fn) {
					if (scheduler.hold >= clock.now() - turnStartedAt && callsThisTurn++ < 3333) {
						fn();
						return;
					}
					yieldToEventLoop(
						() => {
							turnStartedAt = clock.now();
							fn();
						},
						(callsThisTurn = 0)
					);
				};
		})();
		// setTimeout.turn(f): queue f to run in turns on a shared scheduler instead of blocking;
		// setTimeout.each(list, fn, done, chunk): iterate a list a chunk (default 9) at a time across turns,
		// stopping early if fn returns a value, then call done.
		// Too many pollers would block, so turn() puts them all in one queue that takes turns.
		(function () {
			let task;
			let runNextTask;
			let poll;
			let queue;
			const scheduler = setTimeout;
			const turn = (scheduler.turn =
				scheduler.turn ||
				function (fn) {
					if (queue.push(fn) == 1) {
						poll(runNextTask);
					}
				});
			queue = turn.s = [];
			poll = scheduler.poll;
			let position = 0;
			runNextTask = function () {
				task = queue[position++];
				if (task) {
					task();
				}
				if (position == queue.length || position == 99) {
					queue = turn.s = queue.slice(position);
					position = 0;
				}
				if (queue.length) {
					poll(runNextTask);
				}
			};
		})();
		(function () {
			const scheduler = setTimeout;
			const turn = scheduler.turn;
			(scheduler.each =
				scheduler.each ||
				function (list, visit, done, chunkSize) {
					chunkSize = chunkSize || 9;
					(function nextChunk(chunk, chunkLength, result) {
						chunk = (list || []).splice(0, chunkSize);
						chunkLength = chunk.length;
						if (chunkLength) {
							for (let i = 0; i < chunkLength; i++) {
								result = visit(chunk[i]);
								if (result !== undefined) {
									break;
								}
							}
							if (result === undefined) {
								turn(nextChunk);
								return;
							}
						}
						if (done) {
							done(result);
						}
					})();
				})();
		})();
	})(USE, './shim');

	// ============================================================
	// SECTION: onto — tiny event emitter used for every internal event / middleware chain
	// ============================================================
	USE((module) => {
		if (!Object.create) {
			Object.create = function () {
				return {};
			};
		}
		// onto(tag, fn, as): append listener fn to the linked list for `tag`; returns a handle with .off().
		// onto(tag, data): fire `tag` with data. Only the FIRST listener is called; each listener
		// must call this.to.next(data) to pass it to the next one (middleware style).
		// Inside a listener, `this` is the handle: this.as = context, this.off() unsubscribes.
		module.exports = function onto(tag, listenerOrData, context) {
			if (!tag) {
				return { to: onto };
			}
			const isListener = typeof listenerOrData === 'function';
			tag =
				(this.tag || (this.tag = Object.create(null)))[tag] ||
				(isListener &&
					(this.tag[tag] = {
						tag,
						to: (onto._ = {
							next: function (data) {
								const nextListener = this.to;
								if (nextListener) {
									nextListener.next(data);
								}
							}
						})
					}));
			if (isListener) {
				const listener = {
					off:
						onto.off ||
						(onto.off = function () {
							if (this.next === onto._.next) {
								return true;
							}
							if (this === this.the.last) {
								this.the.last = this.back;
							}
							this.to.back = this.back;
							this.next = onto._.next;
							this.back.to = this.to;
							if (this.the.last === this.the) {
								delete this.on.tag[this.the.tag];
							}
						}),
					to: onto._,
					next: listenerOrData,
					the: tag,
					on: this,
					as: context
				};
				(listener.back = tag.last || tag).to = listener;
				return (tag.last = listener);
			}
			tag = tag.to;
			if (tag && listenerOrData !== undefined) {
				tag.next(listenerOrData);
			}
			return tag;
		};
	})(USE, './onto');

	// ============================================================
	// SECTION: book — experimental paged, sorted key/value store (setTimeout.Book) with a text encoding
	// ============================================================
	USE((module) => {
		// Book is a replacement for JS objects/maps/dictionaries: sorted words kept on pages that split when full.
		// Book(text) returns book(word) to read and book(word, value) to write.
		const scheduler = setTimeout;
		const Book =
			scheduler.Book ||
			(scheduler.Book = function (text) {
				let bookInstance;
				bookInstance = function book(word, value) {
					const existing = bookInstance.all[word];
					if (value === undefined) {
						return (existing && existing.is) || bookInstance.get(existing || word);
					}
					if (existing) {
						const itsPage = existing.page;
						if (itsPage) {
							itsPage.size += size(value) - size(existing.is);
							itsPage.text = '';
						}
						existing.text = '';
						existing.is = value;
						return bookInstance;
					}
					return bookInstance.set(word, value);
				};
				// A page that is edited is written with '|' as the separator, also when `text` had another one.
				bookInstance.list = [
					{
						from: text,
						size: (text || '').length,
						substring: pageSubstring,
						toString: pageToString,
						book: bookInstance,
						get: bookInstance,
						read: list
					}
				];
				bookInstance.page = page;
				bookInstance.set = set;
				bookInstance.get = get;
				bookInstance.all = Object.create(null);
				return bookInstance;
			});
		const DEFAULT_PAGE_SIZE = 2 ** 12;

		// Find the page that `word` belongs on.
		function page(word) {
			const currentBook = this;
			const pages = currentBook.list;
			const index = spot(word, pages, currentBook.parse);
			let found = pages[index];
			// A page list that rad.js loaded from storage is raw text until a page is used.
			if (typeof found === 'string') {
				pages[index] = found = {
					size: -1,
					first: currentBook.parse ? currentBook.parse(found) : found,
					substring: pageSubstring,
					toString: pageToString,
					book: currentBook,
					get: currentBook,
					read: list
				};
			}
			return found;
		}
		function get(word) {
			if (!word) {
				return;
			}
			// Already an entry. Compare with undefined because its value may be falsy.
			if (word.is !== undefined) {
				return word.is;
			}
			const currentBook = this;
			const existing = currentBook.all[word];
			if (existing) {
				return existing.is;
			}
			// Lookups are exact, so a loaded word would have been found above, unless its page is unparsed text.
			const page = currentBook.page(word);
			// Nothing unparsed to search.
			if (!page || !page.from) {
				return;
			}
			return got(word, page);
		}
		// Exact lookup inside one page: the value, or undefined. Leaves the index of the entry in `got.i`,
		// for mix(). An entry that is still raw text is parsed and kept.
		function got(word, page) {
			const currentBook = page.book;
			const entries = from(page) || [];
			const index = spot(word, entries, entryWord);
			let entry = entries[index];
			if (!entry || entryWord(entry) !== '' + word) {
				return;
			}
			got.i = index;
			if (typeof entry === 'string') {
				entry = entries[index] = {
					word: '' + word,
					is: Book.decode(slot(entry)[1]),
					page,
					substring: entrySubstring,
					toString: entryToString
				};
			}
			currentBook.all[word] = entry;
			return entry.is;
		}

		// The word of an entry: parsed entries are objects, the others are still raw text.
		function entryWord(entry) {
			return typeof entry === 'string' ? Book.decode(slot(entry)[0]) : (entry || '').word;
		}

		// Binary search: index of the last entry that is <= word (0 if there is none).
		// Pages and entries give their first word with substring(); their toString() is the encoded text.
		function spot(word, entries, decodeEntry) {
			let low = 0;
			let high = entries.length;
			let index = high >> 1;
			word = '' + word;
			while (index !== low) {
				if (word < wordAt(entries, index, decodeEntry)) {
					high = index;
				} else if (wordAt(entries, index + 1, decodeEntry) <= word) {
					low = index;
				} else {
					break; // entries[index] <= word < entries[index + 1]
				}
				index = (low + high) >> 1;
			}
			return index;
		}
		function wordAt(entries, index, decodeEntry) {
			const entry = entries[index];
			return ((decodeEntry ? decodeEntry(entry) : entry) || '').substring();
		}

		// Parse a page's raw text into its list of entries (once).
		function from(itsPage) {
			if (typeof itsPage.from !== 'string') {
				return itsPage.from;
			}
			itsPage.from = slot(itsPage.from);
			return itsPage.from;
		}
		// Read every entry of a page in order; returns what visit(value, word, page) returned.
		function list(visit) {
			return sort(this).map((entry) => {
				const word = entryWord(entry);
				const value = this.get(word);
				return visit ? visit(value, word, this) : value;
			});
		}

		// Insert or update a word. New words wait unsorted in page.limbo until the page is read or split.
		function set(word, value) {
			// PERF: random writes are decent, but short or sequential keys seem much slower.
			const currentBook = this;
			let entry = currentBook.all[word];
			// Words already in memory always match exactly.
			if (entry) {
				return currentBook(word, value);
			}
			word = '' + word;
			const page = currentBook.page(word);
			if (page && page.from) {
				// The word may exist in text that has not been parsed yet.
				currentBook.get(word);
				if (currentBook.all[word]) {
					return currentBook(word, value);
				}
			}
			// Definitely an insert.
			entry = currentBook.all[word] = {
				word,
				is: value,
				page,
				substring: entrySubstring,
				toString: entryToString
			};
			page.first = page.first < word ? page.first : word;
			if (!page.limbo) {
				page.limbo = [];
			}
			page.limbo.push(entry);
			currentBook(word, value);
			page.size += size(word) + size(value);
			if ((currentBook.PAGE || DEFAULT_PAGE_SIZE) < page.size) {
				split(page, currentBook);
			}
			return currentBook;
		}

		// Move the upper half of a full page to a new page.
		function split(fullPage, currentBook) {
			const entries = sort(fullPage);
			const entryCount = entries.length;
			let i = (entryCount / 2) >> 0;
			const middle = i;
			const middleEntry = entries[middle];
			let entry;
			const newPage = {
				first: middleEntry.substring(),
				size: 0,
				substring: pageSubstring,
				toString: pageToString,
				book: currentBook,
				get: currentBook,
				read: list
			};
			const movedEntries = (newPage.from = []);
			while ((entry = entries[i++])) {
				movedEntries.push(entry);
				if (typeof entry === 'string') {
					newPage.size += entry.length;
					continue;
				}
				newPage.size += size(entry.word) + size(entry.is);
				entry.page = newPage;
			}
			fullPage.from = fullPage.from.slice(0, middle);
			fullPage.size -= newPage.size;
			currentBook.list.splice(spot(newPage.first, currentBook.list, currentBook.parse) + 1, 0, newPage);
			if (currentBook.split) {
				currentBook.split(newPage, fullPage);
			}
		}

		// Split encoded text like "|a|b|" into fields. The first character is the separator, and the
		// last one has to be the same. Any other text is not a list of fields, and gives no fields.
		function slot(text) {
			text = text || '';
			const end = text.length - 1;
			if (end < 1 || text[0] !== text[end]) {
				return [];
			}
			return heal(text.substring(1, end).split(text[0]), text[0]);
		}
		Book.slot = slot;
		// Rejoin fields that contained the separator. encode() marks them with a separator count, which
		// shows up here as an empty field followed by that count.
		function heal(parts, separator) {
			// Fast path: nothing escaped (about 700M ops/sec on 4KB of random numbers).
			let emptyIndex = parts.indexOf('');
			if (emptyIndex < 0) {
				return parts;
			}
			// Empty text.
			if (parts.length == 1) {
				return [];
			}
			const healed = parts.slice(0, emptyIndex);
			let position = emptyIndex;
			while (emptyIndex >= 0) {
				for (; position < emptyIndex; position++) {
					healed.push(parts[position]);
				}
				const count = parseInt(parts[emptyIndex + 1], 10);
				const end = emptyIndex + 2 + count;
				// Not escaped by encode(), or cut off: the text is damaged from here on.
				if (!(count > 0) || end > parts.length) {
					return healed;
				}
				healed.push(parts.slice(emptyIndex, end).join(separator || '|')); // rejoin the escaped value
				position = end;
				emptyIndex = parts.indexOf('', end);
			}
			for (; position < parts.length; position++) {
				healed.push(parts[position]);
			}
			return healed;
		}

		// Approximate size in characters; numbers and booleans count as at least 1.
		function size(value) {
			if (value && typeof value === 'object') {
				return Book.encode(value).length;
			}
			return (value || '').length || 1;
		}
		function entrySubstring() {
			return this.word;
		}
		function entryToString() {
			return (this.text = this.text || ':' + Book.escape(this.word) + ':' + Book.escape(this.is) + ':');
		}
		function pageSubstring(start, end) {
			return (this.first || this.word || entryWord((from(this) || '')[0]) || '').substring(start, end);
		}
		function pageToString() {
			return (this.text = this.text || text(this));
		}
		function text(itsPage) {
			// PERF: text that was read but never edited is returned as is.
			// An empty page is '||', which slot() reads as no entries.
			if (itsPage.limbo) {
				sort(itsPage);
			}
			return typeof itsPage.from === 'string' ? itsPage.from : '|' + (itsPage.from || []).join('|') + '|';
		}

		// Entries of a page in sorted order, with pending inserts merged in.
		function sort(itsPage, pending) {
			const entries = (itsPage.from =
				typeof itsPage.from === 'string' ? slot(itsPage.from) : itsPage.from || []);
			pending = pending || itsPage.limbo;
			if (!pending) {
				return entries;
			}
			return mix(itsPage).sort((a, b) => {
				return entryWord(a) < entryWord(b) ? -1 : 1;
			});
		}
		// Merge pending inserts into the page's entries (unsorted).
		function mix(itsPage, pending) {
			pending = pending || itsPage.limbo || [];
			itsPage.limbo = null;
			let position = 0;
			let entry;
			const entries = itsPage.from;
			while ((entry = pending[position++])) {
				if (got(entry.word, itsPage) !== undefined) {
					entries[got.i] = entry; // the newer write wins; Book knows no HAM states
					itsPage.book.all[entry.word] = entry; // got() put the old entry there
				} else {
					entries.push(entry);
				}
			}
			return entries;
		}

		// Text that has `separator` in it gets the separator and the number of them in front, so that
		// heal() can put the fields back together that slot() cuts it into.
		function counted(text, separator) {
			let count = 0;
			let index = text.indexOf(separator);
			while (index != -1) {
				count++;
				index = text.indexOf(separator, index + 1);
			}
			return (count ? separator + count : '') + text;
		}
		// Encode a value as text: strings start with '"', numbers with their sign (a BigInt also ends with
		// 'n'), booleans are + and -, null is a space.
		// An object is '{' and a list is '[', followed by their encoded fields with the separator between
		// them: for an object the keys, sorted, each followed by its value. Fields that are undefined, a
		// function or a symbol are left out of an object, and are null in a list, as in JSON.
		// Do not use ", +, -, {, [, %, a space or a digit as the separator.
		Book.encode = function (value, separator) {
			let fields;
			separator = separator || '|';
			switch (typeof value) {
				case 'string':
					return counted('"' + value, separator);
				case 'number':
					return value < 0 ? '' + value : '+' + value;
				case 'bigint':
					return (value < 0 ? '' : '+') + value + 'n';
				case 'boolean':
					return value ? '+' : '-';
				case 'object':
					if (!value) {
						return ' ';
					}
					fields = [];
					if (Array.isArray(value)) {
						for (let i = 0; i < value.length; i++) {
							fields.push(Book.encode(value[i], separator) || ' ');
						}
						return counted('[' + fields.join(separator), separator);
					}
					for (const key of Object.keys(value).sort()) {
						const field = Book.encode(value[key], separator);
						if (field !== undefined) {
							fields.push(Book.encode(key, separator), field);
						}
					}
					return counted('{' + fields.join(separator), separator);
			}
		};
		// Like encode(), for a field inside an entry or a page list: a text with a separator in it is written
		// as '%"' followed by the text with those characters as %XX, so that slot() cannot split it.
		// An object or a list with such a character in it is written as '%{' followed by its encoded text,
		// changed in the same way.
		Book.escape = function (value) {
			let mark = '%"';
			if (value && typeof value === 'object') {
				value = Book.encode(value);
				mark = '%{';
			} else if (typeof value !== 'string') {
				return Book.encode(value);
			}
			if (!/[|:`]/.test(value)) {
				return mark === '%{' ? value : Book.encode(value);
			}
			return (
				mark +
				value.replace(/[%|:`]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase())
			);
		};
		// The reverse of encode() and escape().
		Book.decode = function (text) {
			let value;
			if (typeof text !== 'string') {
				return;
			}
			switch (text) {
				case ' ':
					return null;
				case '-':
					return false;
				case '+':
					return true;
			}
			switch (text[0]) {
				case '-':
				case '+':
					if (text[text.length - 1] === 'n' && /^[-+]\d+n$/.test(text)) {
						return BigInt(text.slice(0, -1));
					}
					return parseFloat(text);
				case '"':
					return text.slice(1);
				case '%':
					value = text.slice(2).replace(/%(25|7C|3A|60)/g, (escaped, code) => {
						return String.fromCharCode(parseInt(code, 16));
					});
					return text[1] === '{' ? Book.decode(value) : value;
				case '{':
				case '[':
					return decodeFields(text, text.length > 1 ? text.slice(1).split('|') : [], '|');
			}
			// The text begins with its separator and the number of them.
			const separator = text[0];
			let start = 1;
			while (text[start] >= '0' && text[start] <= '9') {
				start++;
			}
			if (text[start] === '{' || text[start] === '[') {
				return decodeFields(text[start], text.slice(start + 1).split(separator), separator);
			}
			return text.slice(text.indexOf('"') + 1);
		};
		// Build the object ('{') or the list ('[') from its encoded fields.
		function decodeFields(kind, parts, separator) {
			const fields = heal(parts, separator);
			if (kind[0] === '[') {
				return fields.map(Book.decode);
			}
			const object = {};
			for (let i = 0; i + 1 < fields.length; i += 2) {
				const key = Book.decode(fields[i]);
				// Assigning to '__proto__' would change the prototype instead of adding a field.
				Object.defineProperty(object, key, {
					value: Book.decode(fields[i + 1]),
					enumerable: true,
					writable: true,
					configurable: true
				});
			}
			return object;
		}

		// Same algorithm as String.hash.
		Book.hash = function (text, hash) {
			if (typeof text !== 'string') {
				return;
			}
			hash = hash || 0;
			if (!text.length) {
				return hash;
			}
			for (let i = 0, length = text.length; i < length; ++i) {
				const n = text.charCodeAt(i);
				hash = (hash << 5) - hash + n;
				hash |= 0;
			}
			return hash;
		};

		try {
			module.exports = Book;
		} catch (e) {}
	})(USE, './book');

	// ============================================================
	// SECTION: valid — checks whether a value may be stored in the graph
	// ============================================================
	// isValid(value) is truthy for null, strings, booleans, finite numbers (all give true) and links
	// (gives the soul string).
	USE((module) => {
		// Valid values are a subset of JSON: null, binary, number (!Infinity), text,
		// or a soul relation. Arrays need special algorithms to handle concurrency,
		// so they are not supported directly. Use an extension that supports them if
		// needed but research their problems first.
		USE('./shim');
		const hasOwn = Object.prototype.hasOwnProperty;
		const objectPrototype = Object.prototype;
		const toStringTag = typeof Symbol !== 'undefined' && Symbol.toStringTag;
		// Returns the soul if value is exactly a link object {'#': soul} with no other keys, else false.
		function link(value) {
			const soul = value['#'];
			if (typeof soul !== 'string' || !soul || !hasOwn.call(value, '#')) {
				return false;
			}
			if (
				(value._ !== undefined && hasOwn.call(value, '_')) ||
				(value['>'] !== undefined && hasOwn.call(value, '>'))
			) {
				return false;
			}
			// Object.plain() is slow, so only ask it about unusual objects.
			const prototype = Object.getPrototypeOf(value);
			const isUnusual =
				(prototype !== objectPrototype && prototype !== null) || (toStringTag && value[toStringTag]);
			if (isUnusual && !Object.plain(value)) {
				return false;
			}
			for (const key in value) {
				if (key !== '#' && hasOwn.call(value, key)) {
					return false;
				}
			}
			return soul;
		}
		module.exports = function (value) {
			// null means "deleted"
			return (
				value === null ||
				typeof value === 'string' ||
				typeof value === 'boolean' ||
				// Infinity would be nice to have, but JSON does not support it.
				(typeof value === 'number' && isFinite(value)) ||
				(!!value && typeof value === 'object' && link(value))
			);
		};
	})(USE, './valid');

	// ============================================================
	// SECTION: state — logical clock used for CRDT state stamps on every field
	// ============================================================
	USE((module) => {
		let STATES_PER_MS;
		let last; // without the drift
		USE('./shim');
		// State() returns a rising state number: the current ms time (+ State.drift), plus a small
		// fractional counter (N/999) when called repeatedly within the same ms, so it does not repeat
		// Clocks are corrected all the time, also backwards. The state goes on rising then, or the next write would
		// look older than the one before and be lost. Only when the clock is set back far does the state follow it,
		// because other peers put off writes from the future.
		const STEP_BACK_MAX = 5000;
		// State.is(node, key) reads a field's state from node._['>'] (-Infinity if missing).
		// State.ify(node, key, state, val, soul) writes the value and its state (and soul) onto a node.
		function State() {
			const now = Date.now();
			if (last < now || last - now > STEP_BACK_MAX) {
				last = now;
			} else {
				last += 1 / STATES_PER_MS;
			}
			return last + State.drift;
		}
		State.drift = 0;
		// WARNING! On machines much faster than those of 2016, raise STATES_PER_MS by orders of magnitude so
		// that processing never outpaces the decimal resolution. (Larger numbers reduce state accuracy.)
		const NEVER = -Infinity;
		STATES_PER_MS = 999;
		last = NEVER;
		const hasOwn = Object.prototype.hasOwnProperty;
		const PROTO_KEY = '__proto__';
		// Plain assignment, except that '__proto__' becomes an ordinary own property instead of changing the prototype.
		function setSafely(object, key, value) {
			if (PROTO_KEY === key) {
				Object.defineProperty(object, key, {
					value: value,
					writable: true,
					enumerable: true,
					configurable: true
				});
			} else {
				object[key] = value;
			}
		}
		State.is = function (node, key, fallbackStates) {
			const states = (key && node && node._ && node._['>']) || fallbackStates;
			if (!states) {
				return;
			}
			const state = states[key];
			return isFiniteNumber(state) && hasOwn.call(states, key) ? state : NEVER;
		};
		State.ify = function (node, key, state, value, soul) {
			node = node || {};
			const meta = node._ && hasOwn.call(node, '_') ? node._ : (node._ = {});
			if (soul) {
				meta['#'] = soul;
			}
			const states = meta['>'] && hasOwn.call(meta, '>') ? meta['>'] : (meta['>'] = {});
			if (key !== undefined && key !== '_') {
				if (PROTO_KEY === key) {
					if (isFiniteNumber(state)) {
						setSafely(states, key, state);
					}
					if (value !== undefined) {
						setSafely(node, key, value);
					}
				} else {
					if (isFiniteNumber(state)) {
						states[key] = state;
					}
					if (value !== undefined) {
						node[key] = value;
					}
				}
			}
			return node;
		};
		function isFiniteNumber(value) {
			return typeof value === 'number' && value - value === 0;
		}
		module.exports = State;
	})(USE, './state');

	// ============================================================
	// SECTION: dup — message-id deduplication with time-based expiry
	// ============================================================
	USE((module) => {
		const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
		USE('./shim');
		// check(id) returns the tracked entry (and refreshes it) if seen; track(id) records it.
		// Entries older than opt.age (9s default) are swept by drop() on a timer.
		// The mesh also stores routing hints on entries (e.g. .via = peer the message came from).
		function Dup(opt) {
			let track;
			const dup = { s: Object.create(null) };
			const seen = dup.s;
			opt = opt || { max: 999, age: 1000 * 9 };
			dup.check = function (id) {
				if (!seen[id]) {
					return false;
				}
				return track(id);
			};
			track = dup.track = function (id) {
				const entry = seen[id] || (seen[id] = {});
				entry.was = dup.now = Date.now();
				if (!dup.to) {
					dup.to = setTimeout(dup.drop, opt.age + 9);
				}
				if (track.ed) {
					track.ed(id);
				}
				return entry;
			};
			dup.drop = function (age) {
				dup.to = null;
				dup.now = Date.now();
				const ids = Object.keys(seen);
				if (console.STAT) {
					console.STAT(dup.now, Date.now() - dup.now, 'dup drop keys');
				}
				scheduler.each(
					ids,
					(id) => {
						const entry = seen[id];
						if (entry && (age || opt.age) > dup.now - entry.was) {
							return;
						}
						delete seen[id];
					},
					0,
					99
				);
			};
			return dup;
		}
		module.exports = Dup;
	})(USE, './dup');

	// ============================================================
	// SECTION: ask — request/response correlation for acks
	// ============================================================
	USE((module) => {
		let random;
		let hasOwn;
		const onto = USE('./onto');
		// ask(callback, options): register callback under a message id (options["#"] or random); returns the id.
		// If no reply arrives within opt.lack (9s) it is called with {err: "Error: No ACK yet.", lack: true}.
		// ask(id, reply): dispatch a reply to the waiting cb; returns true if someone was waiting.
		module.exports = function Ask() {
			const pending = { on: onto, tag: Object.create(null) };
			return function ask(callbackOrId, contextOrReply) {
				let listener;
				let id;
				if (!(typeof callbackOrId === 'function')) {
					if (!callbackOrId) {
						return;
					}
					if (typeof callbackOrId === 'string') {
						id = callbackOrId;
					} else if (typeof callbackOrId === 'object' && hasOwn.call(callbackOrId, '#')) {
						id = callbackOrId['#'];
					}
					if (!id || typeof id !== 'string') {
						return;
					}
					listener = pending.tag[id];
					if (!listener) {
						return;
					}
					if (contextOrReply) {
						listener = pending.on(id, contextOrReply);
						clearTimeout(listener.err);
						if (pending.tag[id]) {
							listener.err = setTimeout(
								() => {
									listener.off();
								},
								(this && this.opt && this.opt.lack) || 9000
							);
						}
					}
					return true;
				}
				id =
					(contextOrReply &&
						typeof contextOrReply['#'] === 'string' &&
						contextOrReply['#'] &&
						hasOwn.call(contextOrReply, '#') &&
						contextOrReply['#']) ||
					random(9);
				const waiting = pending.on(id, callbackOrId, contextOrReply);
				waiting.err =
					waiting.err ||
					setTimeout(
						() => {
							const callback = waiting.next;
							if (waiting.off()) {
								return;
							}
							callback.call(waiting, { err: 'Error: No ACK yet.', lack: true });
						},
						(this && this.opt && this.opt.lack) || 9000
					);
				return id;
			};
		};
		hasOwn = Object.prototype.hasOwnProperty;
		random =
			String.random ||
			function () {
				return Math.random().toString(36).slice(2);
			};
	})(USE, './ask');

	// ============================================================
	// SECTION: root — Gun constructor, root message pipeline, HAM/CRDT merge, GET handling, opt()
	// ============================================================
	USE((module) => {
		const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
		let logger;
		let setState;
		let getState;
		let EMPTY;
		let runInTurn;
		let isValid;
		let hasOwn;
		let randomText;
		let objectHas;

		// new Gun(options), Gun(options), or Gun(gunInstance) for an empty chain object.
		function Gun(options) {
			if (options instanceof Gun) {
				return (this._ = { $: this }).$;
			}
			if (!(this instanceof Gun)) {
				return new Gun(options);
			}
			return Gun.create((this._ = { $: this, opt: options }));
		}

		// Is this a gun chain?
		Gun.is = function (candidate) {
			return candidate instanceof Gun || (candidate && candidate._ && candidate === candidate._.$) || false;
		};

		Gun.version = 0.202;

		// Methods added to Gun.chain are available on every chain; this is the plugin API.
		Gun.chain = Gun.prototype;
		// Chains are circular, so JSON.stringify must skip them.
		Gun.chain.toJSON = function () {};

		USE('./shim');
		Gun.valid = USE('./valid');
		Gun.state = USE('./state');
		Gun.on = USE('./onto');
		Gun.dup = USE('./dup');
		Gun.ask = USE('./ask');

		(function () {
			let warnIfFlooded;
			let stringify;
			let MAX_TIMEOUT;
			let State;
			let recordsMerged;
			let excerpt;
			let INVALID_GRAPH;
			let countStartedAt;
			// Initialize a root context: graph (in-memory nodes by soul), next (child soul chains),
			// event emitter, ask and dup. Applies options via .opt(), then wires the root 'in'/'out'
			// events to universe() and 'put' to map(), and fires the global and local 'create' hooks.
			Gun.create = function (rootContext) {
				rootContext.root = rootContext.root || rootContext;
				rootContext.graph = rootContext.graph || Object.create(null);
				rootContext.next = rootContext.next || Object.create(null);
				rootContext.on = rootContext.on || Gun.on;
				rootContext.ask = rootContext.ask || Gun.ask();
				rootContext.dup = rootContext.dup || Gun.dup();
				const gun = rootContext.$.opt(rootContext.opt);
				if (!rootContext.once) {
					rootContext.on('in', universe, rootContext);
					rootContext.on('out', universe, rootContext);
					rootContext.on('put', map, rootContext);
					Gun.on('create', rootContext);
					rootContext.on('create', rootContext);
				}
				rootContext.once = 1;
				return gun;
			};
			// Root handler for every 'in' and 'out' message. Gives the message an id and drops
			// duplicates (dup). Acks ('@') go to the waiting ask() callback. Puts go to put() (HAM
			// merge, which relays when done); gets go to Gun.on.get. Other messages pass to the next
			// listener and are then relayed on 'out' (to the mesh), tagged msg.out = universe so
			// the root does not process them twice.
			function universe(msg) {
				if (!msg) {
					return;
				}
				if (msg.out === universe) {
					this.to.next(msg);
					return;
				}
				const listener = this;
				const listenerContext = listener.as;
				const rootContext = listenerContext.at || listenerContext;
				const gun = rootContext.$;
				const dup = rootContext.dup;
				let field;
				const debug = msg.DBG;
				field = msg['#'];
				if (typeof field !== 'string' || !field || !objectHas(msg, '#')) {
					field = msg['#'] = randomText(9);
				}
				if (dup.check(field)) {
					return;
				}
				dup.track(field);
				field = msg._;
				msg._ = typeof field === 'function' ? field : function () {};
				if (!(msg.$ && msg.$ === (msg.$._ || '').$)) {
					msg.$ = gun;
				}
				field = msg.put;
				const incomingGraph = field && hasOwn.call(msg, 'put') && field;
				if (!incomingGraph && msg['@'] && hasOwn.call(msg, '@')) {
					ack(msg);
				}
				field = msg['@'];
				if (!(field && hasOwn.call(msg, '@') && rootContext.ask(field, msg))) {
					// Not a reply that this machine was waiting for.
					if (debug) {
						debug.u = Date.now();
					}
					if (incomingGraph) {
						put(msg);
						return;
					} else if (msg.get && hasOwn.call(msg, 'get')) {
						Gun.on.get(msg, gun);
					}
				}
				if (debug) {
					debug.uc = Date.now();
				}
				listener.to.next(msg);
				if (debug) {
					debug.ua = Date.now();
				}
				// Old versions still send time sync messages. Do not spread them.
				if (msg.nts || msg.NTS) {
					return;
				}
				msg.out = universe;
				rootContext.on('out', msg);
				if (debug) {
					debug.ue = Date.now();
				}
			}
			// Why a node of an incoming graph is refused, or undefined when it has the right form.
			function invalidNode(soul, node) {
				if (!soul) {
					return INVALID_GRAPH + ' 0 length soul.';
				}
				if (!node || !Object.plain(node)) {
					return INVALID_GRAPH + excerpt(soul) + 'no node.';
				}
				const meta = node._;
				if (!meta || !objectHas(node, '_') || !Object.plain(meta)) {
					return INVALID_GRAPH + excerpt(soul) + 'no meta.';
				}
				if (soul !== meta['#'] || !objectHas(meta, '#')) {
					return INVALID_GRAPH + excerpt(soul) + 'soul not same.';
				}
				if (!meta['>'] || !objectHas(meta, '>') || !Object.plain(meta['>'])) {
					return INVALID_GRAPH + excerpt(soul) + 'no state.';
				}
			}
			// Incoming graph write. Validates each node (meta, soul, state map) and each field
			// (numeric state, valid value), dropping bad parts and reporting an error ack. Valid fields
			// go to ham() one at a time, 9 per turn. ctx.stun counts outstanding work; fire(ctx)
			// completes the batch once it reaches 0. Large graphs continue in later turns.
			function put(msg) {
				let firstError;
				let invalidCount = 0;
				let states;
				let node;
				let soul;
				let keys;
				let startedIndex;
				if (!msg) {
					return;
				}
				const ctx = msg._ || '';
				ctx.$ = msg.$ || '';
				const root = (ctx.root = (ctx.$._ || '').root);
				if (
					msg['@'] &&
					ctx.faith &&
					!ctx.via &&
					!ctx.miss &&
					objectHas(msg, '@') &&
					objectHas(ctx, 'faith')
				) {
					// A trusted local reply was already validated: only relay it.
					msg.out = universe;
					root.on('out', msg);
					return;
				}
				const graphUpdate = msg.put;
				if (!Object.plain(graphUpdate)) {
					return;
				}
				// Peers send graphs. An update of a single field is only used inside, between ham() and storage.
				// Return before the batch below begins.
				if (graphUpdate['#'] && graphUpdate['.']) {
					return;
				}
				ctx.latch = root.hatch;
				ctx.match = root.hatch = [];
				const debug = (ctx.DBG = msg.DBG);
				const startedAt = Date.now();
				countStartedAt = countStartedAt || startedAt;
				if (debug) {
					debug.p = startedAt;
				}
				ctx['#'] = msg['#'];
				ctx.msg = msg;
				ctx.all = 0;
				ctx.lag = 0;
				ctx.stun = 1;
				// PERF: Object.keys is unbounded work for very large graphs.
				const souls = Object.keys(graphUpdate);
				if (console.STAT) {
					console.STAT(startedAt, ((debug || ctx).pk = Date.now()) - startedAt, 'put sort');
				}
				let soulIndex = 0;
				(function processNext(fieldsThisTurn) {
					if (startedIndex != soulIndex) {
						startedIndex = soulIndex;
						if (soulIndex >= souls.length) {
							if (console.STAT) {
								console.STAT(startedAt, ((debug || ctx).pd = Date.now()) - startedAt, 'put');
							}
							if (firstError) {
								delete msg['##'];
								if (!ctx.all) {
									msg.err = firstError;
								}
								root.on('in', { '@': ctx['#'], err: firstError });
							}
							fire(ctx);
							return;
						}
						soul = souls[soulIndex];
						node = graphUpdate[soul];
						const error = invalidNode(soul, node);
						if (error) {
							firstError = firstError || error;
							ctx.cut = 1;
							delete graphUpdate[soul];
							++soulIndex;
							// Take turns when there are many of them.
							if (++invalidCount % 99) {
								processNext(fieldsThisTurn);
							} else {
								runInTurn(processNext);
							}
							return;
						}
						states = node._['>'];
						keys = Object.keys(node); // PERF: slow for a very large node
					}
					let keyIndex = 0;
					fieldsThisTurn = fieldsThisTurn || 0;
					while (fieldsThisTurn++ < 9 && keyIndex < keys.length) {
						const key = keys[keyIndex++];
						if (key === '_') {
							continue;
						}
						if (!key) {
							firstError = firstError || INVALID_GRAPH + ' 0 length key on' + excerpt(soul) + '.';
							delete node[key];
							delete states[key];
							continue;
						}
						const value = node[key];
						const state = states[key];
						if (typeof state !== 'number' || state - state !== 0 || !hasOwn.call(states, key)) {
							firstError = firstError || INVALID_GRAPH + excerpt(key) + 'on' + excerpt(soul) + 'no state.';
							delete node[key];
							delete states[key];
							continue;
						}
						if (!isValid(value)) {
							// The value is not quoted: turning one that is not valid into text can throw.
							firstError =
								firstError || INVALID_GRAPH + excerpt(key) + 'on' + excerpt(soul) + 'bad ' + typeof value;
							delete node[key];
							delete states[key];
							continue;
						}
						ham(value, key, soul, state, msg);
						++recordsMerged; // only used for the "syncing 1K+ records a second" warning
					}
					if (keyIndex < keys.length) {
						keys = keys.slice(keyIndex);
						runInTurn(processNext);
						return;
					}
					++soulIndex;
					keys = null;
					processNext(fieldsThisTurn);
				})();
			}
			Gun.on.put = put;
			// These listen for writes, but neither save them nor acknowledge them. See isAlone() in put.
			universe.savesNothing = map.savesNothing = true;
			// Counts graph changes, so that map() can tell whether anything changed since ham() checked.
			let graphGeneration = 0;
			// HAM conflict resolution for one field (the CRDT core):
			//  - state in the future: defer and retry when the clock reaches it (max ~24.8 days).
			//  - state older than ours: ignore it (and let mesh.fix push our newer value back to that peer).
			//  - same state: ignore unless the value wins the tie-break (larger JSON.stringify string).
			// Otherwise emit root 'put' with a single-field update {'#', '.', ':', '>'} for map() and storage.
			function ham(value, key, soul, state, msg) {
				const ctx = msg._ || '';
				const root = ctx.root;
				const graph = root.graph;
				const currentNode = graph[soul] || EMPTY;
				const currentState = getState(currentNode, key, 1);
				let scratch = currentNode[key];
				const currentValue = scratch !== undefined && hasOwn.call(currentNode, key) ? scratch : undefined;

				const debug = ctx.DBG;
				scratch = console.STAT;
				if (scratch) {
					if (!graph[soul] || !currentValue) {
						scratch.has = (scratch.has || 0) + 1;
					}
				}

				const now = State();
				if (state > now) {
					// SEA has not checked this write yet: it does so on 'put', after the delay. Until then the message
					// is passed on as it is, and the peers that get it do their own checks.
					ctx.lag++;
					ctx.waiting = (ctx.waiting || 0) + 1;
					const delay = state - now;
					setTimeout(
						() => {
							ctx.waiting--;
							ham(value, key, soul, state, msg);
							ackSuperseded(ctx); // a newer write can have arrived meanwhile
						},
						Math.min(delay, MAX_TIMEOUT)
					);
					if (console.STAT) {
						console.STAT(((debug || ctx).Hf = Date.now()), delay, 'future');
					}
					return;
				}
				if (state < currentState) {
					if (ctx.via && msg['@'] && ctx.via.url && root.opt.mesh && root.opt.mesh.fix) {
						root.opt.mesh.fix(soul, key, currentState, currentValue, ctx.via, msg['@']);
					}
					if (!ctx.via && !msg['@']) {
						removeField(ctx, soul, key); // SEA never signs a skipped field, so it must not be sent
					}
					ctx.superseded = 1;
					return;
				}
				let unwritten = false;
				if (state === currentState && !(ctx.faith && objectHas(ctx, 'faith'))) {
					// Same state: only a larger value wins, except for cache misses, which must still be delivered.
					if (value === currentValue || stringify(value) <= stringify(currentValue)) {
						if (!(ctx.miss && objectHas(ctx, 'miss'))) {
							unwritten = isUnwritten(value, currentValue, key, soul, state, msg);
							if (!unwritten) {
								return;
							}
						}
					}
				}
				// SEA's 'forget' feature depends on this counter. Change both together.
				ctx.stun++;
				// An id object that turns into a string when sent, but still leads back to ctx for local acks.
				const ackId = msg['#'] + ctx.all++;
				const id = {
					toString: function () {
						return ackId;
					},
					_: ctx
				};
				id.toJSON = id.toString;
				root.dup.track(id)['#'] = msg['#']; // so that acks for RPC-style messages (such as WebRTC) find the original message
				if (debug) {
					debug.ph = debug.ph || Date.now();
				}
				root.on('put', {
					'#': id,
					'@': msg['@'],
					put: { '#': soul, '.': key, ':': value, '>': state },
					unwritten, // see isUnwritten()
					raw: value, // `put` can be changed on the way, by SEA for example
					ok: msg.ok,
					_: ctx,
					g: state === currentState ? -1 : graphGeneration
				});
			}
			// The answer to a read, or a repair (mesh.fix), can overtake the write that it comes from. The write then
			// has nothing new, but it still has to be saved, passed on and acknowledged, or the writer never hears
			// of it. So remember for a while which fields came without a request for an acknowledgement. Only the
			// first write of such a field counts: more of them would travel around between relays for ever.
			// `unacked` holds the newest ones and `unackedOld` those before. Deleting single old ones would be slow.
			const UNACKED_MAX = 9999;
			function rememberUnacked(root, soul, key, state, value, raw) {
				const now = Date.now();
				if (
					!root.unacked ||
					root.unacked.size >= UNACKED_MAX ||
					now - root.unackedSince > (root.opt.lack || 9000)
				) {
					root.unackedOld = root.unacked;
					root.unacked = new Map();
					root.unackedSince = now;
				}
				root.unacked.set(JSON.stringify([soul, key]), { state, value, raw });
			}
			function isUnwritten(value, currentValue, key, soul, state, msg) {
				const root = msg._.root;
				if (!root.unacked || msg['@'] || !msg.ok || !msg._.via) {
					return false;
				}
				const id = JSON.stringify([soul, key]);
				const from = root.unacked.has(id) ? root.unacked : root.unackedOld;
				const answer = from && from.get(id);
				if (!answer || answer.state !== state || stringify(answer.value) !== stringify(currentValue)) {
					return false;
				}
				if (stringify(value) !== stringify(answer.raw) && stringify(value) !== stringify(currentValue)) {
					return false;
				}
				return from.delete(id);
			}
			// Root 'put' listener: applies an accepted field to root.graph. If the graph changed since
			// ham() checked it (gen counter), re-checks staleness first. Also updates the outgoing message
			// copy, notifies the soul's chain (root.next[soul]) with 'in', then passes on to storage adapters.
			function map(msg) {
				const debug = (msg._ || '').DBG;
				if (debug) {
					debug.pa = Date.now();
					debug.pm = debug.pm || Date.now();
				}
				const listener = this;
				const root = listener.as;
				const graph = root.graph;
				const ctx = msg._;
				const put = msg.put;
				const soul = put['#'];
				const key = put['.'];
				const value = put[':'];
				const state = put['>'];
				const isOurs =
					msg.unwritten &&
					state === getState(graph[soul], key) &&
					stringify(value) === stringify(graph[soul][key]);
				if (msg.g !== graphGeneration && !isOurs && dropIfStale(ctx, graph, soul, key, value, state)) {
					return fire(ctx);
				}
				// Needed so that outgoing messages contain SEA's transformed values.
				let target = nodeInMessage(ctx, soul);
				if (
					target &&
					(target[key] !== value ||
						!target._ ||
						!target._['>'] ||
						target._['>'][key] !== state ||
						!hasOwn.call(target, key))
				) {
					setState(target, key, state, value, soul);
				}
				const previous = objectHas(graph[soul], key) ? graph[soul][key] : undefined;
				const previousState = getState(graph[soul], key);
				const link = isValid(value);
				const sameValue = previous === value || (typeof link === 'string' && link === isValid(previous));
				graph[soul] = setState(graph[soul], key, state, value, soul);
				++graphGeneration;
				if (ctx.via && (msg['@'] || !msg.ok) && previousState !== state) {
					rememberUnacked(root, soul, key, state, value, msg.raw);
				}
				target = (root.next || EMPTY)[soul];
				if (target) {
					// `tick` tells the on() listeners whether the node changed since they were called (see get).
					// Data that we have already, such as the answer to a read, does not count, and neither does a link
					// that is written again: an answer that comes after it would call them for nothing.
					const sameLink = typeof link === 'string' && sameValue;
					if (!sameLink && (!sameValue || previousState !== state)) {
						target.tick = graphGeneration;
					}
					// A put below a node writes the link to that node again, with a new state. It leads to the same
					// node as before, so the listeners of this node have nothing new to see: they would be called
					// once for every such put. (An answer to a read, `miss`, is always passed on.)
					if (sameLink && !(ctx.miss && objectHas(ctx, 'miss'))) {
						if (target.put) {
							setState(target.put, key, state, value, soul);
						}
					} else {
						target.on('in', msg);
					}
				}
				fire(ctx);
				listener.to.next(msg);
			}
			// Replace the fields of a message by what we have. ham() skipped them, so ours are the same or newer,
			// and unlike those in the message they have been checked (by SEA, for example).
			function useOwnData(msg, graph) {
				Object.keys(msg.put).forEach((soul) => {
					const theirs = msg.put[soul];
					const node = graph[soul];
					let ours;
					Object.keys(theirs).forEach((key) => {
						if (key === '_' || !node || !objectHas(node, key)) {
							return;
						}
						if (node[key] !== theirs[key] || getState(node, key) !== getState(theirs, key)) {
							delete msg['##']; // the hash of their data
						}
						ours = setState(ours, key, getState(node, key), node[key], soul);
					});
					if (ours) {
						msg.put[soul] = ours;
					} else {
						delete msg.put[soul];
					}
				});
			}
			// Called as each unit of put work finishes; acts only when ctx.stun reaches 0 (or on error).
			// Then runs the batch-end "hatch" callbacks queued by readers and relays the
			// original put on 'out' to peers, unless it errored or nothing new was accepted.
			function fire(ctx, msg) {
				if (ctx.stop) {
					// A field that ham() had postponed is done. Without this, its write is never acknowledged.
					if (!ctx.err && ctx.stun > 0) {
						ctx.stun--;
					}
					ackSuperseded(ctx);
					return;
				}
				// SEA's 'forget' feature depends on this counter. Change both together.
				if (!ctx.err && --ctx.stun > 0) {
					return;
				}
				ctx.stop = 1;
				const root = ctx.root;
				if (!root) {
					return;
				}
				const batch = ctx.match;
				batch.end = 1;
				if (batch === root.hatch) {
					const previousBatch = ctx.latch;
					if (!previousBatch || previousBatch.end) {
						delete root.hatch;
					} else {
						root.hatch = previousBatch;
					}
				}
				if (ctx.hatch) {
					ctx.hatch();
				} // set by put(), see ran()
				scheduler.each(ctx.match, (callback) => {
					if (callback) {
						callback();
					}
				});
				msg = ctx.msg;
				if (!msg || ctx.err || msg.err) {
					return;
				}
				ackSuperseded(ctx);
				if (ctx.cut && msg.put && Object.empty(msg.put)) {
					return;
				}
				if (!ctx.all && !ctx.lag) {
					// Nothing new, so do not pass it on. But an answer has to reach the peer that asked: two peers
					// can ask for the same data, and then the second answer is not new here.
					if (!msg['@']) {
						return;
					}
					useOwnData(msg, root.graph);
					if (Object.empty(msg.put)) {
						return;
					}
				}
				msg.out = universe;
				ctx.root.on('out', msg);

				warnIfFlooded();
			}
			// Collects acks for the per-field ids that ham() created. sendCombinedAck(ctx) sends one
			// ack ('@' = original put id) once all fields are acked and no work is pending.
			function ack(msg) {
				const ackedId = msg['@'];
				const id = (ackedId && hasOwn.call(msg, '@') && ackedId) || '';
				const ctx = id._;
				if (!ctx) {
					if (typeof id !== 'string') {
						return;
					}
					const tracked = msg.$._.root.dup.check(id);
					if (!tracked) {
						return;
					}
					// The id of one field as text (see ham()): answer the write that it belongs to.
					msg['@'] = tracked['#'] || msg['@'];
					return;
				}
				ctx.acks = (ctx.acks || 0) + 1;
				ctx.err = msg.err;
				if (ctx.err) {
					msg['@'] = ctx['#'];
					// One refused field ends the whole batch, as if all of it was malicious: when it is still
					// being checked, it is not passed on. Fields that were accepted before stay in the graph.
					fire(ctx);
				}
				ctx.ok = msg.ok || ctx.ok;
				// Storage may ack synchronously, before the put loop has counted its fields. In that case
				// check again once, at the end of the loop.
				if (!ctx.stop && !ctx.crack) {
					ctx.crack =
						ctx.match &&
						ctx.match.push(() => {
							sendCombinedAck(ctx);
						});
				}
				sendCombinedAck(ctx);
			}
			// A write that arrives after a newer one of the same fields has nothing to save, so no storage answers it.
			// Tell the writer that it is dealt with, or it gets "No ACK yet". Only a peer with a disk does so.
			function ackSuperseded(ctx) {
				const msg = ctx.msg;
				const store = ctx.root && ctx.root.opt.store;
				if (!ctx.stop || ctx.waiting || !ctx.superseded || !ctx.via || !store || !store.stats) {
					return; // fire(), or the timer of ham(), calls this again
				}
				if (!msg || !msg.ok || msg['@'] || ctx.err) {
					return;
				}
				if (ctx.all > (ctx.dropped || 0)) {
					sendCombinedAck(ctx); // storage answers for the other fields, if it has not yet
					return;
				}
				ctx.superseded = 0;
				ctx.root.on('in', { '@': ctx['#'], ok: msg.ok });
			}
			function sendCombinedAck(ctx) {
				if (!ctx || !ctx.root) {
					return;
				}
				if (ctx.stun || ctx.acks !== ctx.all) {
					return;
				}
				ctx.root.on('in', { '@': ctx['#'], err: ctx.err, ok: ctx.err ? undefined : ctx.ok || { '': 1 } });
			}

			// The node with this soul in the message being processed, if any.
			function nodeInMessage(ctx, soul) {
				const graph = ctx.msg && hasOwn.call(ctx, 'msg') && ctx.msg.put;
				return graph && hasOwn.call(graph, soul) && graph[soul];
			}
			// Drop a rejected field from the message, so that it is not relayed.
			function removeField(ctx, soul, key) {
				const node = nodeInMessage(ctx, soul);
				if (!node) {
					return;
				}
				delete node[key];
				if (node._ && node._['>']) {
					delete node._['>'][key];
				}
				if (Object.keys(node).length <= 1) {
					ctx.cut = 1;
					delete ctx.msg.put[soul];
				}
			}
			// Same rules as ham(). Removes the field from the message and returns true if it lost.
			function dropIfStale(ctx, graph, soul, key, value, state) {
				const currentNode = graph[soul] || EMPTY;
				const currentState = getState(currentNode, key, 1);
				const storedValue = currentNode[key];
				const currentValue =
					storedValue !== undefined && hasOwn.call(currentNode, key) ? storedValue : undefined;
				if (
					state < currentState ||
					(state === currentState &&
						!(ctx.faith && objectHas(ctx, 'faith')) &&
						(value === currentValue || stringify(value) <= stringify(currentValue)) &&
						!(ctx.miss && objectHas(ctx, 'miss')))
				) {
					removeField(ctx, soul, key);
					ctx.dropped = (ctx.dropped || 0) + 1;
					ctx.acks = (ctx.acks || 0) + 1; // storage will not answer for this field
					if (state < currentState) {
						ctx.superseded = 1;
					}
					return true;
				}
			}

			INVALID_GRAPH = 'Error: Invalid graph!';
			excerpt = function (value) {
				return " '" + ('' + value).slice(0, 9) + "...' ";
			};
			stringify = JSON.stringify;
			MAX_TIMEOUT = 2147483647; // setTimeout only supports 32-bit delays
			State = Gun.state;
			recordsMerged = 0;
			// Warn once when records come in faster than 1000 a second in a browser.
			warnIfFlooded = function () {
				if (recordsMerged <= 999) {
					return;
				}
				const now = Date.now();
				const perMillisecond = recordsMerged / (now - countStartedAt);
				countStartedAt = now;
				recordsMerged = 0;
				if (perMillisecond <= 1) {
					return;
				}
				if (Gun.window) {
					console.log(
						"Warning: You're syncing 1K+ records a second, faster than DOM can update - consider limiting query."
					);
				}
				warnIfFlooded = function () {
					recordsMerged = 0;
				};
			};
		})();

		(function () {
			// Answer a GET from the in-memory graph. If the node (or requested field) is in memory,
			// reply via ack(). In every case also emit root 'get' so storage adapters and peers can
			// respond, because what is in memory may only be a local, unmerged copy.
			Gun.on.get = function (msg, gun) {
				const root = gun._;
				const query = msg.get;
				if (!Object.plain(query)) {
					return;
				}
				const soul = query['#'];
				const key = query['.'];
				if (typeof soul !== 'string') {
					return root.on('get', msg);
				}
				let node = root.graph[soul];
				const next = root.next || (root.next = Object.create(null));
				const soulContext = next[soul];

				// The graph and the caches of the chains (root.next) are separate, and can disagree.

				// Concurrent GETs for the same data are not combined. One peer has been seen asking 12 times for
				// the same soul and getting 12 replies with the same hash, not deduplicated because each GET had
				// its own id. AXE works around some of this.
				const ctx = msg._ || {};
				const debug = (ctx.DBG = msg.DBG);
				if (debug) {
					debug.g = Date.now();
				}
				if (!node) {
					return root.on('get', msg);
				}
				let hasField;
				if (key) {
					hasField = typeof key === 'string' && node[key] !== undefined && objectHas(node, key);
					if (!hasField) {
						if (typeof key !== 'string' || !((soulContext || EMPTY).next || EMPTY)[key]) {
							root.on('get', msg);
							return;
						}
					}
					node = setState(
						{},
						key,
						hasField ? getState(node, key) : undefined,
						hasField ? node[key] : undefined,
						soul
					);
					// Even with the field in memory a request must go out, because the local copy may be a
					// local write that still has to be merged with the peers' data.
				}
				if (node) {
					ack(msg, node, !key || hasField);
				}
				root.on('get', msg);
			};
			// Stream a node back as 'in' replies to a GET, 9 fields per turn. '%' marks that more
			// chunks follow. Replies from RAM carry a `faith` flag so they can skip re-validation.
			// Gun.on.get.ack is the public form used by storage adapters (e.g. localStorage below).
			function ack(msg, node, fromMemory) {
				let startedAt = Date.now();
				const ctx = msg._ || {};
				const debug = (ctx.DBG = msg.DBG);
				const requestId = msg['#'];
				let replyId = randomText(9);
				let keys = Object.keys(node || '').sort();
				if (String.match.reversed(msg.get)) {
					keys.reverse();
				}
				const soul = ((node || '')._ || '')['#'];
				const root = msg.$._.root;
				const isTrusted = fromMemory || node === root.graph[soul];
				if (console.STAT) {
					console.STAT(startedAt, ((debug || ctx).gk = Date.now()) - startedAt, 'got keys');
				}
				if (node) {
					(function sendChunk() {
						startedAt = Date.now();
						let chunk = 0;
						let key;
						let fields = {};
						while (chunk < 9 && (key = keys[chunk++])) {
							setState(fields, key, getState(node, key), node[key], soul);
						}
						keys = keys.slice(chunk);
						const keysLeft = keys.length;
						chunk = Object.create(null);
						chunk[soul] = fields;
						fields = chunk;
						// PERF: data from RAM skips the security checks. This should be audited.
						let faith;
						if (isTrusted) {
							faith = function () {};
							faith.ram = faith.faith = true;
						}
						if (console.STAT) {
							const copiedAt = Date.now();
							console.STAT(startedAt, copiedAt - startedAt, 'got copied some');
							startedAt = copiedAt;
						}
						if (debug) {
							debug.ga = Date.now();
						}
						root.on('in', {
							'@': requestId,
							'#': replyId,
							put: fields,
							'%': keysLeft ? (replyId = randomText(9)) : undefined,
							$: root.$,
							_: faith,
							DBG: debug
						});
						if (console.STAT) {
							console.STAT(startedAt, Date.now() - startedAt, 'got in');
						}
						if (!keysLeft) {
							return;
						}
						scheduler.turn(sendChunk);
					})();
				}
				// "Not found". An adapter must only say so when it is sure, not after a read error.
				if (!node) {
					root.on('in', { '@': msg['#'] });
				}
			}
			Gun.on.get.ack = function (msg, node) {
				return ack(msg, node);
			};
		})();

		(function () {
			// Merge options into root.opt: new values replace old ones. Peers are added to the ones that are
			// there, as a url, an array of urls, or a map of urls, {url: {}}. They end up in opt.peers, a map
			// by url. Fires the global Gun.on('opt') hook, where plugins (websocket, server, ...) attach
			// themselves, and sets a default opt.uuid soul generator.
			Gun.chain.opt = function (opt) {
				opt = opt || {};
				const gun = this;
				const context = gun._;
				let peers = opt.peers || opt;
				if (!Object.plain(opt)) {
					opt = {};
				}
				if (!Object.plain(context.opt)) {
					context.opt = opt;
				}
				if (typeof peers === 'string') {
					peers = [peers];
				}
				if (!Object.plain(context.opt.peers)) {
					context.opt.peers = Object.create(null);
				}
				if (peers instanceof Array) {
					opt.peers = Object.create(null);
					peers.forEach((url) => {
						if (!url) {
							return;
						}
						opt.peers[url] = addPeer(context.opt, url, {});
					});
				} else if (Object.plain(opt.peers)) {
					Object.keys(opt.peers).forEach((url) => {
						if (opt.peers[url] && typeof opt.peers[url] === 'object') {
							addPeer(context.opt, url, opt.peers[url]);
						}
					});
				}
				if (context.opt !== opt) {
					Object.keys(opt).forEach((key) => {
						if (key !== 'peers') {
							context.opt[key] = opt[key];
						}
					});
				}
				context.opt.from = opt;
				Gun.on('opt', context);
				context.opt.uuid =
					context.opt.uuid ||
					function uuid(length) {
						return Gun.state().toString(36).replace('.', '') + '-' + String.random(length || 12);
					};
				return gun;
			};
			// Add a peer, unless there is one with this url. Returns the one that is in use.
			function addPeer(opt, url, peer) {
				peer = opt.peers[url] = opt.peers[url] || peer;
				if (!peer.id && !peer.url && !peer.wire) {
					peer.id = peer.url = url;
				}
				if (opt.mesh && opt.mesh.fix && opt.mesh.fix.up) {
					opt.mesh.fix.up();
				}
				return peer;
			}
		})();

		hasOwn = Object.prototype.hasOwnProperty;
		objectHas = Object.has;
		randomText = String.random;
		runInTurn = scheduler.turn;
		isValid = Gun.valid;
		getState = Gun.state.is;
		setState = Gun.state.ify;
		EMPTY = Object.create(null);

		// Gun.log(...): console.log unless Gun.log.off is set; returns the message text.
		// Gun.log.once(topic, message): log a message only the first time.
		Gun.log = function () {
			if (!Gun.log.off) {
				logger.log.apply(logger, arguments);
			}
			return [].slice.call(arguments).join(' ');
		};
		Gun.log.once = function (topic, message, counts) {
			counts = Gun.log.once;
			counts[topic] = counts[topic] || 0;
			return counts[topic]++ || Gun.log(message);
		};

		if (typeof window !== 'undefined') {
			(window.GUN = window.Gun = Gun).window = window;
		}
		try {
			if (typeof moduleRef !== 'undefined') {
				moduleRef.exports = Gun;
			}
		} catch (e) {}
		module.exports = Gun;

		(Gun.window || {}).console = (Gun.window || {}).console || { log: function () {} };
		logger = console;
		// Debug helper: logs only while console.only.i equals `level`, which then goes up by one.
		logger.only = function (level, result) {
			return (
				logger.only.i &&
				level === logger.only.i &&
				logger.only.i++ &&
				(logger.log.apply(logger, arguments) || result)
			);
		};

		('Please do not remove welcome log unless you are paying for a monthly sponsorship, thanks!');
		Gun.log.once(
			'welcome',
			'Hello wonderful person! :) Thanks for using GUN, please ask for help on http://chat.gun.eco if anything takes you longer than 5min to figure out!'
		);
	})(USE, './root');

	// ============================================================
	// SECTION: back — chain navigation toward the root
	// ============================================================
	USE((module) => {
		let EMPTY;
		const Gun = USE('./root');
		// back() / back(1): parent chain. back(-1), any other negative number, or back(Infinity): root. back(n): n levels up.
		// back('a.b') or back([...]): walk up and return the first context with that property path.
		// back(fn): walk up calling fn(ctx) until it returns something other than undefined.
		Gun.chain.back = function (target, option) {
			let current;
			target = target || 1;
			if (target < 0 || target === Infinity) {
				return this._.root.$;
			} else if (target === 1) {
				return (this._.back || this._).$;
			}
			const gun = this;
			const context = gun._;
			if (typeof target === 'string') {
				target = target.split('.');
			}
			if (target instanceof Array) {
				let index = 0;
				const pathLength = target.length;
				current = context;
				for (index; index < pathLength; index++) {
					current = (current || EMPTY)[target[index]];
				}
				if (current !== undefined) {
					return option ? gun : current;
				}
				return context.back ? context.back.$.back(target, option) : undefined;
			}
			if (typeof target === 'function') {
				for (current = context; current; current = current.back) {
					const result = target(current, option);
					if (result !== undefined) {
						return result;
					}
				}
				return;
			}
			if (typeof target === 'number') {
				return (context.back || context).$.back(target - 1);
			}
			return this;
		};
		EMPTY = Object.create(null);
	})(USE, './back');

	// ============================================================
	// SECTION: chain — chain contexts and their core 'in'/'out' handlers (linking, caching, unlinking)
	// ============================================================
	USE((module) => {
		const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
		let setState;
		let isValid;
		let EMPTY;
		let getState;
		let objectHas;
		let randomText;
		// WARNING: GUN is very simple, but the JavaScript chaining API around GUN
		// is complicated and was extremely hard to build. If you port GUN to another
		// language, consider implementing an easier API to build.
		const Gun = USE('./root');
		// Create a child chain context (id, root, back = parent) whose
		// 'in'/'out' events go through Gun.on.in and Gun.on.out.
		Gun.chain.chain = function (parentChain) {
			const gun = this;
			const parentContext = gun._;
			const chain = new (parentChain || gun).constructor(gun);
			const context = chain._;
			let root;
			context.root = root = parentContext.root;
			context.id = ++root.once;
			context.back = gun._;
			context.on = Gun.on;
			// 'in' listeners meant to see data first must be added before this one. To transform all
			// incoming data, listen on the root instead.
			context.on('in', Gun.on.in, context);
			// 'out' has no such global hook: add a listener on the chain before this one is called.
			context.on('out', Gun.on.out, context);
			return chain;
		};

		// Chain 'out' handler. Turns a GET at this chain's position into a soul/key lookup:
		// answer from the cache when possible, else send it up the chain (to the root, which
		// registers ack() via root.ask). Sets 'ask' flags so that link() knows what child chains
		// are waiting for once a link resolves.
		function output(msg) {
			let query;
			const context = this.as;
			const parentContext = context.back;
			const root = context.root;
			if (!msg.$) {
				msg.$ = context.$;
			}
			this.to.next(msg);
			if (context.err) {
				context.on('in', { put: (context.put = undefined), $: context.$ });
				return;
			}
			query = msg.get;
			if (query) {
				if (root.pass) {
					root.pass[context.id] = context;
				}
				if (context.lex) {
					const lexQuery = Object.assign(Object.create(null), msg.get, context.lex);
					query = msg.get = lexQuery;
				}
				if (query['#'] || context.soul) {
					query['#'] = query['#'] || context.soul;
					if (!msg['#']) {
						msg['#'] = randomText(9);
					}
					const soulContext = root.$.get(query['#'])._;
					query = query['.'];
					if (!query) {
						// the whole node
						// Was the full node already asked for? Either way, mark it as asked.
						const alreadyAsked = objectHas(soulContext.ask, '') && soulContext.ask[''];
						(soulContext.ask || (soulContext.ask = Object.create(null)))[''] = soulContext;
						if (soulContext.put !== undefined) {
							// Send cached data down the chain, and do not ask for it twice.
							const { $, put } = soulContext;
							soulContext.on('in', msg.reversed ? { $, put, reversed: true } : soulContext);
							if (alreadyAsked) {
								return;
							}
						}
						if (msg.reversed) {
							delete msg.reversed; // not for the peers
						}
						msg.$ = soulContext.$;
					} else if (objectHas(soulContext.put, query)) {
						// One field that is cached. (A LEX query is an object, and never found here.)
						const alreadyAsked = objectHas(soulContext.ask, query) && soulContext.ask[query];
						(soulContext.ask || (soulContext.ask = Object.create(null)))[query] = soulContext.$.get(query)._;
						soulContext.on('in', {
							get: query,
							put: {
								'#': soulContext.soul,
								'.': query,
								':': soulContext.put[query],
								'>': getState(root.graph[soulContext.soul], query)
							}
						});
						if (alreadyAsked) {
							return;
						}
					}
					root.ask(ack, msg);
					return root.on('in', msg);
				}
				if (query['.']) {
					if (context.get) {
						if (Object.plain(query['.'])) {
							// A LEX query: link() sends it once the soul of this node is known.
							const queries = context.lexAsk || (context.lexAsk = Object.create(null));
							queries[JSON.stringify(query)] = msg.$._;
						}
						msg = { get: { '.': context.get }, $: context.$ };
						(parentContext.ask || (parentContext.ask = Object.create(null)))[context.get] = msg.$._;
						return parentContext.on('out', msg);
					}
					msg = { get: context.lex ? msg.get : {}, $: context.$ };
					return parentContext.on('out', msg);
				}
				(context.ask || (context.ask = Object.create(null)))[''] = context;
				if (context.get) {
					query['.'] = context.get;
					(parentContext.ask || (parentContext.ask = Object.create(null)))[context.get] = msg.$._;
					return parentContext.on('out', msg);
				}
			}
			return parentContext.on('out', msg);
		}
		Gun.on.out = output;

		// Chain 'in' handler: data arriving at a chain. Converts the legacy message format, avoids loops
		// (msg.seen), switches the message to this chain when needed, handles unlinks, updates the
		// chain caches if the state is not older than the root graph, calls listeners (context.any = get/on
		// callbacks, context.echo = linked chains), passes it to the matching child chain, then calls link().
		function input(msg, context) {
			let soul;
			let update;
			let gun;
			context = context || this.as;
			const root = context.root;
			gun = msg.$ || (msg.$ = context.$);
			const dataContext = (gun || '')._ || EMPTY;
			update = msg.put || '';
			soul = update['#'];
			let key = update['.'];
			const change = update['='] !== undefined ? update['='] : update[':'];
			let state = update['>'] || -Infinity;
			let childContext;
			if (
				msg.put !== undefined &&
				(update['#'] === undefined ||
					update['.'] === undefined ||
					(update[':'] === undefined && update['='] === undefined) ||
					update['>'] === undefined)
			) {
				// Legacy format: put holds a value or a node instead of one field update. Convert and re-send.
				if (!isValid(update)) {
					soul = ((update || '')._ || '')['#'];
					if (!soul) {
						console.log('chain not yet supported for', update, '...', msg, context);
						return;
					}
					gun = context.root.$.get(soul);
					// Only the first keys are sent in this turn. The later ones are for the same listener
					// (root.pass, see get), or every listener of this chain would run again for each key.
					const pass = root.pass;
					const keys = Object.keys(update).sort();
					if (msg.reversed) {
						keys.reverse(); // see link()
					}
					return scheduler.each(keys, (key) => {
						state = getState(update, key);
						if (key == '_' || state === undefined) {
							return;
						}
						const outerPass = root.pass;
						root.pass = pass || outerPass;
						context.on('in', {
							$: gun,
							put: { '#': soul, '.': key, '=': update[key], '>': state },
							VIA: msg
						});
						root.pass = outerPass;
					});
				}
				// The message has no state, so take the one in the cache, which may be of a newer value.
				key = dataContext.has || dataContext.get;
				context.on('in', {
					$: dataContext.back.$,
					put: {
						'#': dataContext.back.soul,
						'.': key,
						'=': update,
						'>': getState(dataContext.back.put, key)
					},
					via: msg
				});
				return;
			}
			// Stop messages that loop back to a chain they have visited.
			if ((msg.seen || '')[context.id]) {
				return;
			}
			(msg.seen || (msg.seen = function () {}))[context.id] = context;

			if (context !== dataContext) {
				// The message comes from another chain: pass on a copy with this chain as its context.
				// (Soul chains never have a different context.)
				update = Object.assign(Object.create(null), msg);
				update.get = context.get || update.get;
				if (!context.soul && !context.has) {
					// Unknown (non-core) chain type: keep a reference to where the message came from.
					update.$$$ = update.$$$ || context.$;
				} else if (dataContext.soul) {
					// A key chain that is linked to a soul chain: `$` is this chain, `$$` the linked one.
					update.$ = context.$;
					update.$$ = update.$$ || dataContext.$;
				}
				msg = update;
			}
			unlink(msg, context);

			// Not older than what the graph has. (False for a soul or key that is not in the graph yet.)
			const isCurrent = state >= getState(root.graph[soul], key);
			if ((context.soul || msg.$$) && isCurrent) {
				// Cache for this peer's own chains. It may hold local edits that the root graph does not have.
				update = root.$.get(soul)._;
				update.put = setState(update.put, key, state, change, soul);
			}
			if (!dataContext.soul && isCurrent) {
				childContext = (root.$.get(soul)._.next || EMPTY)[key];
			}
			if (childContext) {
				// The same for the key chain of this field.
				childContext.put = change;
				update = isValid(change);
				if (typeof update === 'string') {
					childContext.put = root.$.get(update)._.put || change; // share the cache of the node it links to
				}
			}

			// Call listeners in order: this event, the chain's read callbacks, then linked chains.
			if (this.to) {
				this.to.next(msg);
			}
			// each() calls the first 99 now, and the others in later turns.
			if (context.any) {
				scheduler.each(
					Object.keys(context.any),
					(listener) => {
						listener = context.any[listener];
						if (listener) {
							listener(msg);
						}
					},
					0,
					99
				);
			}
			if (context.echo) {
				scheduler.each(
					Object.keys(context.echo),
					(linkedContext) => {
						linkedContext = context.echo[linkedContext];
						if (linkedContext) {
							linkedContext.on('in', msg);
						}
					},
					0,
					99
				);
			}

			if (((msg.$$ || '')._ || dataContext).soul) {
				// Data of a node: also pass it to the child chain of the changed key.
				childContext = (context.next || EMPTY)[key];
				if (childContext) {
					update = Object.assign(Object.create(null), msg);
					update.get = key;
					update.$ = (msg.$$ || msg.$).get(key);
					delete update.$$;
					delete update.$$$;
					childContext.on('in', update);
				}
			}

			link(msg, context);
		}
		Gun.on.in = input;

		// If the incoming value is a link {'#': soul}, subscribe this chain to the linked soul's
		// chain (via 'echo') so updates on that node flow here, then request whatever child
		// chains asked for (whole node or specific keys).
		function link(msg, context) {
			context = context || this.as || msg.$._;
			// `$$` means we came from a link and are at the wrong level, unless called directly by map().
			if (msg.$$ && this !== Gun.on) {
				return;
			}
			// Never link to nothing, and never link a soul chain.
			if (!msg.put || context.soul) {
				return;
			}
			const put = msg.put || '';
			let linkedSoul = put['='] || put[':'];
			const root = context.root;
			const linkingContext = root.$.get(put['#']).get(put['.'])._;
			linkedSoul = isValid(linkedSoul);
			if (typeof linkedSoul !== 'string') {
				// map() links to simple data on purpose.
				if (this === Gun.on) {
					(linkingContext.echo || (linkingContext.echo = {}))[context.id] = context;
				}
				if (msg['@'] && context.has && context.ask && !(root.pass || '')[context.id]) {
					// a plain value has no children: answer the ones that wait
					Object.keys(context.ask).forEach((key) => {
						const child = context.ask[key];
						if (child && child !== context && child.has && child.put === undefined) {
							child.on('in', { get: key, put: undefined, $: child.$ });
						}
					});
				}
				return; // otherwise only links can be linked
			}
			const isLinked = !!(linkingContext.echo || (linkingContext.echo = {}))[context.id];
			if (isLinked && !(root.pass || '')[context.id]) {
				return;
			} // ...unless a new listener was added, which needs one pass through the existing links.
			// A circular graph would make that pass endless, so allow each link only once per pass.
			let passes = root.pass;
			if (passes) {
				if (passes[linkedSoul + context.id]) {
					return;
				}
				passes[linkedSoul + context.id] = 1;
			}

			(linkingContext.echo || (linkingContext.echo = {}))[context.id] = context;

			if (context.has) {
				context.link = linkedSoul;
			}
			const linkedContext = root.$.get((linkingContext.link = linkedSoul))._;
			(linkedContext.echo || (linkedContext.echo = {}))[linkingContext.id] = linkingContext;
			const pass = root.pass || '';
			passes = context.ask || ''; // which data the child chains are waiting for
			if (passes[''] || context.lex) {
				// They need the whole node.
				const request = { get: { '#': linkedSoul } };
				if (wantsReversed(context, root.pass)) {
					request.reversed = true; // for the data that is in memory, see output()
				}
				linkedContext.on('out', request);
			}
			Object.keys(context.lexAsk || '').forEach((id) => {
				context.lexAsk[id].on('out', { get: { '#': linkedSoul } }); // it adds its own filter
			});
			scheduler.each(
				Object.keys(passes),
				(key) => {
					const childContext = passes[key];
					// When it was linked before, the other children have asked already.
					if (isLinked && childContext && !pass[childContext.id]) {
						return;
					}
					if (key && childContext) {
						childContext.on('out', { get: { '#': linkedSoul, '.': key } });
					}
				},
				0,
				99
			);
		}
		Gun.on.link = link;
		// Does the listener that this pass is for want the highest key first? It can be on the chain itself, or
		// below it, waiting for its soul (`lexAsk`).
		function wantsReversed(context, pass) {
			if (context.lex) {
				return String.match.reversed(context.lex);
			}
			const waiting = pass && context.lexAsk;
			return (
				!!waiting &&
				Object.keys(waiting).some((id) => pass[waiting[id].id] && String.match.reversed(waiting[id].lex))
			);
		}

		// When a value becomes undefined (not found) or changes to a different link, clear this
		// chain's cache and echo subscription and tell child chains their data is gone (put: undefined).
		function unlink(msg, context) {
			let linkedSoul;
			const put = msg.put || '';
			const change = put['='] !== undefined ? put['='] : put[':'];
			const root = context.root;
			let source;
			if (change === undefined) {
				// Not found, for example in a brand new database.
				// Such an answer can come late, after the data itself, and nothing in it says so. The two checks
				// below keep it from clearing data that is there. For a map, links arrive while the parent is
				// still being streamed, before the values of the items (see the `map val get put` test).
				// A field may be missing, but nothing can clear a soul that has data.
				if (context.soul && context.put !== undefined) {
					return;
				}
				source = (msg.$$ || msg.$ || '')._ || '';
				// Another peer's "not found" must not clear data that we have.
				if (msg['@'] && (source.put !== undefined || context.put !== undefined)) {
					return;
				}
				linkedSoul = context.link || msg.linked;
				if (linkedSoul) {
					delete (root.$.get(linkedSoul)._.echo || '')[context.id];
				}
				if (context.has) {
					context.link = null;
				}
				// For example: Alice no longer has a car, so the color of Alice's car is gone too.
				context.put = undefined;
				// This tells every child chain. Below a map() that is more than the one concerned.
				scheduler.each(
					Object.keys(context.next || ''),
					(key, childContext) => {
						// Each empties its own child chains first, so the deepest listeners are called first.
						childContext = context.next[key];
						if (!childContext) {
							return;
						}
						if (linkedSoul) {
							delete (root.$.get(linkedSoul).get(key)._.echo || '')[childContext.id];
						}
						// Child chains form a tree, also in a circular graph.
						childContext.on(
							'in',
							msg['@']
								? { get: key, put: undefined, $: childContext.$, '@': msg['@'] }
								: { get: key, put: undefined, $: childContext.$ }
						);
					},
					0,
					99
				);
				return;
			}
			// A soul cannot unlink itself.
			if (context.soul) {
				return;
			}
			// The child chain unlinks, not the linked chain.
			if (msg.$$) {
				return;
			}
			// Unlink whenever the link changed, but only once, and not when it is first set.
			linkedSoul = isValid(change);
			source = msg.$._ || '';
			if (linkedSoul === source.link || (context.has && !source.link)) {
				if (!(root.pass || '')[context.id] || typeof linkedSoul === 'string') {
					return;
				}
			}
			delete (source.echo || '')[context.id];
			unlink(
				{ get: context.get, put: undefined, $: msg.$, linked: (msg.linked = msg.linked || source.link) },
				context
			);
		}
		Gun.on.unlink = unlink;

		// Reply handler for a GET sent from output(). A not-found is sent down the chain as
		// 'in' with put: undefined (only for soul/key chains with no cached data). Data is marked
		// 'miss' and merged through Gun.on.put (HAM).
		function ack(msg) {
			const request = this.as;
			const context = request.$._;
			const query = request.get || '';
			const node = (msg.put || '')[query['#']] || '';
			if (!msg.put || (typeof query['.'] === 'string' && node[query['.']] === undefined)) {
				if (context.put !== undefined) {
					return;
				}
				// Only core chains handle "not found": passing it on to other chain types caused bugs.
				if (!context.soul && !context.has) {
					return;
				}
				context.ack = (context.ack || 0) + 1;
				context.on('in', {
					get: context.get,
					put: (context.put = undefined),
					$: context.$,
					'@': msg['@']
				});
				return;
			}
			(msg._ || {}).miss = 1;
			Gun.on.put(msg);
		}

		EMPTY = Object.create(null);
		randomText = String.random;
		isValid = Gun.valid;
		objectHas = Object.has;
		const State = Gun.state;
		getState = State.is;
		setState = State.ify;
	})(USE, './chain');

	// ============================================================
	// SECTION: get — gun.get(): child chains, read subscriptions and soul lookup
	// ============================================================
	USE((module) => {
		let isValid;
		let EMPTY;
		const Gun = USE('./root');
		const PARTS_WAIT = 50; // milliseconds that on() waits for more parts of an answer
		// off() removes a chain from its parent. Put it back when it is used again.
		// off() also removes the chains above and below it, so all of them up to the root are put back.
		const reattach = (Gun.on.reattach = function (context) {
			if (context.left !== undefined) {
				context.left = undefined;
			}
			for (let ancestor = context; ancestor; ancestor = ancestor.back) {
				if (ancestor.leaving) {
					ancestor.leaving = false; // it is in use again: do not finish the off() that waits for once()
				}
			}
			for (let parent; context && (parent = context.back); context = parent) {
				if (!context.get || context.mapped) {
					continue;
				}
				const siblings = parent.next || (parent.next = Object.create(null));
				if (!siblings[context.get]) {
					siblings[context.get] = context;
					if (parent.gone) {
						delete parent.gone[context.get];
					}
				}
			}
		});
		// off() keeps a weak reference to the chain it removes. While the program still holds that chain in a
		// variable, get() must return the same one: two chains for one key would each have a part of the data.
		const WeakReference = typeof WeakRef === 'function' ? WeakRef : undefined;
		Gun.on.gone = function (parent, context) {
			if (!WeakReference || !context.get) {
				return;
			}
			(parent.gone || (parent.gone = Object.create(null)))[context.get] = new WeakReference(context);
		};
		function revive(key, parentContext) {
			const gone = parentContext.gone;
			const reference = gone && gone[key]; // `gone` has no prototype
			if (!reference) {
				return;
			}
			delete parentContext.gone[key];
			const context = reference.deref();
			if (context) {
				reattach(context);
			}
			return context;
		}
		// get(string): return the cached child chain for key (root children are soul chains, children
		// of soul or key chains are key "has" chains). get(fn, opt): internal read subscription used
		// by on/once (adds the callback to context.any and sends a GET 'out'). get(fn, true): resolve the soul.
		// Numbers become strings, link objects become their soul, plain objects go to get.next (LEX).
		Gun.chain.get = function (key, callback, options) {
			let batchPerContext;
			let listenerId;
			let root;
			let readOptions;
			let context;
			let gun;
			let scratch;
			if (typeof key === 'string') {
				if (key.length == 0) {
					gun = this.chain();
					gun._.err = { err: Gun.log('0 length key!', key) };
					if (callback) {
						callback.call(gun, gun._.err);
					}
					return gun;
				}
				const parent = this;
				context = parent._;
				const children = context.next || EMPTY;
				gun = children[key];
				if (!gun) {
					gun = key && (revive(key, context) || cache(key, parent));
				}
				gun = gun && gun.$;
			} else if (typeof key === 'function') {
				if (callback === true) {
					soul(this, key, callback, options);
					return this;
				}
				gun = this;
				context = gun._;
				reattach(context);
				readOptions = callback || {};
				root = context.root;
				readOptions.at = context;
				readOptions.ok = key;
				// chain id -> the write batch it is already waiting for
				batchPerContext = {};
				// Core read callback. Resolves links to the linked node's cached data. Waits while a put
				// on this chain started before this listener is still running ("stun"), and batches
				// until the end of the current write ("hatch"). Then calls the callback in on() style
				// (data, key, msg, listener), v2020 style (msg, listener), or legacy style (msg with put = data).
				function any(msg, listener, isFinal, isLate) {
					let scratch;
					if (any.stun) {
						return;
					}
					scratch = root.pass;
					if (scratch && !scratch[listenerId]) {
						return;
					}
					const dataContext = msg.$._;
					const linkingContext = (msg.$$ || '')._;
					let data = (linkingContext || dataContext).put;
					const isNonCoreChain = !dataContext.has && !dataContext.soul;
					let stunCheck = {};
					if (isNonCoreChain || data === undefined) {
						// Non-core chains and uncached data: read the value from the message itself.
						const update = msg.put || '';
						data = update['='] !== undefined ? update['='] : update[':'];
						if (data === undefined) {
							data = msg.put;
						}
					}
					scratch = Gun.valid(data);
					const isLink = typeof scratch === 'string';
					// The chain whose cache the data comes from.
					let source = linkingContext || dataContext;
					if (isLink) {
						const linkedContext = root.$.get(scratch)._;
						scratch = linkedContext.put;
						if (scratch !== undefined) {
							source = linkedContext;
						}
						if (scratch !== undefined || readOptions.not) {
							data = scratch;
						}
					}
					// on() is not called for "not found". Such an answer can be late: the data was written while it
					// was passed on, and the listener has had that from the write itself.
					if (readOptions.not && (data === undefined || msg.put === undefined)) {
						return;
					}
					if (readOptions.stun === undefined) {
						scratch = root.stun;
						if (scratch && scratch.on) {
							context.$.back((ancestor) => {
								// Is this chain, or a parent, being written by a put that started before this listener?
								scratch.on('' + ancestor.id, (stunCheck = {}));
								if (stunCheck.run && stunCheck.run < any.id) {
									return stunCheck;
								}
							});
							// or the chain the data came from?
							if (!stunCheck.run) {
								scratch.on('' + dataContext.id, (stunCheck = {}));
							}
							// or the chain that linked to it?
							if (!stunCheck.run && linkingContext) {
								scratch.on('' + linkingContext.id, (stunCheck = {}));
							}
							if (any.id > stunCheck.run) {
								if (!stunCheck.stun || stunCheck.stun.end) {
									stunCheck.stun = scratch.on('stun');
									stunCheck.stun = stunCheck.stun && stunCheck.stun.last;
								}
								if (stunCheck.stun && !stunCheck.stun.end) {
									// Try again when that write ends.
									(stunCheck.stun.add || (stunCheck.stun.add = {}))[listenerId + dataContext.id] =
										function () {
											any(msg, listener, 1);
										};
									return;
								}
							}
						}
						// Not found: keep waiting for the end of the batch.
						if (data === undefined) {
							isFinal = 0;
						}
						scratch = root.hatch;
						if (scratch && !scratch.end && readOptions.hatch === undefined && !isFinal) {
							// Data arrives one field at a time, but developers want one callback per batch. So
							// queue this call, once per chain, for when the root finishes the batch (see fire()).
							if (batchPerContext[dataContext.$._.id] === scratch) {
								return;
							}
							batchPerContext[dataContext.$._.id] = scratch;
							scratch.push(() => {
								any(msg, listener, 1);
							});
							return;
						}
						batchPerContext = {};
					}
					// Counts the changes of the node that this is about; only on() needs it.
					let version = 0;
					let changedNode;
					if (readOptions.not && !isNonCoreChain) {
						// A node can come from the cache of a key chain that links to it.
						scratch = ((data || '')._ || '')['#'];
						if (scratch && (root.next || '')[scratch]) {
							source = root.next[scratch];
						}
						changedNode = source.soul ? source : (root.next || '')[(msg.put || '')['#']];
						version = (changedNode || '').tick || 0;
					}
					// Within one pass, call this listener only once per chain. But localStorage answers in the same
					// pass, after the call for what is in memory, and can have more fields.
					if (root.pass) {
						const passId = listenerId + dataContext.id;
						if (root.pass[passId] === version + 1) {
							return;
						}
						root.pass[passId] = version + 1;
					}
					if (changedNode) {
						// on() is called when the data changed, not for every message about it. Messages without
						// news are common: a read is answered from the cache and then by every peer, each in
						// several parts, and a write that began before on() ends after it. The node counts its
						// changes in `tick` (see map() in root).
						version = source.id + ':' + version;
						// One listener below a map() has many items. Any other has one value, which can reach
						// it through several chains (the key, and the node that it links to).
						const position = belowMap ? source.id : '';
						const told = any.told || (any.told = Object.create(null));
						if (told[position] === version) {
							return;
						}
						// The answer to a read can have many parts, marked with '%' until the last one. Wait a moment for
						// the rest of them, or a large node would call back once for every few fields. But not for
						// all: a very large node still shows up while it loads.
						const answer = ((msg._ || '').msg || '')['%'];
						if (answer && data && typeof data === 'object' && !isLate) {
							const late = any.late || (any.late = Object.create(null));
							if (!late[position]) {
								late[position] = setTimeout(() => {
									delete late[position];
									any(msg, listener, 1, 1);
								}, PARTS_WAIT);
							}
							return;
						}
						told[position] = version;
					}
					if (readOptions.on) {
						readOptions.ok.call(dataContext.$, data, dataContext.get, msg, listener || any);
						return;
					}
					if (readOptions.v2020) {
						readOptions.ok(msg, listener || any);
						return;
					}
					// Compatible with 2019: put is the data itself.
					msg = Object.assign(Object.create(null), msg);
					msg.put = data;
					readOptions.ok.call(readOptions.as, msg, listener || any);
				}
				const belowMap = !!context.$.back((ancestor) => ancestor.mapped || undefined);
				any.at = context;
				any.once = readOptions.once;
				any.lookup = readOptions.lookup || readOptions.run !== undefined; // for a soul, see put() and soul()
				(context.any || (context.any = {}))[(listenerId = String.random(7))] = any;
				any.off = function () {
					any.stun = 1;
					if (!context.any) {
						return;
					}
					delete context.any[listenerId];
				};
				any.rid = ridOf;
				// Compared with a put's run number to see which one started first.
				any.id = readOptions.run || ++root.once;
				// root.pass marks which listeners a request is for, so that existing listeners are not called again.
				// There is one flag for all levels of nested maps.
				scratch = root.pass;
				(root.pass = {})[listenerId] = 1;
				readOptions.out = readOptions.out || { get: {} };
				context.on('out', readOptions.out);
				root.pass = scratch;
				return gun;
			} else if (typeof key === 'number') {
				return this.get('' + key, callback, options);
			} else {
				const linkedSoul = isValid(key);
				if (typeof linkedSoul === 'string') {
					return this.get(linkedSoul, callback, options);
				}
				const { next } = this.get;
				if (next) {
					gun = next(this, key);
				}
			}
			if (!gun) {
				// Nothing above handled the key.
				gun = this.chain();
				gun._.err = { err: Gun.log('Invalid get request!', key) };
				if (callback) {
					callback.call(gun, gun._.err);
				}
				return gun;
			}
			if (callback && typeof callback === 'function') {
				gun.get(callback, options);
			}
			return gun;
		};
		// Create the child chain for `key` and remember it in the parent's `next`.
		function cache(key, parent) {
			const parentContext = parent._;
			let children = parentContext.next;
			const gun = parent.chain();
			const childContext = gun._;
			if (!children) {
				children = parentContext.next = Object.create(null);
			}
			children[(childContext.get = key)] = childContext;
			if (parent === parentContext.root.$) {
				childContext.soul = key;
			} else if (parentContext.soul || parentContext.has) {
				childContext.has = key;
			}
			return childContext;
		}
		// Resolve a chain's soul and call callback(soul). Concurrent callers are queued on `jam`.
		// Without opt.super, not-found replies are skipped until there have been more of them than
		// configured peers.
		function soul(gun, callback, options, context) {
			const chainContext = gun._;
			let notFoundCount = 0;
			const knownSoul = chainContext.soul || chainContext.link;
			if (knownSoul) {
				return callback(knownSoul, context, chainContext);
			}
			if (chainContext.jam) {
				return chainContext.jam.push([callback, context]);
			}
			chainContext.jam = [[callback, context]];
			gun.get(
				(msg, listener) => {
					const { opt } = chainContext.root;
					if (msg.put === undefined && !opt.super && ++notFoundCount <= Object.keys(opt.peers).length) {
						// Another peer may still have it. (A relay, `super`, does not wait for its peers.)
						return;
					}
					listener.rid(msg);
					let source = msg.$;
					source = (source && source._) || {};
					const waiting = chainContext.jam;
					delete chainContext.jam;
					for (const [waitingCallback, waitingContext] of waiting) {
						if (waitingCallback) {
							waitingCallback(
								source.link || source.soul || Gun.valid(msg.put) || ((msg.put || {})._ || {})['#'],
								waitingContext,
								msg,
								listener
							);
						}
					}
					Gun.on.finishOff(chainContext);
				},
				{ lookup: true, out: { get: { '.': true } } }
			);
			return gun;
		}
		// listener.rid(msg): unsubscribe from a chain. A mapped chain only remembers the chain it was
		// asked about, and returns true if it was asked before.
		function ridOf(source) {
			const context = this.at || this.on;
			if (!source || context.soul || context.has) {
				return this.off();
			}
			source = source.$ || source;
			source = source._ || source;
			source = source.id;
			if (!source) {
				return;
			}
			const seen = this.seen || (this.seen = {});
			const alreadySeen = seen[source];
			if (alreadySeen) {
				return true;
			}
			seen[source] = true;
		}
		EMPTY = Object.create(null);
		isValid = Gun.valid;
	})(USE, './get');

	// ============================================================
	// SECTION: put — gun.put(): turn nested JS objects into graph nodes and send them
	// ============================================================
	USE((module) => {
		const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
		let noop;
		let setState;
		let isValid;
		let runInTurn;
		const Gun = USE('./root');
		// Walks the data depth-first (job.todo). Each nested object becomes its own node, stored by
		// link, with every field stamped with one shared state. Each node needs a soul: an existing
		// one, a path-derived "parent/key" soul for new data, or a uuid. Chains with no soul are
		// wrapped via get(job). Once all souls are known, ran() sends job.graph out and routes acks to the callback.
		Gun.chain.put = function (data, callback, job) {
			const gun = this;
			const context = gun._;
			Gun.on.reattach(context);
			const root = context.root;
			if (!job || !job.run) {
				job = Object.assign({}, job); // the caller may use its options again
			}
			job.root = context.root;
			if (!job.run) {
				job.run = root.once;
			}
			stun(job, context.id); // tell reads that this chain is being written
			job.ack = job.ack || callback;
			job.via = job.via || gun;
			job.data = job.data || data;
			if (!job.soul) {
				job.soul = context.soul || (typeof callback === 'string' && callback);
			}
			const state = (job.state = job.state || Gun.state());
			if (typeof data === 'function') {
				data((resolvedData) => {
					job.data = resolvedData;
					gun.put(undefined, undefined, job);
				});
				return gun;
			}
			if (!job.soul) {
				get(job);
				return gun;
			}
			job.$ = root.$.get(job.soul);
			job.todo = [{ it: job.data, ref: job.$ }];
			job.turn = job.turn || runInTurn;
			job.ran = job.ran || ran;
			// PERF: this holds back reads of every chain on the way, not only of those that are modified.
			(function walk() {
				let waitId;
				let isChain;
				let scratch;
				let child;
				let key;
				let parent;
				const todo = job.todo;
				parent = todo.pop();
				let value = parent.it;
				let validity;
				stun(job, parent.ref);
				scratch = parent.todo;
				if (scratch) {
					key = scratch.pop();
					value = value[key];
					if (scratch.length) {
						todo.push(parent);
					}
				}
				const path = key ? (parent.path || []).concat(key) : parent.path || [];
				if (key === '') {
					ran.err(job, 'Invalid data: 0 length key at ' + describePath(job, path));
					return;
				}
				validity = isValid(value);
				if (!validity && !(isChain = Gun.is(value))) {
					if (!Object.plain(value)) {
						ran.err(job, 'Invalid data: ' + describeType(value) + ' at ' + describePath(job, path));
						return;
					}
					const seen = job.seen || (job.seen = []);
					let index = seen.length;
					while (index--) {
						if (value === (scratch = seen[index]).it) {
							value = scratch.link;
							validity = value;
							break;
						}
					}
				}
				if (key && validity) {
					parent.node = setState(parent.node, key, state, value);
				} else {
					if (!job.seen) {
						ran.err(job, 'Data at root of graph must be a node (an object).');
						return;
					}
					job.seen.push(
						(child = {
							it: value,
							link: {},
							todo: isChain ? [] : Object.keys(value).sort().reverse(),
							path,
							up: parent
						})
					);
					parent.node = setState(parent.node, key, state, child.link);
					if (!isChain && child.todo.length) {
						todo.push(child);
					}
					// Find out which soul this object gets; got() is called as soon as it is known.
					waitId = job.seen.length;
					(job.wait || (job.wait = {}))[waitId] = '';
					if (isChain) {
						child.ref = value;
					} else {
						child.ref = key ? parent.ref.get(key) : parent.ref;
					}
					scratch = child.ref._;
					if (
						!isChain &&
						key &&
						parent.link['#'] &&
						parent.ref._.soul !== parent.link['#'] &&
						parent.ref._.link !== parent.link['#']
					) {
						child.ref = root.$.get(parent.link['#']).get(key);
						scratch = child.ref._;
					}
					scratch = (value && (value._ || '')['#']) || scratch.soul || scratch.link;
					if (scratch) {
						stun(job, child.ref);
						got({ soul: scratch });
					} else if (isChain) {
						child.ref.get(got, { run: job.run, v2020: 1, out: { get: { '.': ' ' } } });
					} else if (parent.fresh) {
						child.fresh = 1;
						stun(job, child.ref);
						got({ soul: parent.link['#'] + '/' + key });
					} else if (key && !parent.link['#']) {
						(parent.wait || (parent.wait = [])).push(() => {
							let childRef;
							if (parent.fresh) {
								child.fresh = 1;
								stun(job, child.ref);
								got({ soul: parent.link['#'] + '/' + key });
								return;
							}
							child.ref = childRef = root.$.get(parent.link['#']).get(key);
							stun(job, childRef);
							const linkedSoul = childRef._.link;
							if (linkedSoul) {
								got({ soul: linkedSoul });
							} else {
								childRef.get(got, { run: job.run, v2020: 1, out: { get: { '.': ' ' } } });
							}
						});
					} else {
						// PERF: this fetches the full data, although only the soul is needed.
						child.ref.get(got, { run: job.run, v2020: 1, out: { get: { '.': ' ' } } });
					}
					function got(msg, listener) {
						let soul;
						const knownSoul = child.link['#'];
						// The first answer counts. When it is "not found" but another peer has a link here, the new link
						// replaces that one.
						if (listener) {
							listener.off();
							listener.rid(msg);
						}
						soul = knownSoul || msg.soul || soulOfReply(msg);
						if (!knownSoul) {
							stun(job, msg.$);
						}
						if (isChain && !soul && isValid((value._ || '').put) === true && value._.put !== null) {
							ran.err(job, 'Only a node can be linked! Not "' + value._.put + '"!');
							return;
						}
						if (!soul && !parent.link['#']) {
							// The parent's soul is not known yet: wait for it.
							(parent.wait || (parent.wait = [])).push(() => {
								got(msg, listener);
							});
							return;
						}
						// Nothing exists there yet: derive a soul from the path.
						if (!soul) {
							soul = [];
							(msg.$$ || msg.$).back((ancestor) => {
								scratch = ancestor.soul || ancestor.link;
								if (scratch) {
									return soul.push(scratch);
								}
								soul.push(ancestor.get);
							});
							soul = soul.reverse().join('/');
							child.fresh = 1;
						}
						child.link['#'] = soul;
						if (!isChain) {
							((job.graph || (job.graph = Object.create(null)))[soul] =
								child.node || (child.node = { _: {} }))._['#'] = soul;
						}
						delete job.wait[waitId];
						if (child.wait) {
							scheduler.each(child.wait, (resume) => {
								if (resume) {
									resume();
								}
							});
						}
						job.ran(job);
						if (listener) {
							Gun.on.finishOff(listener.at);
						}
					}
				}
				if (!todo.length) {
					return job.ran(job);
				}
				job.turn(walk);
			})();
			return gun;
		};

		// The soul that a read has found: that of the chain it is about, of its data, or of the link in the message.
		function soulOfReply(msg) {
			const source = (msg.$$ || msg.$)._ || '';
			if (source.soul || source.link) {
				return source.soul || source.link;
			}
			const data = source.put || '';
			const soul = (data._ || '')['#'] || data['#'];
			if (soul) {
				return soul;
			}
			const update = msg.put || '';
			return msg.$$ && update ? update['#'] : (update['='] || update[':'] || '')['#'];
		}

		// Mark a chain as being written by this put (root.stun registry). Reads that started
		// later on that chain (see any() in get) wait until the write finishes, then run.
		function stun(job, chainOrId) {
			if (!chainOrId) {
				return;
			}
			chainOrId = (chainOrId._ || '').id || chainOrId;
			const registry = job.root.stun || (job.root.stun = { on: Gun.on });
			const probe = {};
			if (!job.stun) {
				job.stun = registry.on('stun', () => {});
				job.stun.marks = [];
			}
			const existing = registry.on('' + chainOrId);
			if (existing) {
				existing.the.last.next(probe);
			}
			if (probe.run >= job.run) {
				return;
			}
			job.stun.marks.push(
				registry.on('' + chainOrId, (check) => {
					check.run = check.run || job.run;
					check.stun = check.stun || job.stun;
				})
			);
		}

		// Finish a put once nothing is pending: register an ask() for acks (the callback runs per ack, until
		// opt.acks is exceeded), then emit 'out' with the assembled graph. The message's `_` hatch
		// function ends the stun and resumes reads that were held. ran.err reports invalid data.
		function ran(job) {
			let ackCount;
			if (job.err) {
				ran.end(job.stun, job.root);
				return;
			}
			if (job.todo.length || job.end || !Object.empty(job.wait)) {
				return;
			}
			job.end = 1;
			// A new empty object has a link to it, but no fields of its own to send.
			Object.keys(job.graph).forEach((soul) => {
				if (!job.graph[soul]._['>']) {
					delete job.graph[soul];
				}
			});
			const rootContext = job.$.back(-1)._;
			const root = rootContext.root;
			const askId = rootContext.ask(function (ack) {
				root.on('ack', ack);
				if (ack.err && !ack.lack) {
					Gun.log(ack);
				}
				// By default only the first ack is reported.
				if (++ackCount > (job.acks || 0)) {
					this.off();
				}
				if (!job.ack) {
					return;
				}
				job.ack(ack, this);
			}, job.opt);
			if (Object.empty(job.graph)) {
				rootContext.ask(askId, { '@': askId, ok: 1 }); // nothing to save
			}
			ackCount = 0;
			let heldReads = job.stun;
			let isChecked = false;
			const finish = function () {
				if (!isChecked && job.ack && isAlone(root)) {
					// Do not wait for opt.lack (issue 997). A peer that joins meanwhile can still answer.
					setTimeout(() => {
						if (isAlone(root)) {
							rootContext.ask(askId, { '@': askId, err: 'Error: No ACK yet.', lack: true });
						}
					}, ALONE_WAIT);
				}
				isChecked = true;
				// Runs when the batch ends: release the reads that were held back.
				if (!heldReads) {
					return;
				}
				ran.end(heldReads, root);
				heldReads = undefined;
			};
			finish.hatch = finish; // read by fire()
			// How many acks to ask for, unless the options say so.
			if (job.ack && !job.ok) {
				job.ok = job.acks || 9;
			}
			// This may run inside a get() that found a soul. Its root.pass must not hide the write from other listeners.
			const pass = root.pass;
			root.pass = undefined;
			job.via._.on('out', {
				put: (job.out = job.graph),
				ok: job.ok && { '@': job.ok + 1 },
				opt: job.opt,
				'#': askId,
				_: finish
			});
			root.pass = pass;
		}
		// True if nobody can save a write or acknowledge it: there are no peers, and only parts of gun itself listen.
		// Any other listener may be a storage or network plugin. Multicast can still find peers.
		const ALONE_WAIT = 99;
		function isAlone(root) {
			if (!Object.empty(root.opt.peers) || (root.opt.multicast && !Gun.window)) {
				return false;
			}
			return ['in', 'out', 'put'].every((event) => {
				let listener = (root.tag[event] || '').to;
				while (listener && listener.the) {
					if (!listener.next.savesNothing) {
						return false;
					}
					listener = listener.to;
				}
				return true;
			});
		}
		// Runs held reads one after another. A read can finish the next put, which then has reads of its own
		// to resume. Those wait in the same queue: when nested, hundreds of puts overflow the stack.
		function resumeReads(root, reads) {
			if (root.resuming) {
				root.resuming.push(...reads);
				return;
			}
			const queue = (root.resuming = reads);
			const started = Date.now();
			try {
				while (queue.length && Date.now() - started < 9) {
					const resume = queue.shift();
					if (resume) {
						resume();
					}
				}
			} finally {
				root.resuming = undefined;
				if (queue.length) {
					scheduler.turn(() => resumeReads(root, queue)); // let other work go first
				}
			}
		}
		// Ends the stun of a put, also of one that failed, and resumes the reads that it held back.
		ran.end = function (stunHandle, root) {
			// a function is truthy too, and can still be called like the listener it replaces
			stunHandle.end = noop;
			if (stunHandle.the.to === stunHandle && stunHandle === stunHandle.the.last) {
				delete root.stun;
			}
			stunHandle.off();
			// Remove the marks now. When they were left for the next read, that read could overflow the stack
			// after thousands of puts below one node.
			stunHandle.marks.forEach((mark) => mark.off());
			// The job lives on until its acks are in or late. Do not let it keep the reads for so long: many puts
			// in a loop hold back many reads each.
			const reads = Object.values(stunHandle.add || '');
			stunHandle.add = undefined;
			resumeReads(root, reads);
		};
		ran.err = function (job, message) {
			(job.ack || noop).call(job, (job.out = { err: (job.err = Gun.log(message)) }));
			job.ran(job);
		};

		// For puts on a chain without a soul (e.g. gun.get("a").get("b").put(x)): wrap the data in
		// {key: data} for each level up to the nearest soul chain (or a new uuid), then put there.
		function get(job) {
			let innerData;
			let mapContext;
			const context = job.via._;
			const data = job.data;
			const path = [];
			job.via = job.via.back((ancestor) => {
				if (ancestor.mapped) {
					mapContext = ancestor;
					return ancestor.$;
				}
				if (ancestor.soul || !ancestor.get) {
					return ancestor.$;
				}
				path.unshift(ancestor.get);
				innerData = job.data;
				(job.data = {})[ancestor.get] = innerData;
			});
			if (mapContext) {
				putEach(job, mapContext, path, data);
				return;
			}
			if (!job.via || !job.via._.soul) {
				job.via = context.root.$.get(((job.data || '')._ || '')['#'] || context.$.back('opt.uuid')());
			}
			job.via.put(job.data, job.ack, job);
		}
		// A put below map(), such as list.map().get('done').put(true): write to every item that the list has
		// now. Items that are added later are not written to.
		function putEach(job, mapContext, path, data) {
			const filter = mapContext.lex && (mapContext.lex['.'] || mapContext.lex['#'] || mapContext.lex);
			const options = job.opt ? { opt: job.opt } : undefined;
			if (job.stun) {
				ran.end(job.stun, job.root); // this job writes nothing itself
			}
			mapContext.back.$.once(function (list) {
				const keys = Object.plain(list)
					? Object.keys(list).filter((key) => key !== '_' && (!filter || String.match(key, filter)))
					: [];
				if (!keys.length) {
					if (job.ack) {
						job.ack.call(job, { ok: 1 });
					}
					return;
				}
				keys.forEach((key) => {
					let item = this.get(key);
					path.forEach((step) => {
						item = item.get(step);
					});
					item.put(data, job.ack, options);
				});
			});
		}
		// Where in the data a problem is, for error messages: "soul.key.key".
		function describePath(job, path) {
			const above = [];
			job.via.back((ancestor) => {
				if (ancestor.get) {
					above.unshift(ancestor.get);
				}
			});
			return above.join('.') + '.' + path.join('.');
		}
		// Name of a value's type for error messages, e.g. "Array".
		function describeType(value, constructorFn) {
			return (value && (constructorFn = value.constructor) && constructorFn.name) || typeof value;
		}

		noop = function () {};
		runInTurn = scheduler.turn;
		isValid = Gun.valid;
		setState = Gun.state.ify;
	})(USE, './put');

	// ============================================================
	// SECTION: core / index — module assembly: core chain modules, then the full default bundle
	// ============================================================
	USE((module) => {
		const Gun = USE('./root');
		USE('./chain');
		USE('./back');
		USE('./put');
		USE('./get');
		module.exports = Gun;
	})(USE, './core');

	USE((module) => {
		const Gun = USE('./root');
		USE('./shim');
		USE('./onto');
		USE('./book');
		USE('./valid');
		USE('./state');
		USE('./dup');
		USE('./ask');
		USE('./core');
		USE('./on');
		USE('./map');
		USE('./set');
		USE('./mesh');
		USE('./websocket');
		USE('./localStorage');
		module.exports = Gun;
	})(USE, './index');

	// ============================================================
	// SECTION: on / once / off — public subscription API
	// ============================================================
	USE((module) => {
		const Gun = USE('./root');
		// on("event", fn): raw listener on this chain's event emitter. on(fn, opt): persistent
		// subscription, which is gun.get(fn, {on:1, not:1}), so it is called with (data, key, msg, listener)
		// and undefined (not found) data is skipped. The option
		// `change` (or true) of older versions has no effect.
		Gun.chain.on = function (tag, callbackOrOptions, listenerContext, options) {
			const gun = this;
			const context = gun._;
			if (typeof tag === 'string') {
				if (!callbackOrOptions) {
					return context.on(tag);
				}
				const handle = context.on(tag, callbackOrOptions, listenerContext || context, options);
				if (listenerContext && listenerContext.$) {
					(listenerContext.subs || (listenerContext.subs = [])).push(handle);
				}
				return gun;
			}
			const readOptions = callbackOrOptions === true ? { change: true } : callbackOrOptions || {};
			readOptions.not = 1;
			readOptions.on = 1;
			gun.get(tag, readOptions);
			return gun;
		};
		// Rules for once():
		// 1. If cached, be fast, but never read during a write.
		// 2. Do not trigger other listeners. Do get called, even if nothing is found.
		// 3. One callback may be passed to many once() chains and each must resolve. To cancel them all
		//    early, check a flag of your own at the top of the callback.
		// once(callback): wait opt.wait ms (default 99) after the latest data, following links, then call
		// callback(data, key) one time and unsubscribe (soul/key chains). Without a callback it returns a chain.
		Gun.chain.once = function (callback, options) {
			let current;
			options = options || {};
			if (!callback) {
				return chainableOnce(this, options);
			}
			const wait = options.wait === 0 ? 0 : options.wait || 99;
			const gun = this;
			const context = gun._;
			const root = context.root;
			const listenerId = String.random(7);
			gun.get(
				function (data, key, msg, listener) {
					const dataChain = this;
					let dataContext = dataChain._;
					const timers = dataContext.one || (dataContext.one = {});
					// The items of map(fn) that are plain values all come from one chain.
					const onceId = dataContext.has || dataContext.soul ? listenerId : listenerId + msg.get;
					if (listener.stun) {
						return;
					}
					if (timers[onceId] === '') {
						return;
					}
					current = Gun.valid(data);
					if (current === true) {
						fireOnce();
						return;
					}
					// A link: wait for the linked node.
					if (typeof current === 'string') {
						// Its data normally follows. When there is none, nothing else would call back.
						clearTimeout(timers[onceId]);
						timers[onceId] = setTimeout(fireOnce, wait);
						return;
					}
					clearTimeout((context.one || '')[listenerId]); // "not found" timers are only set on this context
					clearTimeout(timers[onceId]);
					timers[onceId] = setTimeout(fireOnce, wait);
					function fireOnce(isRetry) {
						// Non-core chain types.
						if (!dataContext.has && !dataContext.soul) {
							dataContext = { put: data, get: key };
						}
						current = dataContext.put;
						if (current === undefined) {
							current = ((msg.$$ || '')._ || '').put;
						}
						if (current === undefined) {
							current = dataContext.left; // off() was called meanwhile
						}
						if (typeof Gun.valid(current) === 'string') {
							current = root.$.get(current)._.put;
							if (current === undefined && !isRetry) {
								// The linked node has not arrived. Give it one more chance.
								timers[onceId] = setTimeout(() => {
									fireOnce(1);
								}, wait);
								return;
							}
						}
						if (listener.stun) {
							return;
						}
						if (timers[onceId] === '') {
							return;
						}
						timers[onceId] = '';
						// Below a map() it stays, for the other items; `timers` keeps it to one call for each.
						if (context.soul || context.has) {
							listener.off();
							Gun.on.finishOff(context);
						}
						callback.call(dataChain, current, dataContext.get);
					}
				},
				{ on: 1, once: 1 }
			);
			return gun;
		};
		function chainableOnce(gun, options, chain) {
			Gun.log.once(
				'valonce',
				'Chainable val is experimental, its behavior and API may change moving forward. Please play with it and report bugs and ideas on how to improve it.'
			);
			chain = gun.chain();
			chain._.nix = gun.once(function () {
				// When it was loaded just now, a key has only the link. Pass on the node that it leads to, or
				// map() would take the key itself for an item.
				const soul = Gun.valid(this._.put);
				const linked = typeof soul === 'string' && gun._.root.$.get(soul)._;
				chain._.on('in', linked && linked.put !== undefined ? linked : this._);
			});
			chain._.lex = gun._.lex;
			return chain;
		}

		// Not the lookups of a put, or it would be lost.
		// Not those of once() on one value: they end by themselves, and `once(callback).off()` still calls
		// back. Below a map() they go on, for new items.
		function stopListening(context) {
			const endsItself = context.soul || context.has;
			Object.keys(context.any || '').forEach((id) => {
				if (context.any[id] && !context.any[id].lookup && !(endsItself && context.any[id].once)) {
					context.any[id].off();
				}
			});
		}
		// Is a once() or a put here or below still waiting for data that has to come from a disk or a peer?
		function isLoading(context) {
			const listeners = Object.keys(context.any || '').map((id) => context.any[id] || '');
			if (listeners.some((any) => any.lookup)) {
				return true;
			}
			const waits = listeners.some((any) => any.once);
			if (waits && (context.soul || context.has)) {
				const soul = Gun.valid(context.put);
				const data = typeof soul === 'string' ? context.root.$.get(soul)._.put : context.put;
				if (data === undefined) {
					return true;
				}
			}
			return Object.keys(context.next || '').some((key) => isLoading(context.next[key]));
		}
		// once() or a put has its data: do what off() left for later on this chain or one above it.
		Gun.on.finishOff = function (context) {
			let topmost;
			for (; context; context = context.back) {
				if (context.leaving) {
					topmost = context;
				}
			}
			if (topmost) {
				topmost.leaving = false;
				topmost.$.off();
			}
		};
		// The listeners of a map() chain and of all chains below it.
		function stopBelow(context) {
			stopListening(context);
			[context.each, context.next].forEach((chains) => {
				Object.keys(chains || '').forEach((id) => stopBelow(chains[id]._ || chains[id]));
			});
		}
		// Unsubscribe aggressively: remove this chain from its parent, clear listeners, asks and cached
		// data (including root.graph for a soul chain), off() linked and child chains, emit 'off'.
		Gun.chain.off = function () {
			const gun = this;
			const context = gun._;
			const parentContext = context.back;
			if (!parentContext) {
				return;
			}
			context.ack = 0; // so that it can subscribe again
			stopListening(context);
			if (isLoading(context)) {
				// Without its place in the chain, the answer would not find it. finishOff() comes back here.
				context.leaving = true;
				stopBelow(context);
				return gun;
			}
			if (context.link) {
				delete (context.root.$.get(context.link)._.echo || '')[context.id];
			}
			context.link = undefined;
			delete (context.echo || '')[context.id]; // or link() takes it for linked already when it is used again
			Object.keys(context.each || '').forEach((id) => stopBelow(context.each[id]._));
			context.each = undefined;
			let field = parentContext.next;
			if (field && field[context.get] === context) {
				delete field[context.get];
				Gun.on.gone(parentContext, context);
			}
			field = parentContext.ask;
			if (field && typeof field !== 'function') {
				delete field[context.get];
			}
			field = parentContext.put;
			if (field) {
				delete field[context.get];
				delete ((field._ || '')['>'] || '')[context.get];
			}
			// Its own cache too: while that has a value, "not found" is not passed on, and a put that asks
			// this chain for its soul would wait forever. A once() that is still waiting gets `left`.
			context.left = context.put;
			context.put = undefined;
			field = context.soul;
			if (field) {
				delete parentContext.root.graph[field];
			}
			field = context.next;
			if (field) {
				Object.keys(field).forEach((key, child) => {
					child = field[key];
					child.$.off();
				});
			}
			context.on('off', {});
			return gun;
		};
	})(USE, './on');

	// ============================================================
	// SECTION: map / LEX — iterate over a node's children and lexical key filters
	// ============================================================
	USE((module) => {
		let noop;
		const Gun = USE('./root');
		const previousNext = Gun.chain.get.next;
		// get({...}) with a LEX query: {'#': soul} gets that soul; otherwise return a child chain
		// that only receives 'in' events whose key matches the query (String.match).
		Gun.chain.get.next = function (gun, lex) {
			if (!Object.plain(lex)) {
				return (previousNext || noop)(gun, lex);
			}
			if (
				gun === gun._.root.$ &&
				Object.keys(lex).every((key) => lex[key] === null || lex[key] === undefined)
			) {
				return; // no soul to look for: get() reports it
			}
			let target = lex['#'];
			target = (target || '')['='] || target;
			if (target) {
				return gun.get(target);
			}
			target = gun.chain()._;
			target.lex = lex;
			gun.on('in', function (msg) {
				const key = fieldOf(msg, gun._);
				const pattern = lex['.'] || lex['#'] || lex;
				if (key !== undefined && (String.match.open(pattern) || String.match(key, pattern))) {
					target.on('in', msg);
				}
				this.to.next(msg);
			});
			return target.$;
		};
		// map(): child chain (cached in context.each) that links to every child node of this node, optionally
		// filtered by a LEX. map(fn): experimental transform: fn's return value replaces each item
		// (undefined skips it).
		Gun.chain.map = function (callbackOrLex) {
			let chain;
			const gun = this;
			const context = gun._;
			let lex;
			if (Object.plain(callbackOrLex)) {
				lex = callbackOrLex['.'] ? callbackOrLex : { '.': callbackOrLex };
				callbackOrLex = undefined;
			}
			if (!callbackOrLex) {
				// One cached chain per filter.
				const chains = context.each || (context.each = Object.create(null));
				const filterId = lex ? JSON.stringify(lex) : '';
				chain = chains[filterId];
				if (chain) {
					return chain;
				}
				chains[filterId] = chain = gun.chain();
				chain._.lex = lex || chain._.lex || context.lex;
				chain._.mapped = true;
				chain._.nix = gun.back('nix');
				gun.on('in', linkMatchingChild, chain._);
				return chain;
			}
			Gun.log.once(
				'mapfn',
				'Map functions are experimental, their behavior and API may change moving forward. Please play with it and report bugs and ideas on how to improve it.'
			);
			chain = gun.chain();
			const chainContext = chain._;
			const items = new Map(); // the last message of each item, for listeners that are added later
			chainContext.on = function (tag, message) {
				const result = Gun.on.apply(this, arguments);
				if (tag === 'out' && message && message.get) {
					replay(chainContext, items);
				}
				return result;
			};
			gun.map().on(function (data, key, msg, eve) {
				const mapped = (callbackOrLex || noop).call(this, data, key, msg, eve);
				let message = msg;
				if (mapped === undefined) {
					items.delete(key);
					return;
				}
				if (Gun.is(mapped)) {
					message = mapped._;
				} else if (data !== mapped) {
					const update = Object.assign(Object.create(null), msg.put);
					update['='] = mapped;
					message = { get: key, put: update };
				}
				items.set(key, message);
				chainContext.on('in', message);
			});
			return chain;
		};
		// Give the items that map(fn) has already to the listener that asks for them now. Only that one gets
		// them: get() has put it in root.pass, which allows one call for each chain, so each item needs its own.
		function replay(context, items) {
			const { root } = context;
			const { pass } = root;
			items.forEach(({ $, $$, get, put }) => {
				if (put === undefined) {
					return; // a chain that map(fn) returned, without data yet
				}
				root.pass = Object.assign({}, pass);
				context.on('in', $$ ? { $, $$, get, put } : { $, get, put });
			});
			root.pass = pass;
		}
		// The field a message is about. A message from a linked node has the key of the link in `get`.
		function fieldOf(msg, context) {
			const field = (msg.put || '')['.'];
			const source = msg.$._;
			if (!source.has) {
				return msg.get || field;
			}
			if (msg.$$ && context.mapped) {
				return field; // a field of an item
			}
			// Several chains can stand for one link, so compare the key and what it links to.
			while (
				context &&
				context !== source &&
				!(context.get === source.has && (!context.link || context.link === source.link))
			) {
				context = context.back;
			}
			if (!context) {
				return msg.get || field; // from a chain that is not above this one, such as an item of a map
			}
			return msg.$$ ? field : undefined; // without $$ it is the link itself, or a plain value
		}
		function linkMatchingChild(msg) {
			this.to.next(msg);
			const mapContext = this.as;
			const gun = msg.$;
			const dataContext = gun._;
			const put = msg.put;
			// Only map over nodes. If the data is not a node there is nothing to map. (This relies on link()
			// filtering out the chains above.)
			if (!dataContext.soul && !msg.$$) {
				return;
			}
			const filter = mapContext.lex;
			const pattern = filter && (filter['.'] || filter['#'] || filter);
			if (filter && !String.match.open(pattern) && !String.match(fieldOf(msg, mapContext.back), pattern)) {
				return;
			}
			Gun.on.link(msg, mapContext);
		}
		noop = function () {};
	})(USE, './map');

	// ============================================================
	// SECTION: set — add items to an unordered set by linking them under their soul
	// ============================================================
	USE((module) => {
		const Gun = USE('./root');
		// Nodes/links are linked as {soul: {"#": soul}}; plain objects are first put under a new uuid
		// soul and then linked; gun chains are linked by their resolved soul. Returns the item chain.
		Gun.chain.set = function (item, callback, options) {
			const gun = this;
			const root = gun.back(-1);
			callback = callback || function () {};
			options = Object.assign({}, options);
			options.item = options.item || item;
			// An existing node: store a link to it.
			let soul = ((item || '')._ || '')['#'];
			if (soul) {
				item = {};
				item['#'] = soul;
			}
			let link = Gun.valid(item);
			if (typeof link === 'string') {
				return gun.get((soul = link)).put(item, callback, options);
			}
			if (!Gun.is(item)) {
				if (Object.plain(item)) {
					item = root.get((soul = gun.back('opt.uuid')())).put(item);
				}
				return gun.get(soul || root.back('opt.uuid')(7)).put(item, callback, options);
			}
			gun.put(
				(putLink) => {
					item.get((itemSoul, unusedContext, msg) => {
						// A chain that holds a plain value has no soul.
						if (typeof itemSoul !== 'string') {
							const found = msg.put && msg.put[':'] !== undefined ? msg.put[':'] : msg.put;
							callback.call(gun, { err: Gun.log('Only a node can be linked! Not "' + found + '"!') });
							return;
						}
						link = {};
						link[itemSoul] = { '#': itemSoul };
						putLink(link);
					}, true);
				},
				callback,
				options
			);
			return item;
		};
	})(USE, './set');

	// ============================================================
	// SECTION: mesh (DAM) — peer networking: parse, dedup, route acks, batch, relay
	// ============================================================
	USE((module) => {
		const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
		let hasOwn;
		let noop;
		USE('./shim');

		// Transport-agnostic peer mesh. Transports call mesh.hi(peer) / mesh.hear(raw, peer) / mesh.bye(peer);
		// the root's 'out' events are sent via mesh.say. opt.max limits message size, opt.pack sets
		// the batch size, opt.puff the messages handled per turn and opt.gap the batching delay.
		function Mesh(root) {
			let hear;
			let stringify;
			const mesh = function () {};
			const opt = root.opt || {};
			opt.log = opt.log || console.log;
			opt.gap = opt.gap || opt.wait || 0;
			opt.max = opt.max || (opt.memory ? opt.memory * 999 * 999 : 300000000) * 0.3;
			opt.pack = opt.pack || opt.max * 0.01 * 0.01;
			opt.puff = opt.puff || 9;
			const runInTurn = scheduler.turn || setTimeout;
			const parse =
				opt.parseAsync ||
				JSON.parseAsync ||
				function (text, callback, reviver) {
					const startedAt = Date.now();
					try {
						callback(undefined, JSON.parse(text, reviver), stringify.sucks(Date.now() - startedAt));
					} catch (e) {
						callback(e);
					}
				};
			stringify =
				opt.stringifyAsync ||
				JSON.stringifyAsync ||
				function (value, callback, replacer, space) {
					const startedAt = Date.now();
					try {
						callback(
							undefined,
							JSON.stringify(value, replacer, space),
							stringify.sucks(Date.now() - startedAt)
						);
					} catch (e) {
						callback(e);
					}
				};
			stringify.sucks = function (elapsedMs) {
				if (elapsedMs > 99) {
					console.log('Warning: JSON blocking CPU detected. Add `gun/lib/yson.js` to fix.');
					stringify.sucks = noop;
				}
			};

			const dup = root.dup;
			const checkDuplicate = dup.check;
			const trackMessage = dup.track;

			// Raw input from a peer. Rejects oversized messages. A JSON array is a batch, handled
			// opt.puff messages per turn. An object or JSON object string goes to hear.one.
			hear = mesh.hear = function (raw, peer) {
				if (!raw) {
					return;
				}
				if (opt.max <= raw.length) {
					return mesh.say({ dam: '!', err: 'Message too big!' }, peer);
				}
				if (mesh === this) {
					hear.d += raw.length || 0;
					++hear.c;
				} // statistics
				const heardAt = (peer.SH = Date.now());
				const firstChar = raw[0];
				let msg;
				if (firstChar === '[') {
					parse(raw, (err, messages) => {
						if (err || !messages) {
							return mesh.say({ dam: '!', err: 'DAM JSON parse error.' }, peer);
						}
						if (console.STAT) {
							console.STAT(Date.now(), messages.length, '# on hear batch');
						}
						const messagesPerTurn = opt.puff;
						(function hearNext() {
							const turnStartedAt = Date.now();
							let index = 0;
							let message;
							while (index < messagesPerTurn && (message = messages[index++])) {
								mesh.hear(message, peer);
							}
							messages = messages.slice(index); // slicing after is faster than shifting during.
							if (console.STAT) {
								console.STAT(turnStartedAt, Date.now() - turnStartedAt, 'hear loop');
							}
							flush(peer); // force send all synchronously batched acks.
							if (!messages.length) {
								return;
							}
							runInTurn(hearNext, 0);
						})();
					});
					raw = ''; // let the text be garbage collected
					return;
				}
				if (firstChar === '{' || ((raw['#'] || Object.plain(raw)) && (msg = raw))) {
					if (msg) {
						return hear.one(msg, peer, heardAt);
					}
					parse(raw, (err, msg) => {
						if (err || !msg) {
							return mesh.say({ dam: '!', err: 'DAM JSON parse error.' }, peer);
						}
						hear.one(msg, peer, heardAt);
					});
				}
			};
			// Names an answer to `requestId`, to recognize the same data when it comes again. The hash alone has only
			// 32 bits: of the 11,000 parts of a node with 100,000 fields, two have the same hash in 1 of 70 reads,
			// and one of them would be dropped. So this also says which fields are in it.
			function answerId(requestId, msg) {
				const name = requestId + msg['##'];
				const put = msg.put;
				if (!put || typeof put !== 'object') {
					return name;
				}
				const souls = Object.keys(put);
				const soul = first(souls);
				const node = put[soul];
				const keys = node && typeof node === 'object' ? Object.keys(node) : [];
				return [name, souls.length, shorten(soul), keys.length, shorten(first(keys))].join('|');
			}
			// The first name in sorted order: storage and memory may list the same fields in another order.
			function first(names) {
				let lowest;
				for (const name of names) {
					if (name !== '_' && (lowest === undefined || name < lowest)) {
						lowest = name;
					}
				}
				return lowest || '';
			}
			function shorten(name) {
				return name.length > 99 ? name.length + ':' + String.hash(name) : name;
			}
			// Older peers know an answer by request and hash only, and drop another part that has the same hash.
			// So when we sent that hash for other data already, this one gets another hash.
			function distinctHash(requestId, hash, answer) {
				let distinct = hash;
				for (let i = 0; i < 9; i++) {
					const name = requestId + '##' + distinct;
					const sent = dup.s[name];
					if (!sent || sent.answer === answer) {
						dup.track(name).answer = answer;
						return distinct;
					}
					distinct = String.hash(answer + '|' + i) || 1;
				}
				return hash;
			}
			// Handle one message: assign or keep its id, drop duplicates (also by ack+hash), record the
			// peer it came from (msg._.via) and the peers it was already sent to ('><'). DAM control
			// messages (msg.dam) go to mesh.hear[dam] handlers; everything else goes to root 'in'.
			// Note that `startedAt` is only used for debug statistics.
			hear.one = function (msg, peer, startedAt) {
				let id;
				let ackHash;
				let debug;
				if (msg.DBG) {
					msg.DBG = debug = { DBG: msg.DBG };
				}
				if (debug) {
					debug.h = startedAt;
				}
				if (debug) {
					debug.hp = Date.now();
				}
				id = msg['#'];
				if (typeof id !== 'string' || !id || !hasOwn.call(msg, '#')) {
					id = msg['#'] = String.random(9);
				}
				if (msg['@'] !== undefined && typeof msg['@'] !== 'string' && hasOwn.call(msg, '@')) {
					delete msg['@'];
				}
				let field = checkDuplicate(id);
				if (field) {
					// Heard before, from another peer. Routing may still want to know that this peer sent it too.
					if (mesh.again) {
						mesh.again(msg, peer);
					}
					return;
				}
				const hash = msg['##'];
				// When C and D both reply to B with the same data their message ids differ, but the hash is
				// the same, so B can drop the second. Also skip a GET whose sender already has this data.
				if (hash && (field = msg['@'] || (msg.get && id)) && dup.check((ackHash = answerId(field, msg)))) {
					return;
				}
				(msg._ = function () {}).via = mesh.leap = peer;
				// Peers it was already sent to.
				field = msg['><'];
				if (typeof field === 'string' && field && hasOwn.call(msg, '><')) {
					// Up to 9 names; the sender lists 7 at most. (Cutting the text at 99 characters, as before, lost
					// most of a list of urls, and the peers in it got the message a second time.)
					field
						.slice(0, 2048)
						.split(',', 9)
						.forEach(
							function (peerId) {
								this[peerId] = 1;
							},
							(msg._.yo = Object.create(null))
						);
				}
				// DAM control message: handled here, never passed on.
				field = msg.dam;
				if (field && hasOwn.call(msg, 'dam')) {
					(trackMessage(id) || {}).via = peer;
					if (
						typeof field === 'string' &&
						typeof (field = mesh.hear[field]) === 'function' &&
						hasOwn.call(mesh.hear, msg.dam)
					) {
						field(msg, peer, root);
					}
					return;
				}
				field = msg.ok;
				if (field) {
					msg._.near = field['/'];
				}
				startedAt = Date.now();
				if (debug) {
					debug.is = startedAt;
				}
				peer.SI = id;
				trackMessage.ed = function (trackedId) {
					if (id !== trackedId) {
						return;
					}
					trackMessage.ed = 0;
					trackedId = dup.s[id];
					if (!trackedId) {
						return;
					}
					trackedId.via = peer;
					if (msg.get) {
						trackedId.it = msg;
					}
				};
				root.on('in', (mesh.last = msg));
				if (mesh.fix && mesh.fix.hear) {
					mesh.fix.hear(msg, peer);
				}
				if (debug) {
					debug.hd = Date.now();
				}
				if (console.STAT) {
					console.STAT(startedAt, Date.now() - startedAt, msg.get ? 'msg get' : msg.put ? 'msg put' : 'msg');
				}
				trackMessage(id); // in case the 'in' handlers did not track it
				if (ackHash) {
					trackMessage(ackHash);
				}
				mesh.leap = mesh.last = null; // WARNING: mesh.leap could be buggy.
			};
			hear.c = hear.d = 0;

			(function () {
				let isBroadcasting;
				let lostAckCount = 0;

				// Hash the message's data (keys sorted, 32KB per turn), store it as '##' and then send the message.
				mesh.hash = function (msg, peer) {
					let fullText;
					let remaining;
					let hashSoFar;
					const startedAt = Date.now();
					stringify(
						msg.put,
						function hashChunk(err, text) {
							if (err) {
								opt.log('DAM JSON stringify error', err);
								return;
							}
							const chunk = (remaining || (remaining = fullText = text || '')).slice(0, 32768); // 32KB
							hashSoFar = String.hash(chunk, hashSoFar);
							remaining = remaining.slice(32768);
							if (remaining) {
								runInTurn(hashChunk, 0);
								return;
							}
							if (console.STAT) {
								console.STAT(startedAt, Date.now() - startedAt, 'say json+hash');
							}
							msg._.$put = fullText;
							msg['##'] = hashSoFar || 1; // 0 would count as not hashed, and never be sent
							mesh.say(msg, peer);
							delete msg._.$put;
						},
						sortKeys
					);
				};
				function sortKeys(key, value) {
					let sorted;
					if (!value || typeof value !== 'object' || Array.isArray(value)) {
						return value;
					}
					Object.keys(value)
						.sort()
						.forEach(copyKey, { to: (sorted = Object.create(null)), on: value });
					return sorted;
				}
				function copyKey(key) {
					this.to[key] = this.on[key];
				}

				// Send a message. Acks carrying data are hashed first (mesh.hash). Acks go back to the peer the
				// request came from (via dup); lost acks are dropped. Serializes once (meta.raw). With no peer,
				// it broadcasts to all opt.peers 9 per turn. It skips a peer that just got it, sent it, or is
				// listed in '><'. Sends the first message straight away, then batches until flush.
				mesh.say = function (msg, peer) {
					let scratch;
					// When called as a listener of root 'out', pass the message on first.
					const nextListener = (this || '').to;
					if (nextListener && nextListener.next) {
						nextListener.next(msg);
					}
					if (!msg) {
						return false;
					}
					let id;
					const ack = msg['@'];
					const meta = msg._ || (msg._ = function () {});
					const debug = msg.DBG;
					let startedAt = Date.now();
					meta.y = meta.y || startedAt;
					if (!peer) {
						if (debug) {
							debug.y = startedAt;
						}
					}
					id = msg['#'];
					if (!id) {
						id = msg['#'] = String.random(9);
					}
					if (!isBroadcasting) {
						const tracked = trackMessage(id);
						if (!meta.via && tracked && mesh.fix && mesh.fix.say) {
							mesh.fix.say(id, msg, tracked, ack);
						}
					}
					// Only answers are hashed, not broadcasts.
					const hash = msg['##'];
					if (!hash && msg.put !== undefined && !meta.via && ack) {
						mesh.hash(msg, peer);
						return;
					}
					// An ack goes back to the peer that asked. WARNING: the mesh.leap fallback could be buggy.
					if (!peer && ack) {
						const asked = dup.s[ack] || '';
						peer = asked.via || ((asked.it || '')._ || '').via;
						if (!peer && ack === (mesh.last || '')['#']) {
							peer = mesh.leap;
						}
					}
					if (!peer && ack) {
						// Still no peer, so the route back got lost.
						// We asked this ourselves: nothing to send.
						if (dup.s[ack]) {
							return;
						}
						if (console.STAT) {
							console.STAT(Date.now(), ++lostAckCount, 'total no peer to ack to');
						}
						return false;
						// Sending it to all peers would waste bandwidth. Dropping it makes the sender ask again. (Strictly
						// speaking that is wrong for a mesh.)
					}
					// Our "not found" is useless if a relay already had data.
					if (ack && !msg.put && !hash && ((dup.s[ack] || '').it || '')['##']) {
						return false;
					}
					if (!peer && mesh.way) {
						return mesh.way(msg);
					}
					if (debug) {
						debug.yh = Date.now();
					}
					const raw = meta.raw;
					if (!raw) {
						mesh.raw(msg, peer);
						return;
					}
					if (debug) {
						debug.yr = Date.now();
					}
					if (!peer || !peer.id) {
						if (!Object.plain(peer || opt.peers)) {
							return false;
						}
						startedAt = Date.now();
						const allPeers = opt.peers;
						let peerKeys = Object.keys(peer || opt.peers || {});
						if (console.STAT) {
							console.STAT(startedAt, Date.now() - startedAt, 'peer keys');
						}
						(function sayNext() {
							const turnStartedAt = Date.now();
							isBroadcasting = 1;
							const previousRaw = meta.raw;
							meta.raw = raw; // PERF: reuse the serialized text for every peer
							let index = 0;
							let target;
							while (index < 9 && (target = (peerKeys || '')[index++])) {
								target = allPeers[target] || (peer || '')[target];
								if (!target) {
									continue;
								}
								mesh.say(msg, target);
							}
							meta.raw = previousRaw;
							isBroadcasting = 0;
							peerKeys = peerKeys.slice(index); // slicing after is faster than shifting during.
							if (console.STAT) {
								console.STAT(turnStartedAt, Date.now() - turnStartedAt, 'say loop');
							}
							if (!peerKeys.length) {
								return;
							}
							runInTurn(sayNext, 0);
							if (ack) {
								trackMessage(ack);
							} // keep the route back alive
						})();
						return;
					}
					// From here on there is one peer to send to.
					if (!peer.wire && mesh.wire) {
						mesh.wire(peer);
					}
					// just sent to this peer
					if (id === peer.last) {
						return;
					}
					peer.last = id;
					// never send a message back to where it came from
					if (peer === meta.via) {
						return false;
					}
					scratch = meta.yo;
					if (scratch && (scratch[peer.url] || scratch[peer.pid] || scratch[peer.id])) {
						return false;
					}
					if (console.STAT) {
						console.STAT(startedAt, ((debug || meta).yp = Date.now()) - (meta.y || startedAt), 'say prep');
					}
					if (!isBroadcasting && ack) {
						trackMessage(ack);
					} // a long streamed reply must keep its request alive
					if (peer.batch) {
						peer.tail = (scratch = peer.tail || 0) + raw.length;
						if (peer.tail <= opt.pack) {
							peer.batch += (scratch ? ',' : '') + raw;
							return;
						}
						flush(peer);
					}
					peer.batch = '['; // marks the batch as open
					const batchedAt = Date.now();
					setTimeout(() => {
						if (console.STAT) {
							console.STAT(batchedAt, Date.now() - batchedAt, '0ms TO');
						}
						flush(peer);
					}, opt.gap); // the first message goes out at once, only those right after it wait
					send(raw, peer);
					if (console.STAT && ack === peer.SI) {
						console.STAT(startedAt, Date.now() - peer.SH, 'say ack');
					}
				};
				mesh.say.c = mesh.say.d = 0;
				// WARNING: the text of a very large message once caused an out-of-memory crash here.
				// Serialize msg to JSON (cached in meta.raw), then call say again. Drops duplicate acks by hash,
				// adds a '><' list of up to 7 peers for broadcasts and lowers the ok['@'] hop count.
				// If the put was already stringified it is spliced in rather than encoded again.
				mesh.raw = function (msg, peer) {
					let scratch;
					if (!msg) {
						return '';
					}
					const meta = msg._ || {};
					scratch = meta.raw;
					if (scratch) {
						return scratch;
					}
					if (typeof msg === 'string') {
						return msg;
					}
					const hash = msg['##'];
					const ack = msg['@'];
					if (hash && ack) {
						// Memory and storage may both answer the same request: drop the duplicate. Not for messages
						// from other peers, because those were already tracked when they were heard.
						const answer = answerId(ack, msg);
						if (!meta.via && checkDuplicate(answer)) {
							return false;
						}
						const asked = dup.s[ack] || '';
						scratch = asked.it;
						if (scratch) {
							// The asker already has this exact data.
							if (hash === scratch['##'] && (!asked.first || asked.first === answer)) {
								return false;
							}
							// Tell later repliers what was already answered. NOTE: only works for the first chunk of a
							// streamed reply; later chunks are still sent and deduplicated by the receiver.
							if (!scratch['##']) {
								scratch['##'] = hash;
								asked.first = answer;
							}
						}
						msg['##'] = distinctHash(ack, hash, answer);
					}
					// Name the peers that get this message now, so that they do not send it to each other. Only
					// those: one that is offline, or that routing (mesh.way) left out, still has to get it from them.
					const receivers = peer && peer.id ? undefined : peer || opt.peers;
					if (receivers && !msg.dam && !msg['@']) {
						const names = [];
						for (const key in receivers) {
							const receiver = opt.peers[key] || receivers[key];
							if (receiver && receiver.met) {
								names.push(receiver.url || receiver.pid || receiver.id);
							}
							if (names.length > 6) {
								break;
							}
						}
						if (names.length > 1) {
							msg['><'] = names.join();
						}
					}
					if (msg.put && (scratch = msg.ok)) {
						msg.ok = {
							'@': (scratch['@'] || 1) - 1,
							'/': scratch['/'] == msg._.near ? mesh.near : scratch['/']
						};
					}
					const putText = meta.$put;
					if (putText) {
						scratch = Object.create(null);
						Object.keys(msg).forEach((key) => {
							if (key !== 'put') {
								scratch[key] = msg[key];
							}
						});
						stringify(scratch, (err, raw) => {
							if (err) {
								opt.log('DAM JSON stringify error', err);
								return;
							}
							const startedAt = Date.now();
							onSerialized(
								undefined,
								(raw =
									raw === '{}' ? '{"put":' + putText + '}' : raw.slice(0, -1) + ',"put":' + putText + '}')
							);
							if (console.STAT) {
								console.STAT(startedAt, Date.now() - startedAt, 'say slice');
							}
						});
						return;
					}
					stringify(msg, onSerialized);
					function onSerialized(err, raw) {
						if (err) {
							opt.log('DAM JSON stringify error', err);
							return;
						}
						meta.raw = raw;
						mesh.say(msg, peer);
					}
				};
			})();

			// Send any batched messages for this peer as one JSON array.
			function flush(peer) {
				let batch = peer.batch;
				const isText = typeof batch === 'string';
				if (isText) {
					batch += ']';
				}
				peer.batch = peer.tail = null;
				if (!batch) {
					return;
				}
				if (isText ? batch.length < 3 : !batch.length) {
					return;
				}
				if (!isText) {
					try {
						batch = batch.length === 1 ? batch[0] : JSON.stringify(batch);
					} catch (e) {
						return opt.log('DAM JSON stringify error', e);
					}
				}
				if (!batch) {
					return;
				}
				send(batch, peer);
			}
			// Hand the text to the transport, or queue it until the peer is connected.
			function send(raw, peer) {
				try {
					const wire = peer.wire;
					if (peer.say) {
						peer.say(raw);
					} else if (wire.send) {
						wire.send(raw);
					}
					mesh.say.d += raw.length || 0;
					++mesh.say.c; // statistics
				} catch (e) {
					// Not connected: keep it for mesh.hi(). A peer that never comes back must not fill the memory,
					// so the oldest messages go first. lib/resync.js sends writes again that were lost this way.
					const queue = peer.queue || (peer.queue = []);
					queue.push(raw);
					if (queue.length > (opt.queue || 9999)) {
						queue.shift();
					}
				}
			}

			mesh.near = 0;
			// Peer connected (or opening): register it in opt.peers, do the DAM '?' pid handshake for
			// peers without an id, emit root 'hi' on first connect and send any queued messages.
			mesh.hi = function (peer) {
				const wire = peer.wire;
				let pending;
				if (!wire) {
					mesh.wire((peer.length && { url: peer, id: peer }) || peer);
					return;
				}
				if (peer.url && mesh.fix && mesh.fix.up) {
					mesh.fix.up();
				}
				if (peer.id) {
					opt.peers[peer.url || peer.id] = peer;
				} else {
					pending = peer.id = peer.id || peer.url || String.random(9);
					mesh.say({ dam: '?', pid: root.opt.pid }, (opt.peers[pending] = peer));
					delete dup.s[peer.last]; // see https://gun.eco/docs/DAM#self
				}
				if (!peer.met) {
					mesh.near++;
					peer.met = Date.now();
					root.on('hi', peer);
				}
				// Send what was queued while the peer was offline.
				pending = peer.queue;
				peer.queue = [];
				scheduler.each(
					pending || [],
					(msg) => {
						send(msg, peer);
					},
					0,
					9
				);
			};
			// Peer disconnected.
			mesh.bye = function (peer) {
				const metAt = peer.met;
				delete peer.met;
				if (metAt) {
					--mesh.near;
					// Running average of how long peers stay connected, for lib/stats.js.
					const connectedMs = Date.now() - metAt;
					mesh.bye.time = ((mesh.bye.time || connectedMs) + connectedMs) / 2;
				}
				root.on('bye', peer);
			};
			// Built-in DAM control handlers: '!' logs a remote error, '?' exchanges peer ids (pid),
			// 'mob' asks us to move to another relay (a relay itself ignores it, see lib/axe.js).
			mesh.hear['!'] = function (msg) {
				opt.log('Error:', msg.err);
			};
			mesh.hear['?'] = function (msg, peer) {
				if (msg.pid) {
					if (!peer.pid) {
						peer.pid = msg.pid;
					}
					if (msg['@']) {
						return;
					}
				}
				mesh.say({ dam: '?', pid: opt.pid, '@': msg['#'] }, peer);
				delete dup.s[peer.last]; // see https://gun.eco/docs/DAM#self
			};
			// A relay that is full tells us which other relays to use, and closes our connection.
			// Only a relay that we dialed can send us on. We leave it for good, or we would come back to it at
			// once; when the new relay cannot be reached, we return to it.
			const MOB_MEMORY = 1000 * 60;
			const movedFrom = Object.create(null); // url -> time that it sent us on, or could not be reached
			mesh.hear.mob = function (msg, peer) {
				if (!peer.url || !Object.plain(msg.peers) || opt.peers[peer.url] !== peer) {
					return;
				}
				const now = Date.now();
				movedFrom[peer.url] = now;
				const choices = Object.keys(msg.peers)
					.slice(0, 99)
					.filter(
						(url) =>
							/^(https?|wss?):\/\/[^\s/]+/i.test(url) &&
							url.length < 2048 &&
							!hasOwn.call(opt.peers, url) &&
							!(now - movedFrom[url] < MOB_MEMORY) &&
							!(opt.fence && opt.fence({ url }))
					);
				const chosenUrl = choices[(Math.random() * choices.length) >> 0];
				if (!chosenUrl) {
					// Every relay that we know of is full. Ask this one again, less and less often.
					peer.wait = Math.min((peer.wait || 999) * 2, MOB_MEMORY);
					peer.waitSince = now;
					return;
				}
				const backUrl = peer.url;
				peer.moved = chosenUrl; // gun/axe.js: do not look for another relay
				delete opt.peers[backUrl];
				mesh.bye(peer);
				const chosen = (opt.peers[chosenUrl] = { id: chosenUrl, url: chosenUrl });
				mesh.hi(chosen);
				setTimeout(() => {
					if (chosen.met || opt.peers[chosenUrl] !== chosen) {
						return;
					}
					// The new relay does not answer: return, and ask for another one.
					movedFrom[chosenUrl] = Date.now();
					delete opt.peers[chosenUrl];
					mesh.bye(chosen);
					if (!hasOwn.call(opt.peers, backUrl)) {
						mesh.hi({ id: backUrl, url: backUrl });
					}
				}, opt.lack || 9000);
			};

			root.on('create', function (createdRoot) {
				createdRoot.opt.pid = createdRoot.opt.pid || String.random(9);
				this.to.next(createdRoot);
				mesh.say.savesNothing = true; // without peers
				createdRoot.on('out', mesh.say);
			});

			root.on('bye', function (peer, wire) {
				peer = opt.peers[peer.id || peer] || peer;
				this.to.next(peer);
				if (peer.bye) {
					peer.bye();
				} else {
					wire = peer.wire;
					if (wire && wire.close) {
						wire.close();
					}
				}
				if (!peer.url) {
					delete opt.peers[peer.id];
				}
				peer.wire = null;
			});

			const recentlyLeft = {};
			root.on('bye', function (peer, value) {
				this.to.next(peer);
				value = console.STAT;
				if (value) {
					value.peers = mesh.near;
				}
				value = peer.url;
				if (!value) {
					return;
				}
				recentlyLeft[value] = true;
				setTimeout(() => {
					delete recentlyLeft[value];
				}, opt.lack || 9000);
			});
			// On a new connection, re-send GETs for every live subscription (root.next) so the new peer
			// streams back current data (skipped when opt.super, i.e. relay servers).
			root.on('hi', function (peer, stats) {
				this.to.next(peer);
				stats = console.STAT;
				if (stats) {
					stats.peers = mesh.near;
				}
				if (mesh.fix && mesh.fix.sync) {
					mesh.fix.sync(peer);
				}
				// A relay does not ask the clients that connect to it.
				if (opt.super && !peer.url) {
					return;
				}
				const souls = Object.keys(root.next || '');
				if (souls.length > 9999 && !console.SUBS) {
					console.log(
						(console.SUBS =
							'Warning: You have more than 10K live GETs, which might use more bandwidth than your screen can show - consider `.off()`.')
					);
				}
				scheduler.each(souls, (soul) => {
					const node = root.next[soul];
					if ((node.ask || '')['']) {
						mesh.say({ get: { '#': soul } }, peer);
						return;
					}
					scheduler.each(Object.keys(node.ask || ''), (key) => {
						if (!key) {
							return;
						}
						mesh.say({ get: { '#': soul, '.': key } }, peer);
					});
				});
			});

			return mesh;
		}
		hasOwn = Object.prototype.hasOwnProperty;
		noop = function () {};

		try {
			module.exports = Mesh;
		} catch (e) {}
	})(USE, './mesh');

	// ============================================================
	// SECTION: websocket — default WebSocket client transport, reconnect logic, mesh.fix resync
	// ============================================================
	USE((module) => {
		const Gun = USE('./root');
		Gun.Mesh = USE('./mesh');

		Gun.on('opt', function (root) {
			let doc;
			let RETRY_MS;
			let previousWire;
			let opt;
			this.to.next(root);
			opt = root.opt;
			if (root.once) {
				// Peers added later: connect to them now.
				Object.keys(opt.peers || '').forEach((id) => {
					const peer = opt.peers[id];
					if (opt.mesh && opt.mesh.wire && peer && peer.url && !peer.wire && !peer.defer) {
						opt.mesh.wire(peer);
					}
				});
				return;
			}
			if (opt.WebSocket === false) {
				return;
			}

			const env = Gun.window || {};
			const WebSocketClass = opt.WebSocket || env.WebSocket || env.webkitWebSocket || env.mozWebSocket;
			if (!WebSocketClass) {
				return;
			}
			opt.WebSocket = WebSocketClass;

			const mesh = (opt.mesh = opt.mesh || Gun.Mesh(root));
			// mesh.fix(soul, key, state, value, peer): called from ham() when a peer replies with an older
			// state. It pushes our newer value back to that peer, once per connection (it can come back without its
			// data), field and state.
			// fix.say remembers outgoing GETs; fix.hear pushes our in-memory node when a peer replies
			// not-found to one.
			mesh.fix =
				mesh.fix ||
				function (soul, key, state, value, peer, ackedId) {
					if (
						!peer ||
						!peer.url ||
						value === undefined ||
						typeof state !== 'number' ||
						(ackedId && !root.dup.s[ackedId])
					) {
						return;
					}
					const fixId = ['h', peer.id || peer.url, peer.met, soul, key, state].join('|');
					if (root.dup.check(fixId)) {
						return;
					}
					root.dup.track(fixId);
					const graph = Object.create(null);
					graph[soul] = Gun.state.ify({}, key, state, value, soul);
					mesh.say({ put: graph }, peer);
				};
			mesh.fix.say =
				mesh.fix.say ||
				function (id, msg, tracked) {
					if (msg.get && typeof msg.get['#'] === 'string') {
						tracked.ask = msg.get;
					}
				};
			mesh.fix.hear =
				mesh.fix.hear ||
				function (msg, peer) {
					let node;
					let soul;
					const ackedId = msg['@'];
					let query;
					if (
						!ackedId ||
						!peer ||
						!peer.url ||
						msg.put !== undefined ||
						msg.err ||
						msg.ok !== undefined ||
						!(query = (root.dup.s[ackedId] || '').ask) ||
						!(node = root.graph && root.graph[(soul = query['#'])])
					) {
						return;
					}
					const key = query['.'];
					if (typeof key === 'string') {
						return mesh.fix(soul, key, Gun.state.is(node, key), node[key], peer, ackedId);
					}
					Object.keys(node).forEach((field) => {
						if (field !== '_') {
							mesh.fix(soul, field, Gun.state.is(node, field), node[field], peer, ackedId);
						}
					});
				};

			previousWire = mesh.wire || opt.wire;
			mesh.wire = opt.wire = open;
			// Open a WebSocket to peer.url (http->ws) and connect it to mesh.hi/hear/bye. On close or error,
			// reconnect() retries every ~2s and counts down peer.retry. wake() reconnects when the page
			// becomes visible, gains focus, comes back online or is restored from the back/forward cache, and
			// checks that a socket that looks open still answers.
			function open(peer) {
				try {
					if (!peer || !peer.url) {
						return previousWire && previousWire(peer);
					}
					clearTimeout(peer.defer); // a retry that is still planned would open a second socket
					const url = peer.url.replace(/^http/, 'ws');
					const wire = (peer.wire = new opt.WebSocket(url));
					wire.onclose = function () {
						clearTimeout(peer.ping); // no answer is expected from a closed socket, see wake()
						wire.onclose = wire.onerror = wire.onopen = wire.onmessage = null;
						if (peer.wire === wire) {
							peer.wire = null;
						}
						reconnect(peer);
						opt.mesh.bye(peer);
					};
					wire.onerror = function () {
						reconnect(peer);
					};
					wire.onopen = function () {
						clearTimeout(peer.ping); // a check of the socket before this one must not close this one
						delete peer.retry;
						opt.mesh.hi(peer);
					};
					wire.onmessage = function (msg) {
						clearTimeout(peer.ping); // it is alive, see wake()
						if (!msg) {
							return;
						}
						opt.mesh.hear(msg.data || msg, peer);
					};
					return wire;
				} catch (e) {
					opt.mesh.bye(peer);
				}
			}

			// Opening a socket takes a while, so start right away instead of waiting for the first message.
			setTimeout(() => {
				if (!opt.super) {
					root.on('out', { dam: 'hi' });
				}
			}, 1);

			RETRY_MS = 2 * 999;
			function reconnect(peer) {
				clearTimeout(peer.defer);
				if (!opt.peers[peer.url]) {
					return;
				}
				if (doc && peer.retry <= 0) {
					return;
				}
				const now = Date.now();
				const isRepeated = now - peer.tried < RETRY_MS * 4;
				peer.tried = now;
				peer.retry = (peer.retry || opt.retry + 1 || 60) - (isRepeated ? 1 : 0);
				// peer.wait: a full relay asked us to come back later (mesh.hear.mob). Forgotten once it has let us stay.
				if (peer.wait && now - peer.waitSince > peer.wait + RETRY_MS * 4) {
					delete peer.wait;
				}
				peer.defer = setTimeout(
					function retry() {
						if (doc && peer.retry <= 0) {
							return;
						}
						if (doc && doc.hidden) {
							return (peer.defer = setTimeout(retry, RETRY_MS));
						}
						open(peer);
					},
					Math.max(peer.wait || 0, RETRY_MS)
				);
			}
			doc = 'undefined' !== typeof document && document;
			function wake(event) {
				if (doc && doc.hidden) {
					return;
				}
				Object.keys(opt.peers || '').forEach((id) => {
					const peer = opt.peers[id];
					const wire = peer && peer.wire;
					if (!peer || !peer.url) {
						return;
					}
					if (event && event.persisted && wire) {
						wire.onclose = wire.onerror = wire.onopen = wire.onmessage = null;
						clearTimeout(peer.ping);
						try {
							wire.close();
						} catch (e) {
							// A socket that the browser froze may refuse; a new one is opened below.
						}
						opt.mesh.bye(peer);
					} else if (wire && wire.readyState < 2) {
						// A socket can look open while the browser has dropped it (Safari, after the page was in the
						// background). Ask the peer for an answer. When none comes, close the socket and connect
						// again, without waiting for the browser to report the close.
						if (wire.readyState === 1) {
							clearTimeout(peer.ping);
							peer.ping = setTimeout(() => {
								if (peer.wire !== wire) {
									return;
								}
								const closed = wire.onclose;
								try {
									wire.close();
								} catch (e) {
									// The socket is gone already.
								}
								if (wire.onclose === closed && closed) {
									closed();
								}
							}, RETRY_MS);
							try {
								opt.mesh.say({ dam: '?', pid: root.opt.pid }, peer);
							} catch (e) {
								// It cannot even be asked: the timer above replaces it.
							}
						}
						return;
					}
					delete peer.retry;
					clearTimeout(peer.defer);
					open(peer);
				});
			}
			if (doc && doc.addEventListener) {
				doc.addEventListener('visibilitychange', wake);
			}
			if (env && env.addEventListener) {
				env.addEventListener('focus', wake);
				env.addEventListener('online', wake);
				env.addEventListener('pageshow', wake);
			}
		});
	})(USE, './websocket');

	// ============================================================
	// SECTION: localStorage — default browser persistence adapter
	// ============================================================
	USE((module) => {
		const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
		const Gun = USE('./root');

		const EMPTY = Object.create(null);
		const diskCache = Object.create(null); // prefix -> the graph in localStorage, for all instances of this page
		const diskTexts = Object.create(null); // prefix -> the text of it that this page last read or wrote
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

		// Another tab has written `text`, the whole graph as it knows it. Take over the fields that are newer
		// there, by the rules of ham() in root: the higher state, or the larger value for the same state.
		// Returns the nodes with those fields.
		function mergeText(disk, text) {
			const newer = Object.create(null);
			let graph;
			try {
				graph = JSON.parse(text);
			} catch (e) {
				return newer; // damaged: it is replaced by the next write
			}
			Object.keys(graph || '').forEach((soul) => {
				const theirs = graph[soul];
				if (!Object.plain(theirs)) {
					return;
				}
				Object.keys(theirs).forEach((key) => {
					const state = Gun.state.is(theirs, key);
					if (key === '_' || !(state > -Infinity)) {
						return;
					}
					const ours = disk[soul];
					const isKnown = Object.has(ours, key);
					const ourState = isKnown ? Gun.state.is(ours, key) : -Infinity;
					if (
						state > ourState ||
						(state === ourState && JSON.stringify(theirs[key]) > JSON.stringify(ours[key]))
					) {
						disk[soul] = Gun.state.ify(ours, key, state, theirs[key], soul);
						newer[soul] = Gun.state.ify(newer[soul], key, state, theirs[key], soul);
					}
				});
			});
			return newer;
		}

		// Loads the whole store from localStorage[opt.prefix] into `disk`. 'get' replies from disk via
		// Gun.on.get.ack. 'put' merges fields into disk (only for souls in root.next, i.e. in use) and
		// writes the store after a delay that grows with its size. Its acks use ok: 0 because
		// localStorage is not reliable. Writes stop with an error ack near the ~5MB limit.
		// Tabs share the store: what another one wrote is merged before we write or, after a 'storage' event,
		// read. To see changes as they happen, tabs have to be peers.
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
			let isOutdated;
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
					diskTexts[opt.prefix] = size;
				}
				disk = scratch;
			} catch (e) {
				disk = diskCache[opt.prefix] = Object.create(null);
				diskTexts[opt.prefix] = size;
			}
			size = (size || '').length;

			// Merge what another tab wrote since we last read or wrote. Returns true if there was anything.
			function catchUp() {
				isOutdated = false;
				let text;
				try {
					text = store.getItem(opt.prefix);
				} catch (e) {
					return; // no access: writing fails too, and flush() reports that
				}
				if (text && typeof text === 'string' && text !== diskTexts[opt.prefix]) {
					diskTexts[opt.prefix] = text;
					const newer = mergeText(disk, text);
					Object.keys(newer).forEach((soul) => {
						if (!root.graph[soul]) {
							delete newer[soul]; // not in use here
						}
					});
					if (!Object.empty(newer)) {
						// Update memory, as with a late answer. Not now: during a read, listeners do not hear of it.
						setTimeout(() => root.on('in', { '@': String.random(9), put: newer, $: root.$ }), 0);
					}
					return true;
				}
			}
			if (Gun.window && Gun.window.addEventListener) {
				Gun.window.addEventListener('storage', (event) => {
					if (event.key === opt.prefix) {
						isOutdated = true;
					}
				});
			}

			root.on('get', function (msg) {
				this.to.next(msg);
				if (isOutdated) {
					catchUp();
				}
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
				// number of acks near what was asked for.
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
				save(ackIds, 3);
			}
			function save(ackIds, attempts) {
				catchUp();
				let isLater = false;
				stringify(disk, (err, text) => {
					// lib/yson.js takes a while, and another tab can write meanwhile.
					if (isLater && attempts > 1 && catchUp()) {
						save(ackIds, attempts - 1);
						return;
					}
					try {
						if (!err) {
							store.setItem(opt.prefix, text);
							diskTexts[opt.prefix] = text;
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
				isLater = true;
			}
		});
	})(USE, './localStorage');
})();

// ============================================================
// SECTION: deprecated shims — module-local Type.fn/bi/num/text/list/obj/val/graph + Node/Val helpers (each warns via DEP)
// ============================================================
// TEMPORARY, for old internal compatibility only: all of this is deprecated and will be removed.
// It only runs in browsers, where `Gun` is a global.
(function () {
	let objEmpty;
	let META_KEY;
	let objCopy;
	let objDelete;
	let textRandom;
	let SOUL_KEY;
	let objPut;
	let LINK_KEY;
	let isNumber;
	let isBoolean;
	let isText;
	let objHas;
	let isObject;
	let objMap;
	let isList;

	try {
		if (typeof Gun === 'undefined') {
			return;
		}
	} catch (error) {
		return; // `const Gun = require('gun')` in a REPL: the name exists but has no value yet
	}
	const warnDeprecated = function (name) {
		console.warn('Warning! Deprecated internal utility will break in next version:', name);
	};
	const Type = Gun;
	Type.fn = Type.fn || {
		is: function (value) {
			warnDeprecated('fn');
			return !!value && typeof value === 'function';
		}
	};
	Type.bi = Type.bi || {
		is: function (value) {
			warnDeprecated('bi');
			return value instanceof Boolean || typeof value === 'boolean';
		}
	};
	Type.num = Type.num || {
		is: function (value) {
			warnDeprecated('num');
			return (
				!isList(value) && (value - parseFloat(value) + 1 >= 0 || Infinity === value || -Infinity === value)
			);
		}
	};
	Type.text = Type.text || {
		is: function (value) {
			warnDeprecated('text');
			return typeof value === 'string';
		}
	};
	Type.text.ify =
		Type.text.ify ||
		function (value) {
			warnDeprecated('text.ify');
			if (Type.text.is(value)) {
				return value;
			}
			if (typeof JSON !== 'undefined') {
				return JSON.stringify(value);
			}
			return value && value.toString ? value.toString() : value;
		};
	Type.text.random =
		Type.text.random ||
		function (length, alphabet) {
			warnDeprecated('text.random');
			let result = '';
			length = length || 24;
			alphabet = alphabet || '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
			while (length > 0) {
				result += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
				length--;
			}
			return result;
		};
	Type.text.match =
		Type.text.match ||
		function (text, pattern) {
			warnDeprecated('text.match');
			return String.match(text, pattern);
		};
	Type.text.hash =
		Type.text.hash ||
		function (text, hash) {
			warnDeprecated('text.hash');
			if (typeof text !== 'string') {
				return;
			}
			hash = hash || 0;
			if (!text.length) {
				return hash;
			}
			for (let i = 0, length = text.length; i < length; ++i) {
				const charCode = text.charCodeAt(i);
				hash = (hash << 5) - hash + charCode;
				hash |= 0;
			}
			return hash;
		};
	Type.list = Type.list || {
		is: function (value) {
			warnDeprecated('list');
			return value instanceof Array;
		}
	};
	Type.list.slit = Type.list.slit || Array.prototype.slice;
	Type.list.sort =
		Type.list.sort ||
		function (key) {
			// returns a sort function that compares by this key
			warnDeprecated('list.sort');
			return function (left, right) {
				if (!left || !right) {
					return 0;
				}
				left = left[key];
				right = right[key];
				if (left < right) {
					return -1;
				} else if (left > right) {
					return 1;
				} else {
					return 0;
				}
			};
		};
	Type.list.map =
		Type.list.map ||
		function (list, callbackOrValue, context) {
			warnDeprecated('list.map');
			return objMap(list, callbackOrValue, context);
		};
	// Lists are 1-based here. Set to 0 for normal array indexes.
	Type.list.index = 1;
	Type.obj = Type.obj || {
		is: function (value) {
			warnDeprecated('obj');
			return value
				? (value instanceof Object && value.constructor === Object) ||
						Object.prototype.toString.call(value).match(/^\[object (\w+)\]$/)[1] === 'Object'
				: false;
		}
	};
	Type.obj.put =
		Type.obj.put ||
		function (object, key, value) {
			warnDeprecated('obj.put');
			(object || {})[key] = value;
			return object;
		};
	Type.obj.has =
		Type.obj.has ||
		function (object, key) {
			warnDeprecated('obj.has');
			return object && Object.prototype.hasOwnProperty.call(object, key);
		};
	Type.obj.del =
		Type.obj.del ||
		function (object, key) {
			warnDeprecated('obj.del');
			if (!object) {
				return;
			}
			object[key] = null;
			delete object[key];
			return object;
		};
	Type.obj.as =
		Type.obj.as ||
		function (object, key, value, unset) {
			warnDeprecated('obj.as');
			return (object[key] = object[key] || (unset === value ? {} : value));
		};
	Type.obj.ify =
		Type.obj.ify ||
		function (value) {
			warnDeprecated('obj.ify');
			if (isObject(value)) {
				return value;
			}
			try {
				value = JSON.parse(value);
			} catch (e) {
				value = {};
			}
			return value;
		};
	(function () {
		function copyIfMissing(value, key) {
			if (objHas(this, key) && this[key] !== undefined) {
				return;
			}
			this[key] = value;
		}
		Type.obj.to =
			Type.obj.to ||
			function (from, to) {
				warnDeprecated('obj.to');
				to = to || {};
				objMap(from, copyIfMissing, to);
				return to;
			};
	})();
	// JSON is the fastest way to copy, and graph data is always valid JSON.
	Type.obj.copy =
		Type.obj.copy ||
		function (object) {
			warnDeprecated('obj.copy');
			return !object ? object : JSON.parse(JSON.stringify(object));
		};
	(function () {
		function isUnignored(value, key) {
			const ignored = this.n;
			if (ignored && (key === ignored || (isObject(ignored) && objHas(ignored, key)))) {
				return;
			}
			if (key !== undefined) {
				return true;
			}
		}
		Type.obj.empty =
			Type.obj.empty ||
			function (object, ignored) {
				warnDeprecated('obj.empty');
				if (!object) {
					return true;
				}
				return !objMap(object, isUnignored, { n: ignored });
			};
	})();
	(function () {
		let map;
		function collect(key, value) {
			if (arguments.length === 2) {
				collect.r = collect.r || {};
				collect.r[key] = value;
				return;
			}
			collect.r = collect.r || [];
			collect.r.push(key);
		}
		const nativeKeys = Object.keys;
		if (!Object.keys) {
			Object.keys = function (object) {
				return map(object, (value, key, collectKey) => {
					collectKey(key);
				});
			};
		}
		Type.obj.map = map =
			Type.obj.map ||
			function (collection, callbackOrValue, context) {
				warnDeprecated('obj.map');
				let index = 0;
				let keyList;
				let isKeyed;
				const isCallback = typeof callbackOrValue === 'function';
				collect.r = undefined;
				if (nativeKeys && isObject(collection)) {
					keyList = nativeKeys(collection);
					isKeyed = true;
				}
				context = context || {};
				if (isList(collection) || keyList) {
					const count = (keyList || collection).length;
					for (; index < count; index++) {
						const listIndex = index + Type.list.index;
						if (isCallback) {
							const result = isKeyed
								? callbackOrValue.call(context, collection[keyList[index]], keyList[index], collect)
								: callbackOrValue.call(context, collection[index], listIndex, collect);
							if (result !== undefined) {
								return result;
							}
						} else if (callbackOrValue === collection[isKeyed ? keyList[index] : index]) {
							// objects are only equal to themselves
							return keyList ? keyList[index] : listIndex;
						}
					}
				} else {
					for (index in collection) {
						if (isCallback) {
							if (objHas(collection, index)) {
								const result = context
									? callbackOrValue.call(context, collection[index], index, collect)
									: callbackOrValue(collection[index], index, collect);
								if (result !== undefined) {
									return result;
								}
							}
						} else if (callbackOrValue === collection[index]) {
							// objects are only equal to themselves
							return index;
						}
					}
				}
				return isCallback ? collect.r : Type.list.index ? 0 : -1;
			};
	})();
	Type.time = Type.time || {};
	Type.time.is =
		Type.time.is ||
		function (value) {
			warnDeprecated('time');
			return value ? value instanceof Date : +new Date().getTime();
		};

	let isFunction = Type.fn.is;
	isList = Type.list.is;
	let obj = Type.obj;
	isObject = obj.is;
	objHas = obj.has;
	objMap = obj.map;

	const Val = {};
	// Valid values are null, booleans, numbers (not Infinity), text and links. See the `valid` module above.
	Val.is = function (value) {
		warnDeprecated('val.is');
		if (value === undefined) {
			return false;
		}
		// null means "deleted"
		if (value === null) {
			return true;
		}
		// JSON does not support it
		if (value === Infinity) {
			return false;
		}
		if (isText(value) || isBoolean(value) || isNumber(value)) {
			return true;
		}
		// A link returns its soul. Anything else is invalid.
		return Val.link.is(value) || false;
	};
	Val.link = Val.rel = { _: '#' };
	(function () {
		// Returns the soul if value is a link, {'#': soul}, else false.
		Val.link.is = function (value) {
			warnDeprecated('val.link.is');
			if (value && value[LINK_KEY] && !value._ && isObject(value)) {
				const found = {};
				objMap(value, checkLinkField, found);
				if (found.id) {
					return found.id;
				}
			}
			return false;
		};
		// Accept exactly one field: '#' with a text value.
		function checkLinkField(value, key) {
			const found = this;
			// A second field: not a link.
			if (found.id) {
				return (found.id = false);
			}
			if (key == LINK_KEY && isText(value)) {
				found.id = value;
			} else {
				return (found.id = false);
			}
		}
	})();
	// Turn a soul into a link.
	Val.link.ify = function (soul) {
		warnDeprecated('val.link.ify');
		return objPut({}, LINK_KEY, soul);
	};
	Type.obj.has._ = '.';
	LINK_KEY = Val.link._;
	isBoolean = Type.bi.is;
	isNumber = Type.num.is;
	isText = Type.text.is;
	obj = Type.obj;
	isObject = obj.is;
	objPut = obj.put;
	objMap = obj.map;

	Type.val = Type.val || Val;

	const Node = { _: '_' };
	// Get a node's soul.
	Node.soul = function (node, metaKey) {
		warnDeprecated('node.soul');
		return node && node._ && node._[metaKey || SOUL_KEY];
	};
	// Give a node a soul: the given one, its current one, or a random one.
	Node.soul.ify = function (node, options) {
		warnDeprecated('node.soul.ify');
		options = typeof options === 'string' ? { soul: options } : options || {};
		node = node || {};
		node._ = node._ || {};
		node._[SOUL_KEY] = options.soul || node._[SOUL_KEY] || textRandom();
		return node;
	};
	Node.soul._ = Val.link._;
	(function () {
		// Is this a valid node: has a soul and only valid values? Optionally visits each field.
		Node.is = function (node, callback, context) {
			warnDeprecated('node.is');
			if (!isObject(node)) {
				return false;
			}
			const soul = Node.soul(node);
			if (soul) {
				return !objMap(node, isInvalidField, { as: context, cb: callback, s: soul, n: node });
			}
			return false;
		};
		function isInvalidField(value, key) {
			// Returns true to stop at the first invalid field.
			if (key === Node._) {
				return;
			}
			if (!Val.is(value)) {
				return true;
			}
			if (this.cb) {
				this.cb.call(this.as, value, key, this.n, this.s);
			}
		}
	})();
	(function () {
		// Turn a flat object into a node.
		Node.ify = function (source, options, context) {
			warnDeprecated('node.ify');
			if (!options) {
				options = {};
			} else if (typeof options === 'string') {
				options = { soul: options };
			} else if (typeof options === 'function') {
				options = { map: options };
			}
			if (options.map) {
				options.node = options.map.call(context, source, undefined, options.node || {});
			}
			if ((options.node = Node.soul.ify(options.node || {}, options))) {
				objMap(source, copyField, { o: options, as: context });
			}
			return options.node; // only a valid node if the object had no nested objects
		};
		function copyField(value, key) {
			const options = this.o;
			if (options.map) {
				const mapped = options.map.call(this.as, value, '' + key, options.node);
				if (mapped === undefined) {
					objDelete(options.node, key);
				} else if (options.node) {
					options.node[key] = mapped;
				}
				return;
			}
			if (Val.is(value)) {
				options.node[key] = value;
			}
		}
	})();
	obj = Type.obj;
	isObject = obj.is;
	objDelete = obj.del;
	objMap = obj.map;
	const text = Type.text;
	textRandom = text.random;
	SOUL_KEY = Node.soul._;

	Type.node = Type.node || Node;

	const State = Type.state;
	State.lex = function () {
		warnDeprecated('state.lex');
		return State().toString(36).replace('.', '');
	};
	State.to = function (from, key, to) {
		warnDeprecated('state.to');
		let value = (from || {})[key];
		if (isObject(value)) {
			value = objCopy(value);
		}
		return State.ify(to, key, State.is(from, key), value, Node.soul(from));
	};
	(function () {
		// Creates a function for Node.ify that stamps each field with a state.
		State.map = function (callbackOrObject, stateOrObject, context) {
			let object;
			warnDeprecated('state.map');
			object = isObject((object = callbackOrObject || stateOrObject)) ? object : null;
			callbackOrObject = isFunction((callbackOrObject = callbackOrObject || stateOrObject))
				? callbackOrObject
				: null;
			if (object && !callbackOrObject) {
				stateOrObject = isNumber(stateOrObject) ? stateOrObject : State();
				object[META_KEY] = object[META_KEY] || {};
				objMap(object, stampField, { o: object, s: stateOrObject });
				return object;
			}
			context = context || (isObject(stateOrObject) ? stateOrObject : undefined);
			stateOrObject = isNumber(stateOrObject) ? stateOrObject : State();
			return function (value, key, node, options) {
				if (!callbackOrObject) {
					stampField.call({ o: node, s: stateOrObject }, value, key);
					return value;
				}
				callbackOrObject.call(context || this || {}, value, key, node, options);
				if (objHas(node, key) && node[key] === undefined) {
					return;
				}
				stampField.call({ o: node, s: stateOrObject }, value, key);
			};
		};
		function stampField(value, key) {
			if (META_KEY === key) {
				return;
			}
			State.ify(this.o, key, this.s);
		}
	})();
	obj = Type.obj;
	objHas = obj.has;
	isObject = obj.is;
	objMap = obj.map;
	objCopy = obj.copy;
	const num = Type.num;
	isNumber = num.is;
	const fn = Type.fn;
	isFunction = fn.is;
	META_KEY = Node._;

	const Graph = {};
	(function () {
		// Is every node in this graph valid? Optionally visits each node and field.
		Graph.is = function (graph, nodeCallback, fieldCallback, context) {
			warnDeprecated('graph.is');
			if (!graph || !isObject(graph) || objEmpty(graph)) {
				return false;
			}
			return !objMap(graph, isInvalidNode, { cb: nodeCallback, fn: fieldCallback, as: context });
		};
		function isInvalidNode(node, soul) {
			// Returns true to stop at the first invalid node.
			if (!node || soul !== Node.soul(node) || !Node.is(node, this.fn, this.as)) {
				return true;
			}
			if (!this.cb) {
				return;
			}
			visitFields.n = node;
			visitFields.as = this.as;
			this.cb.call(visitFields.as, node, soul, visitFields);
		}
		function visitFields(fieldCallback) {
			// Passed to the node callback, so that it can visit the fields of that node.
			if (fieldCallback) {
				Node.is(visitFields.n, fieldCallback, visitFields.as);
			}
		}
	})();
	(function () {
		// Turn nested objects into a flat graph of linked nodes.
		Graph.ify = function (source, env, context) {
			warnDeprecated('graph.ify');
			const rootItem = { path: [], obj: source };
			if (!env) {
				env = {};
			} else if (typeof env === 'string') {
				env = { soul: env };
			} else if (typeof env === 'function') {
				env = { map: env };
			}
			if (typeof context === 'string') {
				env.soul = env.soul || context;
				context = undefined;
			}
			if (env.soul) {
				rootItem.link = Val.link.ify(env.soul);
			}
			env.shell = (context || {}).shell;
			env.graph = env.graph || {};
			env.seen = env.seen || [];
			env.as = env.as || context;
			addNode(env, rootItem);
			env.root = rootItem.node;
			return env.graph;
		};
		function addNode(env, item) {
			const alreadySeen = findOrRemember(env, item);
			if (alreadySeen) {
				return alreadySeen;
			}
			item.env = env;
			item.soul = changeSoul;
			if (Node.ify(item.obj, convertField, item)) {
				item.link = item.link || Val.link.ify(Node.soul(item.node));
				if (item.obj !== env.shell) {
					env.graph[Val.link.is(item.link)] = item.node;
				}
			}
			return item;
		}
		function convertField(value, key, node) {
			const item = this;
			const env = item.env;
			let validity;
			if (Node._ === key && objHas(value, Val.link._)) {
				return node._; // the metadata is not a field: keep what is there
			}
			validity = checkValue(value, key, node, item, env);
			if (!validity) {
				return;
			}
			if (!key) {
				item.node = item.node || node || {};
				if (objHas(value, Node._) && Node.soul(value)) {
					item.node._ = objCopy(value._);
				}
				item.node = Node.soul.ify(item.node, Val.link.is(item.link));
				item.link = item.link || Val.link.ify(Node.soul(item.node));
			}
			let scratch = env.map;
			if (scratch) {
				scratch.call(env.as || {}, value, key, node, item);
				if (objHas(node, key)) {
					value = node[key];
					if (value === undefined) {
						objDelete(node, key);
						return;
					}
					validity = checkValue(value, key, node, item, env);
					if (!validity) {
						return;
					}
				}
			}
			if (!key) {
				return item.node;
			}
			if (validity === true) {
				return value;
			}
			scratch = addNode(env, { obj: value, path: item.path.concat(key) });
			if (!scratch.node) {
				return;
			}
			return scratch.link;
		}
		function changeSoul(newSoul) {
			const item = this;
			const previousSoul = Val.link.is(item.link);
			const graph = item.env.graph;
			item.link = item.link || Val.link.ify(newSoul);
			item.link[Val.link._] = newSoul;
			if (item.node && item.node[Node._]) {
				item.node[Node._][Val.link._] = newSoul;
			}
			if (objHas(graph, previousSoul)) {
				graph[newSoul] = graph[previousSoul];
				objDelete(graph, previousSoul);
			}
		}
		function checkValue(value, key, node, item, env) {
			if (Val.is(value)) {
				return true;
			}
			if (isObject(value)) {
				return 1;
			}
			const convertInvalid = env.invalid;
			if (convertInvalid) {
				value = convertInvalid.call(env.as || {}, value, key, node);
				return checkValue(value, key, node, item, env);
			}
			env.err = "Invalid value at '" + item.path.concat(key).join('.') + "'!";
			if (Type.list.is(value)) {
				env.err += ' Use `.set(item)` instead of an Array.';
			}
		}
		function findOrRemember(env, item) {
			const seenItems = env.seen;
			let index = seenItems.length;
			while (index--) {
				const seenItem = seenItems[index];
				if (item.obj === seenItem.obj) {
					return seenItem;
				}
			}
			seenItems.push(item);
		}
	})();
	Graph.node = function (node) {
		warnDeprecated('graph.node');
		const soul = Node.soul(node);
		if (!soul) {
			return;
		}
		return objPut({}, soul, node);
	};
	(function () {
		// The reverse of ify: follow links to rebuild nested objects from a graph.
		Graph.to = function (graph, root, options) {
			warnDeprecated('graph.to');
			if (!graph) {
				return;
			}
			const result = {};
			options = options || { seen: {} };
			objMap(graph[root], copyResolved, { obj: result, graph, opt: options });
			return result;
		};
		function copyResolved(value, key) {
			if (Node._ === key) {
				if (objEmpty(value, Val.link._)) {
					return;
				}
				this.obj[key] = objCopy(value);
				return;
			}
			const linkedSoul = Val.link.is(value);
			if (!linkedSoul) {
				this.obj[key] = value;
				return;
			}
			const existing = this.opt.seen[linkedSoul];
			if (existing) {
				this.obj[key] = existing;
				return;
			}
			this.obj[key] = this.opt.seen[linkedSoul] = Graph.to(this.graph, linkedSoul, this.opt);
		}
	})();
	isFunction = Type.fn.is;
	obj = Type.obj;
	isObject = obj.is;
	objDelete = obj.del;
	objHas = obj.has;
	objEmpty = obj.empty;
	objPut = obj.put;
	objMap = obj.map;
	objCopy = obj.copy;

	Type.graph = Type.graph || Graph;
})();
