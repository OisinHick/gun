(function () {
	// gun/lib/yson.js — non-blocking (time-sliced) JSON parse and stringify.
	//
	// The FORMAT is plain JSON; YSON is not a different serialization. What
	// differs is the scheduling: JSON.parse/stringify block the event loop for
	// the whole input, which on a relay handling multi-MB message batches or
	// radisk chunk files stalls every other peer. yson does the same work in
	// slices and yields between them via setTimeout.turn (gun.js's turn
	// scheduler) or setImmediate/setTimeout:
	//   parseAsync      scans up to maxChars (default 32*1024) steps per turn
	//                   with a hand-written state machine (ctx.at = current
	//                   container, ctx.up = parent stack, ctx.s = pending key,
	//                   ctx.a/ctx.ai = "a value starts at index ai", ctx.sl = start of a string, ctx.w =
	//                   inside a string, ctx.cm = comma state: 0 start, 1 after a comma,
	//                   2 after a value).
	//   stringifyAsync  emits up to 9 values per turn, walking an explicit
	//                   stack of frames: {d: data to write, k: its key, i: index,
	//                   l: length, ok: object keys, as: the container,
	//                   up: parent frame, j: items left out so far}.
	// Behavioural differences from JSON.* (beyond being async):
	//   - with any `replacer`, stringifyAsync sorts the object keys, and otherwise ignores
	//     it. gun.js passes one that sorts, for the hash of a message. Without it the order is
	//     that of JSON.stringify: SEA signs this text, and browsers have to get the same.
	//   - the `revive` (parse) and `space` (stringify) parameters are accepted for
	//     signature compatibility but ignored.
	//   - a '__proto__' key is set as an own property (defineProperty), never
	//     the prototype.
	//   - non-string input to parseAsync, and top-level primitives, fall back
	//     to synchronous JSON.parse.
	//   Errors mimic JSON's SyntaxError / TypeError('Circular JSON') messages.
	// API (callback style, node convention): parseAsync(text, done(err, obj),
	// revive, maxChars) and stringifyAsync(data, done(err, text), replacer, space, ctx).
	//
	// Loading: required by lib/server.js (so on by default in Node), by
	// lib/stats.js, conditionally by lib/radisk.js (when `require` exists), and
	// by test/common.js and test/rad/migrate.js. Global side effects: installs
	// JSON.parseAsync / JSON.stringifyAsync and (in browsers) window.YSON; also
	// module.exports = yson. Consumers then pick it up implicitly: gun.js's mesh
	// parse uses `opt.parseAsync || JSON.parseAsync || JSON.parse fallback`
	// (and warns "Add `gun/lib/yson.js`" when sync JSON takes > 99ms), and
	// radisk.js's parse() prefers JSON.parseAsync. lib/ison.js is a separate
	// alternative implementation of the same two functions.
	// The name stands for Yielding javaScript Object Notation.
	const yson = {};
	const yieldTurn = setTimeout.turn || (typeof setImmediate !== 'undefined' && setImmediate) || setTimeout;

	const CONTROL_CHARS = /[\x00-\x1f]/; // safe: single char class, O(n)
	// Parses `text` in slices, then calls done(err, value). See the header for the parser state.
	yson.parseAsync = function (text, done, revive, maxChars) {
		let ctx;
		if (typeof text !== 'string') {
			let raw;
			try {
				raw = JSON.parse(text);
			} catch (error) {
				return done(error);
			}
			return done(undefined, raw);
		}
		ctx = Object.create(null);
		ctx.i = 0;
		ctx.text = text;
		ctx.done = done;
		ctx.l = text.length;
		ctx.up = [];
		maxChars = maxChars || 1024 * 32;
		parse();
		// Throws if no string, object or list can start here. `index` is just after the character.
		function checkStart(character, source, index) {
			let allowed;
			if (!ctx.at) {
				allowed = true; // the first character
			} else if (ctx.at instanceof Array || ctx.s !== undefined) {
				// A value: only spaces may come between it and the ':', ',' or '[' before it.
				allowed = ctx.a && !source.slice(ctx.ai, index - 1).trim();
			} else {
				allowed = character === '"' && ctx.cm !== 2; // a key
			}
			if (!allowed) {
				throw new SyntaxError('Unexpected token ' + character);
			}
		}
		function parse() {
			let character;
			const source = ctx.text;
			let index = ctx.i;
			const length = ctx.l;
			let steps = 0;
			let inString = ctx.w;
			let hasEscape;
			let token;
			let err;
			try {
				while (steps++ < maxChars) {
					character = source[index++];
					if (index > length) {
						ctx.end = true;
						break;
					}
					// Inside a string: jump straight to the next '"' (indexOf, so long
					// strings cost one native scan, not one loop step per char) and
					// count preceding backslashes to see whether that quote is escaped.
					// `hasEscape` remembers that an escape was seen so the slice is decoded with
					// JSON.parse; otherwise the raw slice is used as-is. ctx.a means the
					// string is a value (after ':' or in an array), else it is a key.
					if (inString) {
						index = source.indexOf('"', index - 1);
						if (index < 0) {
							throw new SyntaxError('Unterminated string in JSON');
						}
						character = source[index];
						// token: is this quote escaped, i.e. preceded by an odd number of backslashes?
						token = 1;
						while (source[index - token] == '\\') {
							token++;
						}
						token = !(token % 2);
						hasEscape = hasEscape || token;
						if (character == '"' && !token) {
							inString = undefined;
							token = ctx.s;
							if (ctx.a) {
								// A string value.
								token = source.slice(ctx.sl, index);
								if (CONTROL_CHARS.test(token)) {
									throw new SyntaxError('Bad control character in string literal');
								}
								// Let JSON.parse decode escapes and \u sequences.
								if (hasEscape || 1 + token.indexOf('\\')) {
									token = JSON.parse('"' + token + '"');
								}
								if (ctx.at instanceof Array) {
									ctx.at.push((ctx.s = token));
								} else {
									setOwn(ctx.at, ctx.s, token);
								}
								ctx.s = undefined;
								ctx.cm = 2;
							} else {
								// An object key.
								ctx.s = source.slice(ctx.sl, index);
								if (CONTROL_CHARS.test(ctx.s)) {
									throw new SyntaxError('Bad control character in string literal');
								}
								if (hasEscape || 1 + ctx.s.indexOf('\\')) {
									ctx.s = JSON.parse('"' + ctx.s + '"');
								}
							}
							ctx.a = hasEscape = undefined;
						}
						++index;
					} else if (!ctx.at && !/[{[ \t\r\n]/.test(character)) {
						// Not an object or list: a short value, or an error. JSON.parse handles it, below.
						ctx.end = true;
						break;
					} else {
						switch (character) {
							case '"':
								if (!ctx.up.length) {
									throw new SyntaxError('Unexpected string in JSON');
								}
								checkStart(character, source, index);
								ctx.sl = index;
								inString = true;
								break;
							case ':':
								if (ctx.s === undefined || ctx.a || ctx.at instanceof Array) {
									throw new SyntaxError('Unexpected token :');
								}
								ctx.ai = index;
								ctx.a = true;
								ctx.cm = 0;
								break;
							case ',':
								if (ctx.a) {
									token = source.slice(ctx.ai, index - 1);
									if (token) {
										token = parseScalar(token);
										if (token !== undefined) {
											if (ctx.at instanceof Array) {
												ctx.at.push(token);
											} else {
												setOwn(ctx.at, ctx.s, token);
												ctx.s = undefined;
											}
											ctx.cm = 2;
										} else if (!(ctx.at instanceof Array)) {
											throw new SyntaxError('Unexpected token ,');
										}
									} else if (!(ctx.at instanceof Array)) {
										throw new SyntaxError('Unexpected token ,');
									}
								}
								if (ctx.cm !== 2 || !ctx.up.length) {
									throw new SyntaxError('Unexpected token ,');
								}
								ctx.cm = 1;
								ctx.a = undefined;
								if (ctx.at instanceof Array) {
									ctx.a = true;
									ctx.ai = index;
								}
								break;
							case '{':
								if (ctx.at && !ctx.up.length) {
									throw new SyntaxError('Unexpected token {');
								}
								checkStart(character, source, index);
								ctx.up.push(ctx.at || (ctx.at = {}));
								if (ctx.at instanceof Array) {
									ctx.at.push((ctx.at = {}));
								} else if ((token = ctx.s) !== undefined) {
									ctx.at = setOwn(ctx.at, token, {});
									ctx.s = undefined;
								}
								ctx.a = undefined;
								ctx.cm = 0;
								break;
							case '}':
								if (ctx.at instanceof Array) {
									throw new SyntaxError('Unexpected token }');
								}
								if (ctx.a) {
									token = source.slice(ctx.ai, index - 1);
									if (token) {
										token = parseScalar(token);
										if (token !== undefined) {
											setOwn(ctx.at, ctx.s, token);
											ctx.s = undefined;
											ctx.cm = 2;
										} else {
											throw new SyntaxError('Unexpected token }');
										}
									} else {
										throw new SyntaxError('Unexpected token }');
									}
								}
								// After a comma, after a key without a value, or nothing left to close.
								if (ctx.cm === 1 || ctx.s !== undefined || !ctx.up.length) {
									throw new SyntaxError('Unexpected token }');
								}
								ctx.a = undefined;
								ctx.cm = 2;
								ctx.at = ctx.up.pop();
								break;
							case '[':
								if (ctx.at && !ctx.up.length) {
									throw new SyntaxError('Unexpected token [');
								}
								checkStart(character, source, index);
								if (ctx.at instanceof Array) {
									ctx.up.push(ctx.at);
									ctx.at.push((ctx.at = []));
								} else if ((token = ctx.s) !== undefined) {
									ctx.up.push(ctx.at);
									ctx.at = setOwn(ctx.at, token, []);
									ctx.s = undefined;
								} else if (!ctx.at) {
									ctx.up.push((ctx.at = []));
								}
								ctx.a = true;
								ctx.ai = index;
								ctx.cm = 0;
								break;
							case ']':
								if (ctx.at && !(ctx.at instanceof Array)) {
									throw new SyntaxError('Unexpected token ]');
								}
								if (ctx.a) {
									token = source.slice(ctx.ai, index - 1);
									if (token) {
										token = parseScalar(token);
										if (token !== undefined) {
											if (ctx.at instanceof Array) {
												ctx.at.push(token);
											} else {
												setOwn(ctx.at, ctx.s, token);
												ctx.s = undefined;
											}
											ctx.cm = 2;
										}
									}
								}
								if (ctx.cm === 1 || !ctx.up.length) {
									throw new SyntaxError('Unexpected token ]');
								}
								ctx.a = undefined;
								ctx.cm = 2;
								ctx.at = ctx.up.pop();
								break;
							default:
								if (
									ctx.at &&
									(!ctx.a || !ctx.up.length) &&
									character !== ' ' &&
									character !== '\t' &&
									character !== '\r' &&
									character !== '\n'
								) {
									throw new SyntaxError('Unexpected token ' + character);
								}
						}
					}
				}
			} catch (error) {
				err = error;
			}
			if (err) {
				ctx.end = true;
				return ctx.done(err);
			}
			ctx.i = index;
			ctx.w = inString;
			if (ctx.end) {
				if (inString || ctx.up.length) {
					return ctx.done(new SyntaxError('Unexpected end of JSON input'));
				}
				token = ctx.at;
				if (token === undefined) {
					try {
						token = JSON.parse(text);
					} catch (error) {
						return ctx.done(error);
					}
				}
				ctx.done(undefined, token);
			} else {
				(setTimeout.turn || yieldTurn)(parse);
			}
		}
	};
	// Non-string scalars are not parsed char by char: the parser records where a
	// value starts (ctx.ai) and, at the next ',' '}' or ']', hands the raw slice
	// to parseScalar(), which accepts exactly JSON's literals and number grammar.
	const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/; // safe: disjoint optional parts, O(n)
	function parseScalar(text) {
		text = text.trim();
		if (!text) {
			return;
		}
		if (text == 'true') {
			return true;
		}
		if (text == 'false') {
			return false;
		}
		if (text == 'null') {
			return null;
		}
		if (NUMBER.test(text)) {
			const number = +text;
			if (isFinite(number)) {
				return number;
			}
		}
		throw new SyntaxError('Invalid JSON value: ' + text.slice(0, 32));
	}
	// object[key] = value, but '__proto__' becomes a normal property. Returns value.
	function setOwn(object, key, value) {
		if (key === '__proto__') {
			Object.defineProperty(object, key, {
				value: value,
				writable: true,
				enumerable: true,
				configurable: true
			});
		} else {
			object[key] = value;
		}
		return value;
	}

	// Writes `data` as JSON in slices, then calls done(err, text).
	yson.stringifyAsync = function (data, done, replacer, space, ctx) {
		ctx = ctx || Object.create(null);
		ctx.text = ctx.text || '';
		const rootFrame = Object.create(null);
		rootFrame.d = data;
		ctx.at = rootFrame;
		ctx.done = done;
		ctx.i = 0;
		step();
		function step() {
			let ancestor;
			let item;
			let value;
			let frame;
			let err;
			let emitted = 0;
			try {
				while (1) {
					frame = ctx.at;
					value = frame.d;
					let chunk = '';
					if (frame.i && frame.i - frame.j > 0) {
						chunk += ',';
					}
					item = frame.k;
					if (item !== undefined) {
						chunk += JSON.stringify(item) + ':';
					}
					if (
						value &&
						(typeof value === 'object' || typeof value === 'function') &&
						typeof value.toJSON === 'function'
					) {
						value = value.toJSON(frame.k);
					}
					switch (typeof value) {
						case 'boolean':
							chunk += '' + value;
							break;
						case 'string':
							chunk += JSON.stringify(value);
							break;
						case 'number':
							chunk += isFinite(value) ? value : 'null';
							break;
						case 'object':
							if (!value) {
								chunk += 'null';
								break;
							}
							if (value instanceof Array) {
								for (ancestor = frame; ancestor; ancestor = ancestor.up) {
									if (ancestor.as === value) {
										throw new TypeError('Circular JSON');
									}
								}
								chunk += '[';
								item = Object.create(null);
								item.i = -1;
								item.as = value;
								item.up = frame;
								item.j = 0;
								item.l = value.length;
								ctx.at = frame = item;
								break;
							}
							for (ancestor = frame; ancestor; ancestor = ancestor.up) {
								if (ancestor.as === value) {
									throw new TypeError('Circular JSON');
								}
							}
							chunk += '{';
							item = Object.create(null);
							item.i = -1;
							item.ok = replacer ? Object.keys(value).sort() : Object.keys(value);
							item.as = value;
							item.up = frame;
							item.j = 0;
							item.l = item.ok.length;
							ctx.at = frame = item;
							break;
						case 'bigint':
							throw new TypeError('Do not know how to serialize a BigInt');
						case 'function':
						case 'undefined':
						case 'symbol':
							if (frame.as instanceof Array) {
								chunk += 'null';
								break;
							}
							// Like JSON.stringify: no text at all.
							if (frame === rootFrame) {
								return ctx.done(undefined, undefined);
							}
							// Not JSON-able: in an array it becomes null; in an object it is left out, counted
							// in frame.j so that the next item does not get a wrong comma.
							chunk = '';
							frame.j++;
					}
					ctx.text += chunk;
					while (1 + frame.i >= frame.l) {
						ctx.text += frame.ok ? '}' : ']';
						frame = ctx.at = frame.up;
					}
					if (++frame.i < frame.l) {
						item = frame.ok;
						if (item) {
							frame.d = frame.as[(frame.k = item[frame.i])];
						} else {
							frame.d = frame.as[frame.i];
						}
						if (++emitted < 9) {
							continue;
						}
						(setTimeout.turn || yieldTurn)(step);
						return;
					}
					break;
				}
			} catch (error) {
				err = error;
			}
			if (err) {
				return ctx.done(err);
			}
			ctx.done(undefined, ctx.text);
		}
	};
	if (typeof window !== 'undefined') {
		window.YSON = yson;
	}
	try {
		if (typeof module !== 'undefined') {
			module.exports = yson;
		}
	} catch (error) {}
	if (typeof JSON !== 'undefined') {
		JSON.parseAsync = yson.parseAsync;
		JSON.stringifyAsync = yson.stringifyAsync;
	}
})();
