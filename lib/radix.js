// gun/lib/radix.js — in-memory radix tree (prefix-compressed, sorted key/value).
//
// Radix() returns `radix`, a function that is both reader and writer:
//   radix(key, value)   store value under key
//   radix(key)          exact match -> the value (radix.unit = 1);
//                       key is only a prefix -> the subtree below it
//                       (radix.unit = 0); nothing -> undefined
//   radix('')           the whole tree
// The tree lives in radix.$ as nested null-prototype objects: each property is
// a piece of key, and the value of a complete key sits at the property ''.
// radix.last is the greatest key written so far.
// Radix.map(radix|tree, callback, options) walks keys in sorted order.
// Radix.object(object, callback) iterates own properties.
//
// Loading: required by lib/radisk.js, or a <script> before it (window.Radix).
// Exports: module.exports = Radix / window.Radix (an existing one is kept).
// Gotcha: keys may come from the network, so names such as "__proto__" must
// stay ordinary data. Hence the null prototypes, hasOwn checks and setOwn().
(function () {
	let sortSymbol;
	let sortCache;
	let each;
	let objectProto;
	let hasOwn;

	function Radix() {
		let radix;
		// Iterative descent: each turn of the outer loop consumes one edge of the
		// tree. `tree` is only passed to start below the root.
		radix = function (key, value, tree) {
			let result;
			let lastIndex;
			radix.unit = 0;
			const first = !tree;
			let child;
			if (first && value !== undefined) {
				radix.last = '' + key < radix.last ? radix.last : '' + key;
				dropSortCache(radix.$);
			}
			tree = tree || radix.$ || (radix.$ = Object.create(null));
			while (true) {
				if (!key && Object.keys(tree).length) {
					return tree;
				}
				key = '' + key;
				let charIndex = 0;
				lastIndex = key.length - 1;
				let prefix = key[charIndex];
				child = undefined;
				result = undefined;
				// Grow `prefix` until it names an edge of this node (or the key runs out).
				while (
					(!(hasOwn.call(tree, prefix) && (child = tree[prefix])) ||
						typeof child !== 'object' ||
						child === objectProto) &&
					charIndex < lastIndex
				) {
					prefix += key[++charIndex];
				}
				if (child && (!hasOwn.call(tree, prefix) || typeof child !== 'object' || child === objectProto)) {
					child = undefined;
				}
				// No edge is a prefix of the key. Look for an edge that shares its first
				// characters: a write splits that edge in two, a read of a shorter prefix
				// collects the rest of the edge into `result`.
				if (!child) {
					if (
						!each(tree, (subtree, edge) => {
							let split = 0;
							let commonPrefix = '';
							if ((edge || '').length) {
								while (split < edge.length && edge[split] == key[split]) {
									commonPrefix += edge[split++];
								}
							}
							if (commonPrefix) {
								if (value === undefined) {
									if (split <= lastIndex) {
										return;
									}
									setOwn(result || (result = Object.create(null)), edge.slice(split), subtree);
									return subtree;
								}
								// Replace the edge by the common part, holding the old remainder and the
								// new remainder. `split` changes from an offset to that new remainder.
								const branch = Object.create(null);
								setOwn(branch, edge.slice(split), subtree);
								split = key.slice(split);
								if (split === '') {
									branch[''] = value;
								} else {
									setOwn(branch, split, Object.create(null))[''] = value;
								}
								setOwn(tree, commonPrefix, branch);
								if (Radix.debug && '' + commonPrefix === 'undefined') {
									console.log(0, commonPrefix);
									debugger;
								}
								delete tree[edge];
								dropSortCache(tree);
								return true;
							}
						})
					) {
						if (value === undefined) {
							return;
						}
						const nextNode =
							hasOwn.call(tree, prefix) &&
							tree[prefix] &&
							typeof tree[prefix] === 'object' &&
							tree[prefix] !== objectProto
								? tree[prefix]
								: (dropSortCache(tree), setOwn(tree, prefix, Object.create(null)));
						nextNode[''] = value;
						if (Radix.debug && '' + prefix === 'undefined') {
							console.log(1, prefix);
							debugger;
						}
					}
					if (value === undefined) {
						return result;
					}
					return;
				}
				if (charIndex == lastIndex) {
					if (value === undefined) {
						result = child[''];
						return result === undefined ? child : (radix.unit = 1) && result;
					}
					child[''] = value;
					return;
				}
				if (value !== undefined) {
					dropSortCache(child);
				}
				key = key.slice(++charIndex);
				tree = child;
			}
		};
		return radix;
	}

	// Sorted property names of a node, cached per node (WeakMap, or a hidden
	// symbol property where WeakMap is missing). Writers must dropSortCache().
	function keys(tree, reverse) {
		let sorted = sortCache ? sortCache.get(tree) : sortSymbol ? tree[sortSymbol] : null;
		if (!sorted) {
			sorted = Object.keys(tree).sort();
			if (sortCache) {
				sortCache.set(tree, sorted);
			} else if (sortSymbol) {
				Object.defineProperty(tree, sortSymbol, { value: sorted, configurable: true, writable: true });
			}
		}
		return reverse ? sorted.slice(0).reverse() : sorted;
	}

	// Walk a tree in key order, using an explicit stack instead of recursion so
	// deep trees cannot overflow the call stack.
	// callback(value, fullKey, edge, path): `path` is the array of edges above
	// this one; returning anything but undefined stops the walk and is returned.
	// options: start / end (inclusive bounds), reverse, branch (also call back,
	// with value undefined, for nodes without a value). `true` = {branch: true}.
	// `path` can be given as the array of edges leading to the tree.
	Radix.map = function rap(radix, callback, options, path) {
		let inRange;
		let result;
		let fullKey;
		let tree;
		let key;
		const rootNode = typeof radix === 'function' ? radix.$ || Object.create(null) : radix;
		if (!rootNode) {
			return;
		}
		if (typeof rootNode === 'string' || typeof rootNode === 'number' || typeof rootNode === 'boolean') {
			if (Radix.debug) {
				throw ['BUG:', radix, callback, options, path];
			}
			return;
		}
		path = path || [];
		options = options === true ? { branch: true } : options || {};
		const reverse = options.reverse;
		const start = options.start;
		const end = options.end;
		const LAST_CHAR = '\uffff';
		const hasStart = start !== undefined;
		const hasEnd = end !== undefined;
		const includeBranches = options.branch;
		// Frame: t node, k its sorted keys, i next key index, b full key of the
		// node, m 1 = children of key i-1 are done, report that key now (reverse).
		const stack = [
			{ t: rootNode, k: keys(rootNode, reverse), i: 0, b: path.length ? path.join('') : '', m: 0 }
		];
		while (stack.length) {
			const frame = stack[stack.length - 1];
			if (frame.m) {
				key = frame.k[frame.i - 1];
				tree = frame.t[key];
				fullKey = frame.b + key;
				frame.m = 0;
				path.pop();
				result = tree[''];
				if (result !== undefined) {
					inRange = 1;
					if (hasStart && fullKey < (start || '')) {
						inRange = 0;
					}
					if (hasEnd && fullKey > (end || LAST_CHAR)) {
						inRange = 0;
					}
					if (inRange && (result = callback(result, fullKey, key, path)) !== undefined) {
						return result;
					}
				} else if (includeBranches && (result = callback(undefined, fullKey, key, path)) !== undefined) {
					return result;
				}
				continue;
			}
			if (frame.i >= frame.k.length) {
				stack.pop();
				if (stack.length && !reverse) {
					path.pop();
				}
				continue;
			}
			key = frame.k[frame.i++];
			tree = frame.t[key];
			if (!tree || key === '' || tree === objectProto) {
				continue;
			}
			fullKey = frame.b + key;
			// Skip whole subtrees that lie outside start..end.
			if (hasStart && fullKey < (start || '').slice(0, fullKey.length)) {
				continue;
			}
			if (hasEnd && (end || LAST_CHAR) < fullKey) {
				continue;
			}
			if (reverse) {
				// Children sort after their parent, so in reverse they come first.
				frame.m = 1;
				path.push(key);
				if (typeof tree === 'object') {
					stack.push({ t: tree, k: keys(tree, reverse), i: 0, b: fullKey, m: 0 });
				}
				continue;
			}
			result = tree[''];
			if (result !== undefined) {
				inRange = 1;
				if (hasStart && fullKey < (start || '')) {
					inRange = 0;
				}
				if (hasEnd && fullKey > (end || LAST_CHAR)) {
					inRange = 0;
				}
				if (inRange && (result = callback(result, fullKey, key, path)) !== undefined) {
					return result;
				}
			} else if (includeBranches && (result = callback(undefined, fullKey, key, path)) !== undefined) {
				return result;
			}
			if (typeof tree === 'object') {
				path.push(key);
				stack.push({ t: tree, k: keys(tree, reverse), i: 0, b: fullKey, m: 0 });
			}
		}
	};

	(function (name, exports) {
		if (typeof window !== 'undefined') {
			window[name] = window[name] || exports;
		}
		try {
			module.exports = exports;
		} catch (e) {}
	})('Radix', Radix);
	objectProto = Object.prototype;
	hasOwn = objectProto.hasOwnProperty;
	sortCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
	sortSymbol = !sortCache && typeof Symbol === 'function' ? Symbol('sort') : null;
	// Forget the cached key order of a node whose keys are about to change.
	function dropSortCache(tree) {
		if (!tree) {
			return;
		}
		if (sortCache) {
			sortCache.delete(tree);
		} else if (sortSymbol && tree[sortSymbol]) {
			delete tree[sortSymbol];
		}
	}
	// Assign a property; "__proto__" needs defineProperty to become plain data.
	// Returns the value.
	function setOwn(tree, key, value) {
		if (key === '__proto__') {
			Object.defineProperty(tree, key, {
				value: value,
				writable: true,
				enumerable: true,
				configurable: true
			});
		} else {
			tree[key] = value;
		}
		return value;
	}
	// callback(value, key) for each own property; stops at and returns the first
	// result that is not undefined.
	each = Radix.object = function (object, callback, result) {
		for (const key in object) {
			if (!(object.hasOwnProperty === hasOwn ? object.hasOwnProperty(key) : hasOwn.call(object, key))) {
				continue;
			}
			result = callback(object[key], key);
			if (result !== undefined) {
				return result;
			}
		}
	};
})();
