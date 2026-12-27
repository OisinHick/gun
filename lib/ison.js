/* **************************************************************************
 * A modified version of yieldable-json package that's backwards compatible
 * with GunDB's YSON implementation
 *
 * (c) Copyright IBM Corp. 2017
 *
 *  This program and the accompanying materials are made available
 *  under the terms of the Apache License v2.0 which accompanies
 *  this distribution.
 *
 *      The Apache License v2.0 is available at
 *      http://www.opensource.org/licenses/apache2.0.php
 *
 * Contributors:
 *   Multiple authors (IBM Corp.) - initial implementation and documentation
 * **************************************************************************/

// gun/lib/ison.js: JSON parse and stringify in slices, so that large data does not block other work. An
// alternative to lib/yson.js that also supports `reviver`, `replacer` and `space`. Load only one of them:
// each sets JSON.parseAsync and JSON.stringifyAsync, which gun.js then uses.
//   parseAsync(text, callback(err, value), reviver, intensity)
//   stringifyAsync(value, callback(err, text), replacer, space, intensity)
// `intensity`, from 1 to 32, is how much is done per slice. The callback never runs before the call returns.
// Both are generators that call themselves for nested values, and yield at the end of a slice.
(function () {
	const yson = {};
	const VALUES_PER_SLICE = 512; // times the intensity
	const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
	const SPACES = /[ \t\r\n]*/y;
	const WORDS = { t: ['true', true], f: ['false', false], n: ['null', null] };
	const hasOwn = Object.prototype.hasOwnProperty;

	// Runs a generator: the first slice now, the others in timers. Then calls callback(error, result).
	function run(generator, callback) {
		let error = null;
		let step;
		function slice() {
			try {
				step = generator.next();
			} catch (thrown) {
				error = thrown;
			}
		}
		function next() {
			if (!error && !step.done) {
				slice();
			}
			if (error || step.done) {
				callback(error, error ? null : step.value);
				return;
			}
			setTimeout(next, 0);
		}
		slice();
		setTimeout(next, 0);
	}

	// Writes container[key] as JSON. Gives undefined for what JSON leaves out, such as a function.
	// `job` holds {replacer, indent, limit, count, parents}.
	function* stringify(container, key, job, margin) {
		if (++job.count > job.limit) {
			job.count = 0;
			yield;
		}
		let value = container[key];
		if (value && typeof value.toJSON === 'function') {
			value = value.toJSON('' + key);
		}
		if (typeof job.replacer === 'function') {
			value = job.replacer.call(container, '' + key, value);
		}
		if (!value || typeof value !== 'object') {
			return JSON.stringify(value); // throws for a BigInt
		}
		if (value instanceof String || value instanceof Number || value instanceof Boolean) {
			return JSON.stringify(value.valueOf());
		}
		if (job.parents.indexOf(value) !== -1) {
			throw new TypeError('Circular Structure Detected');
		}
		job.parents.push(value);
		const parts = [];
		const inner = margin + job.indent;
		const isList = Array.isArray(value);
		if (isList) {
			for (let i = 0; i < value.length; i++) {
				parts.push((yield* stringify(value, i, job, inner)) || 'null');
			}
		} else {
			const keys = Array.isArray(job.replacer) ? job.replacer.map(String) : Object.keys(value);
			for (const name of keys) {
				const text = hasOwn.call(value, name) ? yield* stringify(value, name, job, inner) : undefined;
				if (text !== undefined) {
					parts.push(JSON.stringify(name) + (job.indent ? ': ' : ':') + text);
				}
			}
		}
		job.parents.pop();
		const [open, close] = isList ? '[]' : '{}';
		if (!parts.length || !job.indent) {
			return open + parts.join(',') + close;
		}
		return open + '\n' + inner + parts.join(',\n' + inner) + '\n' + margin + close;
	}

	class ParseError extends SyntaxError {
		constructor(message, text) {
			super(message);
			this.name = 'ParseError';
			this.text = text;
		}
	}

	// object[key] = value, but '__proto__' becomes a normal property.
	function setOwn(object, key, value) {
		if (key === '__proto__') {
			Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
		} else {
			object[key] = value;
		}
	}

	// Parses a whole text.
	function* parse(text, reviver, limit) {
		let at = 0;
		let count = 0;

		function fail(message) {
			throw new ParseError(message, text.slice(at, at + 99));
		}
		function skipSpaces() {
			SPACES.lastIndex = at;
			SPACES.test(text);
			at = SPACES.lastIndex;
		}
		// Is this the next character, after spaces? Then go past it.
		function take(character) {
			skipSpaces();
			if (text[at] !== character) {
				return false;
			}
			at++;
			return true;
		}
		function string() {
			let end = at;
			let slashes;
			do {
				end = text.indexOf('"', end + 1);
				if (end < 0) {
					fail('Unterminated string');
				}
				slashes = 0;
				while (text[end - 1 - slashes] === '\\') {
					slashes++;
				}
			} while (slashes % 2); // an escaped quote
			const value = JSON.parse(text.slice(at, end + 1));
			at = end + 1;
			return value;
		}
		function* any() {
			if (++count > limit) {
				count = 0;
				yield;
			}
			skipSpaces();
			const character = text[at];
			if (character === '"') {
				return string();
			}
			if (take('{')) {
				const object = {};
				if (take('}')) {
					return object;
				}
				do {
					skipSpaces();
					if (text[at] !== '"') {
						fail('Bad object');
					}
					const key = string();
					if (!take(':')) {
						fail('Bad object');
					}
					setOwn(object, key, yield* any());
				} while (take(','));
				return take('}') ? object : fail('Bad object');
			}
			if (take('[')) {
				const list = [];
				if (take(']')) {
					return list;
				}
				do {
					list.push(yield* any());
				} while (take(','));
				return take(']') ? list : fail('Bad array');
			}
			const word = hasOwn.call(WORDS, character) && WORDS[character];
			if (word && text.startsWith(word[0], at)) {
				at += word[0].length;
				return word[1];
			}
			NUMBER.lastIndex = at;
			const number = NUMBER.exec(text);
			if (!number) {
				fail('Unexpected character');
			}
			at = NUMBER.lastIndex;
			return Number(number[0]);
		}

		const value = yield* any();
		skipSpaces();
		if (at < text.length) {
			fail('Unexpected character');
		}
		return typeof reviver === 'function' ? revive({ '': value }, '', reviver) : value;
	}

	// Passes each value to the reviver, the innermost first, as JSON.parse does.
	function revive(container, key, reviver) {
		const value = container[key];
		if (value && typeof value === 'object') {
			Object.keys(value).forEach((name) => {
				const revived = revive(value, name, reviver);
				if (revived === undefined) {
					delete value[name];
				} else {
					setOwn(value, name, revived);
				}
			});
		}
		return reviver.call(container, key, value);
	}

	function sliceSize(intensity) {
		return VALUES_PER_SLICE * Math.min(Math.max(Math.round(intensity) || 1, 1), 32);
	}

	yson.parseAsync = function (data, callback, reviver, intensity) {
		if (!callback) {
			throw new Error('Missing Callback');
		}
		if (typeof Buffer !== 'undefined' && Buffer.isBuffer(data)) {
			data = data.toString();
		}
		if (typeof data !== 'string') {
			// A number, a boolean or null stands for itself. Anything else is not JSON.
			data = JSON.stringify(typeof data === 'object' && data ? undefined : data) || '';
		}
		run(parse(data, reviver, sliceSize(intensity)), callback);
	};

	yson.stringifyAsync = function (data, callback, replacer, space, intensity) {
		if (typeof callback !== 'function') {
			throw new TypeError('Callback is not a function');
		}
		let indent = '';
		if (typeof space === 'number') {
			indent = ' '.repeat(Math.min(Math.max(Math.round(space) || 0, 0), 10));
		} else if (typeof space === 'string') {
			indent = space.slice(0, 10);
		}
		const job = { replacer, indent, limit: sliceSize(intensity), count: 0, parents: [] };
		run(stringify({ '': data }, '', job, ''), callback);
	};

	if (typeof window !== 'undefined') {
		window.YSON = yson;
	}
	try {
		if (typeof module !== 'undefined') {
			module.exports = yson;
		}
	} catch (error) {} // `module` can be a page's own variable that cannot be written to
	if (typeof JSON !== 'undefined') {
		JSON.parseAsync = yson.parseAsync;
		JSON.stringifyAsync = yson.stringifyAsync;
	}
})();
