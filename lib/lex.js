// gun/lib/lex.js — fluent builder (and string matcher) for LEX queries.
//
// LEX ("lexical expression") is GUN's query object: a plain object whose
// one-character keys describe what to fetch, e.g. {'#': soul, '.': {'*':
// 'pre'}}. This plugin adds a chainable builder so callers can write
// gun.lex().hash('soul').in().prefix('pre') instead of hand-writing the
// object. Builder methods map 1:1 onto LEX keys:
//   '#' hash(soul) / of()  soul (of() nests a new Lex under '#')
//   '.' in()               key/field (returns the NEW nested Lex, not this)
//   '*' prefix(text)       string prefix
//   '>' more(min)          lower bound (inclusive, lexical string compare)
//   '<' less(max)          upper bound (inclusive)
//   '=' return(exact)      exact match
//   '%' limit(limit)       byte/size limit hint (honoured by lib/store.js GET)
//   '-' reverse(on)        reverse order (defaults to 1)
//   '+' includes(text)     stored as-is; nothing in lex.match reads it
// Builder methods other than in()/of() return `this`, so they chain.
//
// Loading: opt-in plugin. No file in this repo loads it; users load `gun/lib/lex.js` themselves. In the
// browser it binds to window.Gun, in Node to require('../gun').
// Exports (on the Gun constructor, global side effect):
//   Gun.Lex            the factory lex(gun) -> new Lex instance
//   Gun.Lex.match(text, pattern) string-vs-LEX matcher (see below)
//   Gun.chain.lex()    gun.lex() returns a Lex bound to that chain, whose
//                      .map(...) calls gun.map(lexObj, ...). That works
//                      because gun.js Object.plain() accepts any object
//                      whose toString tag is [object Object] (a Lex is).
// Note: gun.js has its own internal LEX matching (String.match there);
// this file's lex.match is a separate copy and is not used by core.
(function (Gun, undef) {
	let lex;
	// Creates a Lex bound to a chain (used by .map). Credits: github:bmatusiak
	lex = (gun) => {
		function Lex() {}

		Lex.prototype = Object.create(Object.prototype, {
			constructor: {
				value: Lex
			}
		});
		Lex.prototype.toString = function () {
			return JSON.stringify(this);
		};
		Lex.prototype.more = function (min) {
			this['>'] = min;
			return this;
		};
		Lex.prototype.less = function (max) {
			this['<'] = max;
			return this;
		};
		Lex.prototype.in = function () {
			const nested = new Lex();
			this['.'] = nested;
			return nested;
		};
		Lex.prototype.of = function () {
			const nested = new Lex();
			this.hash(nested);
			return nested;
		};
		Lex.prototype.hash = function (soul) {
			this['#'] = soul;
			return this;
		};
		Lex.prototype.prefix = function (prefix) {
			this['*'] = prefix;
			return this;
		};
		Lex.prototype.return = function (exact) {
			this['='] = exact;
			return this;
		};
		Lex.prototype.limit = function (limit) {
			this['%'] = limit;
			return this;
		};
		Lex.prototype.reverse = function (reversed) {
			this['-'] = reversed || 1;
			return this;
		};
		Lex.prototype.includes = function (text) {
			this['+'] = text;
			return this;
		};
		Lex.prototype.map = function (...args) {
			return gun.map(this, ...args);
		};
		Lex.prototype.match = lex.match;

		return new Lex();
	};

	// lex.match(text, pattern): does the string satisfy the LEX? `pattern` defaults to `this`
	// (so lexInstance.match(text) works) and a string pattern means {'=': pattern}.
	// Evaluation order, first decisive rule wins:
	//   1. non-string text         -> false
	//   2. text equals the first set of '=', '*', '>', '<' -> true
	//   3. '=' set (and not equal) -> false
	//   4. text starts with '*' (or, if no '*', with '>') -> true
	//   5. '*' set (and no prefix) -> false
	//   6. both '>' and '<' set   -> '>' <= text <= '<' (lexical compare)
	//   7. only '>' set           -> text >= '>';  only '<' set -> text <= '<'
	//   8. otherwise (empty LEX)  -> false
	lex.match = function (text, pattern) {
		pattern = pattern || this || {};
		if (typeof pattern === 'string') {
			pattern = { '=': pattern };
		}
		if (typeof text !== 'string') {
			return false;
		}
		let candidate = pattern['='] || pattern['*'] || pattern['>'] || pattern['<'];
		if (text === candidate) {
			return true;
		}
		if (pattern['='] !== undefined) {
			return false;
		}
		candidate = pattern['*'] || pattern['>'];
		if (text.slice(0, (candidate || '').length) === candidate) {
			return true;
		}
		if (pattern['*'] !== undefined) {
			return false;
		}
		if (pattern['>'] !== undefined && pattern['<'] !== undefined) {
			return !!(text >= pattern['>'] && text <= pattern['<']);
		}
		if (pattern['>'] !== undefined && text >= pattern['>']) {
			return true;
		}
		if (pattern['<'] !== undefined && text <= pattern['<']) {
			return true;
		}
		return false;
	};

	Gun.Lex = lex;

	Gun.chain.lex = function () {
		return lex(this);
	};
})(typeof window !== 'undefined' ? window.Gun : require('../gun'));
