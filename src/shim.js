;(function(){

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
	
}());