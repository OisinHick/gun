(function () {
	// gun/lib/utils.js — deprecated pre-0.2020 utility namespaces (compat shim).
	//
	// Re-creates the old helper namespaces on the Gun constructor that pre-2020
	// plugins relied on: Gun.fn / bi / num / text / list / obj / time (generic
	// type checks and object iteration), Gun.val (value + soul-link checks),
	// Gun.node (soul get/set, node validation, Node.ify), Gun.state extras
	// (State.lex / to / map) and Gun.graph (Graph.is / ify / node / to, which
	// flattens a nested JS object into a {soul: node} graph and back). Every
	// helper prints "Warning! Deprecated internal utility..." on each
	// call; current gun internals do not use any of them.
	//
	// Relationship to gun.js: this is a near-verbatim copy of gun.js's own
	// "SECTION: deprecated shims" (bottom of gun.js). Differences: the
	// warning uses console.log here, and console.warn in gun.js.
	// Loading: opt-in; nothing in the repo loads it (kept because it is a published
	// npm file, see docs/history/cleanup-log-2026-12.md). It reads the GLOBAL `Gun` and
	// returns immediately if there is none — so in Node it is a no-op unless the
	// caller set a global Gun (gun.js only sets window.Gun in browsers; in Node,
	// gun.js's copy of these shims is skipped for the same reason).
	// Exports nothing; mutates Gun.
	//
	// Most assignments use `X = X || ...`, so loading after gun.js (in a
	// browser) mostly keeps gun.js's versions. Exceptions that always overwrite:
	//   - State.lex / State.to / State.map are assigned unconditionally on
	//     Gun.state (which must already exist, i.e. gun.js loaded first).
	//   - Type.list.index = 1 (1-based indices passed to list callbacks).
	// `Type.list.slit` (sic) is Array.prototype.slice.

	if ('undefined' === typeof Gun) {
		return;
	}
	const warnDeprecated = function (name) {
		console.log('Warning! Deprecated internal utility will break in next version:', name);
	};
	// Generic javascript utilities.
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
				!Type.list.is(value) &&
				(value - parseFloat(value) + 1 >= 0 || Infinity === value || -Infinity === value)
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
	// Random text of `length` characters.
	Type.text.random =
		Type.text.random ||
		function (length, alphabet) {
			warnDeprecated('text.random');
			let text = '';
			length = length || 24;
			alphabet = alphabet || '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
			while (length > 0) {
				text += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
				length--;
			}
			return text;
		};
	// Does the text satisfy a LEX? A string pattern means an exact match. See lib/lex.js.
	Type.text.match =
		Type.text.match ||
		function (text, pattern) {
			warnDeprecated('text.match');
			return String.match(text, pattern);
		};
	Type.text.hash =
		Type.text.hash ||
		function (text, hash) {
			// 32-bit hash (hash * 31 + char code), from Stack Overflow.
			warnDeprecated('text.hash');
			if (typeof text !== 'string') {
				return;
			}
			hash = hash || 0;
			if (!text.length) {
				return hash;
			}
			for (let i = 0, length = text.length; i < length; ++i) {
				const code = text.charCodeAt(i);
				hash = (hash << 5) - hash + code;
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
			// Returns a compare function for objects, by property `key`.
			warnDeprecated('list.sort');
			return function (first, second) {
				if (!first || !second) {
					return 0;
				}
				if (first[key] < second[key]) {
					return -1;
				}
				return first[key] > second[key] ? 1 : 0;
			};
		};
	Type.list.map =
		Type.list.map ||
		function (list, callback, context) {
			warnDeprecated('list.map');
			return Type.obj.map(list, callback, context);
		};
	// First index passed to list callbacks; 0 gives normal array indices.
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
	// Returns object[key], after setting it to `value` (default {}) if it is empty.
	Type.obj.as =
		Type.obj.as ||
		function (object, key, value, undef) {
			warnDeprecated('obj.as');
			return (object[key] = object[key] || (undef === value ? {} : value));
		};
	// Parses JSON text; {} if invalid.
	Type.obj.ify =
		Type.obj.ify ||
		function (value) {
			warnDeprecated('obj.ify');
			if (Type.obj.is(value)) {
				return value;
			}
			try {
				value = JSON.parse(value);
			} catch (error) {
				value = {};
			}
			return value;
		};
	(function () {
		function map(value, key) {
			if (Type.obj.has(this, key) && this[key] !== undefined) {
				return;
			}
			this[key] = value;
		}
		// Copies the properties that `to` does not have yet.
		Type.obj.to =
			Type.obj.to ||
			function (from, to) {
				warnDeprecated('obj.to');
				to = to || {};
				Type.obj.map(from, map, to);
				return to;
			};
	})();
	// Copies through JSON, which was fastest in this test, and our data is a subset of JSON anyway:
	// http://web.archive.org/web/20140328224025/http://jsperf.com/cloning-an-object/2
	Type.obj.copy =
		Type.obj.copy ||
		function (value) {
			warnDeprecated('obj.copy');
			return !value ? value : JSON.parse(JSON.stringify(value));
		};
	(function () {
		function empty(value, key) {
			const ignored = this.n;
			if (ignored && (key === ignored || (Type.obj.is(ignored) && Type.obj.has(ignored, key)))) {
				return;
			}
			if (key !== undefined) {
				return true;
			}
		}
		// True if the object has no keys other than `ignored` (a key, or an object with such keys).
		Type.obj.empty =
			Type.obj.empty ||
			function (object, ignored) {
				warnDeprecated('obj.empty');
				if (!object) {
					return true;
				}
				return !Type.obj.map(object, empty, { n: ignored });
			};
	})();
	(function () {
		// Third argument of every obj.map callback: collect(value) builds a list and
		// collect(key, value) an object, which obj.map then returns.
		function collect(key, value) {
			if (arguments.length === 2) {
				collect.r = collect.r || {};
				collect.r[key] = value;
				return;
			}
			collect.r = collect.r || [];
			collect.r.push(key);
		}
		// Calls callback(value, key, collect) for each item of an object or list, with `context` as
		// `this`. Stops at the first result that is not undefined and returns it; otherwise returns
		// what was collected. If `callback` is not a function, returns the key of that value.
		Type.obj.map =
			Type.obj.map ||
			function (list, callback, context) {
				warnDeprecated('obj.map');
				let i = 0;
				let keyList;
				let isKeyed;
				const hasCallback = typeof callback === 'function';
				collect.r = undefined;
				if (Type.obj.is(list)) {
					keyList = Object.keys(list);
					isKeyed = true;
				}
				context = context || {};
				if (Type.list.is(list) || keyList) {
					const count = (keyList || list).length;
					for (; i < count; i++) {
						const index = i + Type.list.index;
						if (hasCallback) {
							const result = isKeyed
								? callback.call(context, list[keyList[i]], keyList[i], collect)
								: callback.call(context, list[i], index, collect);
							if (result !== undefined) {
								return result;
							}
						} else if (callback === list[isKeyed ? keyList[i] : i]) {
							return keyList ? keyList[i] : index;
						}
					}
				} else {
					for (i in list) {
						if (hasCallback) {
							if (Type.obj.has(list, i)) {
								const result = context
									? callback.call(context, list[i], i, collect)
									: callback(list[i], i, collect);
								if (result !== undefined) {
									return result;
								}
							}
						} else if (callback === list[i]) {
							return i;
						}
					}
				}
				return hasCallback ? collect.r : Type.list.index ? 0 : -1;
			};
	})();
	Type.time = Type.time || {};
	Type.time.is =
		Type.time.is ||
		function (time) {
			warnDeprecated('time');
			return time ? time instanceof Date : +new Date().getTime();
		};

	const Val = {};
	// Valid values are a subset of JSON: null, binary, number (!Infinity), text,
	// or a soul relation. Arrays need special algorithms to handle concurrency,
	// so they are not supported directly. Use an extension that supports them if
	// needed but research their problems first.
	Val.is = function (value) {
		warnDeprecated('val.is');
		// null deletes a key. Infinity is not valid because JSON does not support it, and
		// value === value is false for NaN.
		return (
			value === null ||
			typeof value === 'string' ||
			typeof value === 'boolean' ||
			(typeof value === 'number' && value != Infinity && value != -Infinity && value === value) ||
			(!!value && typeof value['#'] === 'string' && Object.keys(value).length === 1 && value['#'])
		);
	};
	Val.link = Val.rel = { _: '#' };
	(function () {
		// Returns the soul if the value is a link, i.e. exactly {'#': 'soul'}, else false.
		Val.link.is = function (value) {
			warnDeprecated('val.link.is');
			if (value && value[Val.link._] && !value._ && Type.obj.is(value)) {
				const found = {};
				Type.obj.map(value, map, found);
				if (found.id) {
					return found.id;
				}
			}
			return false;
		};
		// Any property other than '#' with a text makes the link invalid.
		function map(value, key) {
			const found = this;
			if (found.id) {
				return (found.id = false);
			}
			if (key == Val.link._ && Type.text.is(value)) {
				found.id = value;
			} else {
				return (found.id = false);
			}
		}
	})();
	// Makes a link to a soul.
	Val.link.ify = function (soul) {
		warnDeprecated('val.link.ify');
		return Type.obj.put({}, Val.link._, soul);
	};
	Type.obj.has._ = '.';

	Type.val = Type.val || Val;

	const Node = { _: '_' };
	// The soul of a node, or undefined. `metaKey` reads another metadata property instead.
	Node.soul = function (node, metaKey) {
		warnDeprecated('node.soul');
		return node && node._ && node._[metaKey || Node.soul._];
	};
	// Puts a soul on an object: the given one, its existing one, or a random one.
	Node.soul.ify = function (node, opt) {
		warnDeprecated('node.soul.ify');
		opt = typeof opt === 'string' ? { soul: opt } : opt || {};
		node = node || {};
		node._ = node._ || {};
		node._[Node.soul._] = opt.soul || node._[Node.soul._] || Type.text.random();
		return node;
	};
	Node.soul._ = Val.link._;
	(function () {
		// True if the object is a node: it has a soul and only valid values. Also calls
		// callback(value, key, node, soul) for each property.
		Node.is = function (node, callback, context) {
			warnDeprecated('node.is');
			if (!Type.obj.is(node)) {
				return false;
			}
			const soul = Node.soul(node);
			if (soul) {
				return !Type.obj.map(node, map, { as: context, cb: callback, s: soul, n: node });
			}
			return false;
		};
		function map(value, key) {
			// Returning true stops the loop and means "invalid". Metadata is skipped.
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
		// Makes a node from a shallow object. `opt` is a soul, a map function(value, key, node), or
		// {soul, map, node}. Without a map, invalid (e.g. nested) values are left out.
		Node.ify = function (object, opt, context) {
			warnDeprecated('node.ify');
			if (!opt) {
				opt = {};
			} else if (typeof opt === 'string') {
				opt = { soul: opt };
			} else if (typeof opt === 'function') {
				opt = { map: opt };
			}
			if (opt.map) {
				opt.node = opt.map.call(context, object, undefined, opt.node || {});
			}
			if ((opt.node = Node.soul.ify(opt.node || {}, opt))) {
				Type.obj.map(object, map, { o: opt, as: context });
			}
			return opt.node;
		};
		function map(value, key) {
			const opt = this.o;
			if (opt.map) {
				const mapped = opt.map.call(this.as, value, '' + key, opt.node);
				if (mapped === undefined) {
					Type.obj.del(opt.node, key);
				} else if (opt.node) {
					opt.node[key] = mapped;
				}
				return;
			}
			if (Val.is(value)) {
				opt.node[key] = value;
			}
		}
	})();

	Type.node = Type.node || Node;

	const State = Type.state;
	// The current state in base 36, usable as an id.
	State.lex = function () {
		warnDeprecated('state.lex');
		return State().toString(36).replace('.', '');
	};
	// Copies one property with its state from one node to another.
	State.to = function (from, key, to) {
		warnDeprecated('state.to');
		let value = (from || {})[key];
		if (Type.obj.is(value)) {
			value = Type.obj.copy(value);
		}
		return State.ify(to, key, State.is(from, key), value, Node.soul(from));
	};
	(function () {
		// State.map(node, state) stamps every key of a node with a state (default: now).
		// State.map(callback, state) returns a map function for Node.ify that does the same.
		State.map = function (callback, state, context) {
			let node;
			warnDeprecated('state.map');
			node = Type.obj.is((node = callback || state)) ? node : null;
			callback = Type.fn.is((callback = callback || state)) ? callback : null;
			if (node && !callback) {
				state = Type.num.is(state) ? state : State();
				node[Node._] = node[Node._] || {};
				Type.obj.map(node, map, { o: node, s: state });
				return node;
			}
			context = context || (Type.obj.is(state) ? state : undefined);
			state = Type.num.is(state) ? state : State();
			return function (value, key, node, opt) {
				if (!callback) {
					map.call({ o: node, s: state }, value, key);
					return value;
				}
				callback.call(context || this || {}, value, key, node, opt);
				if (Type.obj.has(node, key) && node[key] === undefined) {
					return;
				}
				map.call({ o: node, s: state }, value, key);
			};
		};
		function map(value, key) {
			if (Node._ === key) {
				return;
			}
			State.ify(this.o, key, this.s);
		}
	})();

	const Graph = {};
	(function () {
		// True if every property is a valid node stored under its own soul. Also calls
		// callback(node, soul, walkNode) for each node and propertyCallback for each property.
		Graph.is = function (graph, callback, propertyCallback, context) {
			warnDeprecated('graph.is');
			if (!graph || !Type.obj.is(graph) || Type.obj.empty(graph)) {
				return false;
			}
			return !Type.obj.map(graph, map, { cb: callback, fn: propertyCallback, as: context });
		};
		function map(node, soul) {
			// Returning true stops the loop and means "invalid".
			if (!node || soul !== Node.soul(node) || !Node.is(node, this.fn, this.as)) {
				return true;
			}
			if (!this.cb) {
				return;
			}
			walkNode.n = node;
			walkNode.as = this.as; // shared by all calls, but they run one after another
			this.cb.call(walkNode.as, node, soul, walkNode);
		}
		function walkNode(callback) {
			// Lets a node callback visit the properties of its node.
			if (callback) {
				Node.is(walkNode.n, callback, walkNode.as);
			}
		}
	})();
	// Graph.ify(obj, env|soul|mapFn, as): walk a nested plain object and emit
	// a flat graph {soul: node}, replacing every nested object with a link
	// {'#': soul}. env.seen breaks cycles (same object -> same node); souls
	// come from existing obj._['#'], env.soul for the root, or text_random().
	// Invalid values (arrays, functions, ...) set env.err unless env.invalid
	// converts them. Returns env.graph; env.root is the root node.
	(function () {
		Graph.ify = function (object, env, context) {
			warnDeprecated('graph.ify');
			const current = { path: [], obj: object };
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
				current.link = Val.link.ify(env.soul);
			}
			env.shell = (context || {}).shell;
			env.graph = env.graph || {};
			env.seen = env.seen || [];
			env.as = env.as || context;
			toNode(env, current);
			env.root = current.node;
			return env.graph;
		};
		function toNode(env, current) {
			const existing = findSeen(env, current);
			if (existing) {
				return existing;
			}
			current.env = env;
			current.soul = setSoul;
			if (Node.ify(current.obj, map, current)) {
				current.link = current.link || Val.link.ify(Node.soul(current.node));
				if (current.obj !== env.shell) {
					env.graph[Val.link.is(current.link)] = current.node;
				}
			}
			return current;
		}
		function map(value, key, node) {
			const current = this;
			const env = current.env;
			let validity;
			if (Node._ === key && Type.obj.has(value, Val.link._)) {
				return node._;
			}
			validity = validate(value, key, node, current, env);
			if (!validity) {
				return;
			}
			if (!key) {
				current.node = current.node || node || {};
				if (Type.obj.has(value, Node._) && Node.soul(value)) {
					current.node._ = Type.obj.copy(value._);
				}
				current.node = Node.soul.ify(current.node, Val.link.is(current.link));
				current.link = current.link || Val.link.ify(Node.soul(current.node));
			}
			let candidate = env.map;
			if (candidate) {
				candidate.call(env.as || {}, value, key, node, current);
				if (Type.obj.has(node, key)) {
					value = node[key];
					if (value === undefined) {
						Type.obj.del(node, key);
						return;
					}
					validity = validate(value, key, node, current, env);
					if (!validity) {
						return;
					}
				}
			}
			if (!key) {
				return current.node;
			}
			if (validity === true) {
				return value;
			}
			candidate = toNode(env, { obj: value, path: current.path.concat(key) });
			if (!candidate.node) {
				return;
			}
			return candidate.link;
		}
		function setSoul(id) {
			const current = this;
			const previousSoul = Val.link.is(current.link);
			const graph = current.env.graph;
			current.link = current.link || Val.link.ify(id);
			current.link[Val.link._] = id;
			if (current.node && current.node[Node._]) {
				current.node[Node._][Val.link._] = id;
			}
			if (Type.obj.has(graph, previousSoul)) {
				graph[id] = graph[previousSoul];
				Type.obj.del(graph, previousSoul);
			}
		}
		function validate(value, key, node, current, env) {
			if (Val.is(value)) {
				return true;
			}
			if (Type.obj.is(value)) {
				return 1;
			}
			const handleInvalid = env.invalid;
			if (handleInvalid) {
				value = handleInvalid.call(env.as || {}, value, key, node);
				return validate(value, key, node, current, env);
			}
			env.err = "Invalid value at '" + current.path.concat(key).join('.') + "'!";
			if (Type.list.is(value)) {
				env.err += ' Use `.set(item)` instead of an Array.';
			}
		}
		function findSeen(env, current) {
			const entries = env.seen;
			let i = entries.length;
			while (i--) {
				const entry = entries[i];
				if (current.obj === entry.obj) {
					return entry;
				}
			}
			entries.push(current);
		}
	})();
	Graph.node = function (node) {
		warnDeprecated('graph.node');
		const soul = Node.soul(node);
		if (!soul) {
			return;
		}
		return Type.obj.put({}, soul, node);
	};
	(function () {
		Graph.to = function (graph, rootSoul, opt) {
			warnDeprecated('graph.to');
			if (!graph) {
				return;
			}
			const object = {};
			opt = opt || { seen: {} };
			Type.obj.map(graph[rootSoul], map, { obj: object, graph, opt });
			return object;
		};
		function map(value, key) {
			if (Node._ === key) {
				if (Type.obj.empty(value, Val.link._)) {
					return;
				}
				this.obj[key] = Type.obj.copy(value);
				return;
			}
			const linkedSoul = Val.link.is(value);
			if (!linkedSoul) {
				this.obj[key] = value;
				return;
			}
			const seenObject = this.opt.seen[linkedSoul];
			if (seenObject) {
				this.obj[key] = seenObject;
				return;
			}
			this.obj[key] = this.opt.seen[linkedSoul] = Graph.to(this.graph, linkedSoul, this.opt);
		}
	})();

	Type.graph = Type.graph || Graph;
})();
