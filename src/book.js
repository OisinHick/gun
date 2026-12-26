;(function(){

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
		// TODO: if from text, preserve the separator symbol.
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
		// TODO: Convert to a JS value, maybe index it, and check for other types.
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
// TODO: Why substring()? PERF: .toString() is 33% faster.
function spot(word, sorted, decodeEntry) {
	decodeEntry =
		decodeEntry ||
		spot.no ||
		(spot.no = function (entry) {
			return entry;
		});
	const entries = sorted;
	let low = 0;
	let currentWord;
	word = '' + word;
	let high = entries.length;
	let index = high / 2;
	while (
		(word < (currentWord = (decodeEntry(entries[(index = index >> 0)]) || '').substring()) ||
			(decodeEntry(entries[index + 1]) || '').substring() <= word) &&
		index != low
	) {
		// entries[index] <= word < entries[index + 1]
		index += currentWord <= word ? (high - (low = index)) / 2 : -((high = index) - low) / 2;
	}
	return index;
}

// Parse a page's raw text into its list of entries (once).
function from(itsPage, text, entries) {
	if (typeof itsPage.from !== 'string') {
		return itsPage.from;
	}
	entries = itsPage.from = slot((text = text || itsPage.from || ''));
	return entries;
}
// Read every entry of a page in order; returns what visit(value, word, page) returned.
function list(visit) {
	visit =
		visit ||
		function (value) {
			return value;
		};
	let i = 0;
	const entries = sort(this);
	let entry;
	const results = [];
	// TODO: PERF
	while ((entry = entries[i++])) {
		results.push(visit(this.get((entry = entryWord(entry))), entry, this));
	}
	return results;
}

// Insert or update a word. New words wait unsorted in page.limbo until the page is read or split.
function set(word, value) {
	// TODO: PERF: random writes are decent, but short or sequential keys seem much slower.
	const currentBook = this;
	let entry = currentBook.all[word];
	// Words already in memory always match exactly.
	if (entry) {
		return currentBook(word, value);
	}
	const page = currentBook.page((word = '' + word));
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
	// TODO: Use the closest hash instead of the middle.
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
	// TODO: BUG? What should an empty page look like: undefined, '' or '||'?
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
	// TODO: PERF: assigning by index is over 5x faster than push().
	pending = pending || itsPage.limbo || [];
	itsPage.limbo = null;
	let position = 0;
	let entry;
	const entries = itsPage.from;
	while ((entry = pending[position++])) {
		if (got(entry.word, itsPage) !== undefined) {
			entries[got.i] = entry; // TODO: GUN's HAM (CRDT merge) could hook in here.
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
	
}());