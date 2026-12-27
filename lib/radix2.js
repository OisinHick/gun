// gun/lib/radix2.js — older, recursive variant of lib/radix.js.
//
// Same idea and calling convention: Radix() returns a function that writes with
// (key, value) and reads with (key); the tree is in radix.$, values sit at the
// property ''. Radix.map(radix|tree, callback, options) walks in sorted order.
// Nothing in this repository loads it; lib/radisk.js uses lib/radix.js.
//
// Loading: require() or a <script> after gun.js (sets window.Radix).
(function () {
	const emptyObject = {};
	// Nodes have no prototype, because keys such as "__proto__" and "constructor" are ordinary data.
	const newNode = () => Object.create(null);
	// Control character, unlikely to be the start of a real key.
	const sortCacheKey = String.fromCharCode(24);

	// Calls callback(value, key) for each property. Any result but undefined stops and is returned.
	function objectMap(object, callback) {
		for (const key of Object.keys(object)) {
			const result = callback(object[key], key);
			if (result !== undefined) {
				return result;
			}
		}
	}

	function Radix() {
		let radix;
		// Read (value undefined) or write one key. `tree` is the node to start at,
		// used by the recursive call at the end.
		radix = function (key, value, tree) {
			let result;
			key = '' + key;
			if (!tree && value !== undefined) {
				radix.last = key < radix.last ? radix.last : key;
				delete (radix.$ || {})[sortCacheKey];
			}
			tree = tree || radix.$ || (radix.$ = newNode());
			if (!key && Object.keys(tree).length) {
				return tree;
			}
			let charIndex = 0;
			const lastIndex = key.length - 1;
			let prefix = key[charIndex];
			let child;
			while (!(child = tree[prefix]) && charIndex < lastIndex) {
				prefix += key[++charIndex];
			}
			radix.at = tree; // the node of the last lookup, for external access
			if (!child) {
				if (
					// No edge is a prefix of the key: look for one sharing its first
					// characters. A write splits it, a read of a shorter prefix collects the
					// rest of the edge in `result`.
					!objectMap(tree, (subtree, edge) => {
						let split = 0;
						let commonPrefix = '';
						if ((edge || '').length) {
							while (edge[split] == key[split]) {
								commonPrefix += edge[split++];
							}
						}
						if (commonPrefix) {
							if (value === undefined) {
								if (split <= lastIndex) {
									return;
								}
								return ((result || (result = newNode()))[edge.slice(split)] = subtree);
							}
							const branch = newNode();
							branch[edge.slice(split)] = subtree;
							split = key.slice(split);
							if (split === '') {
								branch[''] = value;
							} else {
								(branch[split] = newNode())[''] = value;
							}
							tree[commonPrefix] = branch;
							delete tree[edge];
							return true;
						}
					})
				) {
					if (value === undefined) {
						return;
					}
					(tree[prefix] || (tree[prefix] = newNode()))[''] = value;
				}
				if (value === undefined) {
					return result;
				}
			} else if (charIndex == lastIndex) {
				if (value === undefined) {
					result = child[''];
					return result === undefined ? child : result;
				}
				child[''] = value;
			} else {
				if (value !== undefined) {
					delete child[sortCacheKey];
				}
				return radix(key.slice(++charIndex), value, child);
			}
		};
		return radix;
	}

	// Walk in key order: callback(value, fullKey, edge, path). Any result but
	// undefined stops the walk and is returned. options: start / end (inclusive),
	// reverse, branch (also report nodes without a value); `true` = {branch: true}.
	Radix.map = function map(radix, callback, options, path) {
		let result;
		path = path || [];
		const rootNode = typeof radix === 'function' ? radix.$ || {} : radix;
		if (!rootNode) {
			return;
		}
		// Sorted keys are cached on the node, as the `sort` property of a function
		// stored under sortCacheKey (a function is skipped by JSON.stringify).
		let keys =
			(rootNode[sortCacheKey] || emptyObject).sort ||
			(rootNode[sortCacheKey] = (function $() {
				$.sort = Object.keys(rootNode).sort();
				return $;
			})()).sort;
		options = options === true ? { branch: true } : options || {};
		if (options.reverse) {
			keys = keys.slice().reverse();
		}
		const start = options.start;
		const end = options.end;
		let i = 0;
		const keyCount = keys.length;
		for (; i < keyCount; i++) {
			const key = keys[i];
			const tree = rootNode[key];
			if (!tree || key === '' || sortCacheKey === key) {
				continue;
			}
			const childPath = path.slice();
			childPath.push(key);
			const fullKey = childPath.join('');
			if (start !== undefined && fullKey < (start || '').slice(0, fullKey.length)) {
				continue;
			}
			if (end !== undefined && (end || '\uffff') < fullKey) {
				continue;
			}
			// Longer keys sort after this one, so in reverse they come first.
			if (options.reverse) {
				result = map(tree, callback, options, childPath);
				if (result !== undefined) {
					return result;
				}
			}
			const value = tree[''];
			const isInRange = start === undefined || fullKey >= start;
			if (value !== undefined ? isInRange : options.branch) {
				result = callback(value, fullKey, key, path);
				if (result !== undefined) {
					return result;
				}
			}
			if (!options.reverse) {
				result = map(tree, callback, options, childPath);
				if (result !== undefined) {
					return result;
				}
			}
		}
	};

	if (typeof window !== 'undefined') {
		window.Radix = Radix;
	} else {
		module.exports = Radix;
	}
})();
