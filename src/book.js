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
		bookInstance.all = {};
		return bookInstance;
	});
const DEFAULT_PAGE_SIZE = 2 ** 12;

// Find the page that `word` belongs on.
function page(word) {
	const currentBook = this;
	const pages = currentBook.list;
	const index = spot(word, pages, currentBook.parse);
	let found = pages[index];
	// TODO: Test this. It is unclear how a page can still be raw text here.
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
	// TODO: BUG! If this page turns out to be too big and splits, the page must be looked up again.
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
// Exact lookup inside one page. Leaves the index where it ended in `got.i`, for mix().
function got(word, page) {
	const currentBook = page.book;
	let entry;
	let fields;
	let index;
	// TODO: POSSIBLE BUG! Assumes every word on a page uses the same serializer. For inexact
	// (closest word) lookups, page.limbo would also have to be checked and sorted first.
	const entries = from(page);
	if (entries) {
		entry = entries[(got.i = index = spot(word, entries, Book.decode))];
	}
	// spot() can land one entry before the match when entries are unparsed, so test both.
	if (entry && word == entry.word) {
		return (currentBook.all[word] = entry).is;
	}
	if (typeof entry !== 'string') {
		entry = entries[(got.i = index += 1)];
	}
	if (entry && word == entry.word) {
		return (currentBook.all[word] = entry).is;
	}
	fields = slot(entry); // Still raw text: split it into its escaped fields.
	if (word != Book.decode(fields[0])) {
		entry = entries[(got.i = index += 1)]; // Edge case: try the next entry too.
		fields = slot(entry);
		if (word != Book.decode(fields[0])) {
			return;
		}
	}
	// TODO: Convert to a JS value, maybe index it, and check for other types.
	entry =
		entries[index] =
		currentBook.all[word] =
			{
				word: '' + word,
				is: Book.decode(fields[1]),
				page,
				substring: entrySubstring,
				toString: entryToString
			};
	return entry.is;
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
	const parseKey = this.book.parse || function () {};
	// TODO: PERF
	while ((entry = entries[i++])) {
		results.push(visit(this.get((entry = entry.word || parseKey(entry) || entry)), entry, this));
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
		newPage.size += (entry.is || '').length || 1;
		entry.page = newPage;
	}
	fullPage.from = fullPage.from.slice(0, middle);
	fullPage.size -= newPage.size;
	// TODO: BUG! Make sure newPage.first is decoded text; spot() may need the parser too.
	currentBook.list.splice(spot(newPage.first, currentBook.list) + 1, 0, newPage);
	if (currentBook.split) {
		currentBook.split(newPage, fullPage);
	}
}

// Split encoded text like "|a|b|" into fields. The first character is the separator.
// TODO: Check that the first and last characters match, and pass the separator in.
function slot(text) {
	return heal((text = text || '').substring(1, text.length - 1).split(text[0]), text[0]);
}
Book.slot = slot;
// Rejoin fields that contained the separator. encode() marks them with a separator count, which
// shows up here as an empty field followed by that count.
function heal(parts, separator) {
	let end;
	// Fast path: nothing escaped (about 700M ops/sec on 4KB of random numbers).
	const emptyIndex = parts.indexOf('');
	if (emptyIndex < 0) {
		return parts;
	}
	// Empty text.
	if (parts[0] == '' && parts.length == 1) {
		return [];
	}
	// NaN is the only value that is not equal to itself: no valid count.
	end = emptyIndex + 2 + parseInt((end = parts[emptyIndex + 1]).substring(0, end.indexOf('"')) || end);
	if (end != end) {
		return [];
	}
	parts[emptyIndex] = parts.slice(emptyIndex, end).join(separator || '|'); // rejoin the escaped value
	return parts.slice(0, emptyIndex + 1).concat(heal(parts.slice(end), separator)); // then repair whatever follows
}

// Approximate size in characters; numbers and booleans count as at least 1.
function size(value) {
	return (value || '').length || 1;
}
function entrySubstring(i, j) {
	return this.word;
}
function entryToString() {
	// TODO: BUG! This caches text that Book cannot invalidate for RAD. Refactor, with tests.
	return (this.text = this.text || ':' + Book.encode(this.word) + ':' + Book.encode(this.is) + ':');
}
function pageSubstring(start, end) {
	return (this.first || this.word || Book.decode((from(this) || '')[0] || '')).substring(start, end);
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
		return (a.word || Book.decode('' + a)) < (b.word || Book.decode('' + b)) ? -1 : 1;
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
		if (got(entry.word, itsPage)) {
			entries[got.i] = entry; // TODO: GUN's HAM (CRDT merge) could hook in here.
		} else {
			entries.push(entry);
		}
	}
	return entries;
}

// Encode a value as text: strings start with '"', numbers with their sign, booleans are + and -, null is a space.
Book.encode = function (value, separator, spacer) {
	let text;
	let keys;
	let separatorCount;
	let index;
	separator = separator || '|';
	spacer = spacer || String.fromCharCode(32);
	switch (typeof value) {
		case 'string':
			index = value.indexOf(separator);
			separatorCount = 0;
			while (index != -1) {
				separatorCount++;
				index = value.indexOf(separator, index + 1);
			}
			return (separatorCount ? separator + separatorCount : '') + '"' + value;
		case 'number':
			return value < 0 ? '' + value : '+' + value;
		case 'boolean':
			return value ? '+' : '-';
		case 'object':
			if (!value) {
				return ' ';
			} // TODO: BUG! Nested objects do not split into fields correctly.
			keys = Object.keys(value).sort();
			index = 0;
			text = separator;
			var key;
			var unusedValue;
			while ((key = keys[index++])) {
				text +=
					spacer +
					Book.encode(key, separator, spacer) +
					spacer +
					Book.encode(value[key], separator, spacer) +
					spacer +
					separator;
			}
			return text;
	}
};
// The reverse of encode().
Book.decode = function (text, separator) {
	separator = separator || '|';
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
			return parseFloat(text);
		case '"':
			return text.slice(1);
	}
	return text.slice(text.indexOf('"') + 1);
};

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