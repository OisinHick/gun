(function () {
	// gun/lib/ignore.js — gitignore-style path/host matcher (".cdnignore").
	//
	// Not part of the storage/sync data path: it decides which files the
	// built-in HTTP/CDN server may expose and which hosts are fenced.
	// ignore(text, extra) compiles rules and returns {has, pre, item}:
	//   has(at, file)  true if absolute `file` is ignored relative to at.pre
	//                  (at = {base, pre}); files OUTSIDE at.pre count as
	//                  ignored (fail closed); at.base itself never is.
	//   pre(at, abs)   the '/'-joined path of abs below at.pre ('' for base).
	//   item(name, sub) test a single name, optionally under relative `sub`.
	// ignore.file(paths, extra) stats the first existing file in `paths`,
	// reads it and compiles it, cached by path|mtime|size|extra (64 entries).
	// Also exported: ignore.parse (text -> rule list) and ignore.glob (the
	// single-segment wildcard matcher `globMatch`).
	//
	// Loading/consumers (verified by grep): lib/serve.js (rule() builds the
	// .cdnignore + BAN rules used by lib/cdn/safe.js and lib/cdn/send.js),
	// lib/fence.js (host allow/deny via rule.item), lib/cdn/mig.js.
	//
	// Rule semantics: one pattern per line, '#' comments, '!' negation,
	// trailing '/' = directory, leading '/' or './' anchors to the root,
	// '*' and '?' within a segment, '**' across segments. Matching is
	// case-insensitive and ignores how accents are encoded (NFC or NFD). Character classes ('[a-z]')
	// are not supported: brackets are literal. A pattern with no '/' matches any path segment; a literal or '/'-terminated path pattern also matches
	// everything beneath it (make() appends '**').
	// `extra` (string with commas, array, or object of truthy keys) adds rules
	// with shorthand: '.ext' -> '*.ext'; a bare word 'foo' -> both '*.foo' and
	// 'foo'; anything containing '/', '*' or '?' is a normal pattern.
	//
	// Compilation splits rules for speed: every rule up to the LAST negation
	// goes in `orderedRules` (evaluated in order, last match wins, like git);
	// later rules are bucketed into `extensions` (pure '*.ext'), `literalNames`
	// (literal segment names) and `otherRules` (other globs, any hit = ignored).
	// `opsAllDot`/`restAllDot` record that all those rules start with '.',
	// letting paths with no dot-segment skip them. Results are memoized per
	// relative path (cleared at 2048).
	// Note: the `extensions`/`literalNames` fast paths do not consult the rule's
	// `dir` flag, so 'build/' there also matches a FILE named build (stricter than git).
	const fs = require('fs');
	const path = require('path');
	const hasOwn = Object.prototype.hasOwnProperty;
	const sep = path.sep;
	const NOT_ASCII = /[^\x00-\x7f]/;
	let cache = Object.create(null);
	let cacheCount = 0;

	// Compile rule text (plus optional `extra` shorthand rules) into a matcher; see the header.
	function ignore(text, extra) {
		const rules = parse(text);
		addExtra(extra, rules);
		const extensions = Object.create(null);
		const literalNames = Object.create(null);
		let hasExtensions = false;
		let hasNames = false;
		const orderedRules = [];
		const otherRules = [];
		let lastNegation = -1;
		let opsAllDot = true;
		let restAllDot = true;
		let i;
		let memo = Object.create(null);
		let memoSize = 0;
		for (i = 0; i < rules.length; i++) {
			if (rules[i].neg) {
				lastNegation = i;
			}
		}
		for (i = 0; i < rules.length; i++) {
			const rule = rules[i];
			if (i <= lastNegation) {
				orderedRules.push(rule);
				if (!rule.neg && rule.raw[0] !== '.') {
					opsAllDot = false;
				}
				continue;
			}
			const pattern = rule.raw;
			// A pure '*.ext' rule: one lookup by extension.
			if (
				rule.seg &&
				pattern.slice(0, 2) === '*.' &&
				pattern.length > 2 &&
				pattern.indexOf('*', 1) < 0 &&
				pattern.indexOf('?') < 0 &&
				pattern.indexOf('.', 2) < 0
			) {
				extensions[pattern.slice(1)] = 1;
				hasExtensions = true;
				continue;
			}
			// A literal name: one lookup per path segment.
			if (rule.seg && pattern.indexOf('*') < 0 && pattern.indexOf('?') < 0) {
				literalNames[pattern] = 1;
				hasNames = true;
				continue;
			}
			otherRules.push(rule);
			if (pattern[0] !== '.') {
				restAllDot = false;
			}
		}
		const hasPatterns = !!(orderedRules.length || otherRules.length);
		return Object.assign(Object.create(null), {
			has: function (at, file) {
				if (!file || file === at.base) {
					return false;
				}
				if (file.indexOf(at.pre) !== 0) {
					return true;
				}
				const relative = file.slice(at.pre.length);
				return check(sep === '/' ? relative : relative.split(sep).join('/'));
			},
			pre: function (at, absolute) {
				if (!absolute || absolute === at.base) {
					return '';
				}
				const relative = absolute.slice(at.pre.length);
				return sep === '/' ? relative : relative.split(sep).join('/');
			},
			item: function (text, sub) {
				const itemName = '' + (text || '');
				return check(sub ? sub + '/' + itemName : itemName);
			}
		});

		// Is this '/'-joined relative path ignored? Memoized.
		function check(relative) {
			const cached = memo[relative];
			if (cached !== undefined) {
				return cached;
			}
			let result = test(relative.toLowerCase());
			// The same name can be written in several ways, and a file system may accept all of them
			// (macOS). One hit is enough, so that no spelling gets around a rule.
			if (!result && NOT_ASCII.test(relative)) {
				const composed = relative.normalize('NFC');
				result = test(composed.toLowerCase()) || test(composed.toUpperCase().toLowerCase());
			}
			return remember(relative, result);
		}
		// Fast path: extensions and literal names. `relative` is in lower case.
		function test(relative) {
			if (!relative) {
				return false;
			}
			const segments = relative.split('/');
			if (hasExtensions || hasNames) {
				for (let j = 0; j < segments.length; j++) {
					if (
						(hasNames && literalNames[segments[j]]) ||
						(hasExtensions && extensions[extensionOf(segments[j])])
					) {
						return true;
					}
				}
			}
			return hasPatterns && match(relative, segments);
		}
		// Slow path: test the ordered rules (last match wins), then the remaining globs.
		function match(relative, segments) {
			let ignored = false;
			const noDotSegment = relative[0] !== '.' && relative.indexOf('/.') < 0;
			let j;
			if (orderedRules.length && (!opsAllDot || !noDotSegment)) {
				for (j = 0; j < orderedRules.length; j++) {
					const rule = orderedRules[j];
					if (ruleHits(segments, rule)) {
						ignored = !rule.neg;
					}
				}
				if (ignored) {
					return true;
				}
			}
			if (otherRules.length && (!restAllDot || !noDotSegment)) {
				for (j = 0; j < otherRules.length; j++) {
					if (ruleHits(segments, otherRules[j])) {
						return true;
					}
				}
			}
			return false;
		}
		// Store a result in the memo and return it. Long paths are not stored, to bound memory.
		function remember(relative, result) {
			if (relative.length > 256) {
				return result;
			}
			if (memoSize >= 2048) {
				memo = Object.create(null);
				memoSize = 0;
			}
			memoSize++;
			return (memo[relative] = result);
		}
	}

	// Compile the first file of `files` that exists; without one, only the `extra` rules apply.
	ignore.file = function (files, extra) {
		const list = Array.isArray(files) ? files : [files];
		let foundFile = '';
		let modifiedAt = 0;
		let fileSize = 0;
		let i;
		let text = '';
		for (i = 0; i < list.length; i++) {
			if (!list[i]) {
				continue;
			}
			try {
				const stat = fs.statSync(list[i]);
				if (stat && stat.isFile()) {
					foundFile = list[i];
					modifiedAt = +stat.mtimeMs || +stat.mtime || 0;
					fileSize = +stat.size || 0;
					break;
				}
			} catch (error) {}
		}
		const key = foundFile + '|' + modifiedAt + '|' + fileSize + '|' + signature(extra);
		if (cache[key]) {
			return cache[key];
		}
		if (foundFile) {
			try {
				text = fs.readFileSync(foundFile, 'utf8');
			} catch (error) {
				// The rules are unknown, so ignore everything. Not cached: the next call tries again.
				console.log('Cannot read ' + foundFile + ', everything is ignored:', error.message);
				return ignore('*', extra);
			}
		}
		const compiled = ignore(text, extra);
		if (cacheCount >= 64) {
			cache = Object.create(null);
			cacheCount = 0;
		}
		cacheCount++;
		return (cache[key] = compiled);
	};

	ignore.parse = parse;
	ignore.glob = globMatch;
	module.exports = ignore;

	// Rule text -> list of rule objects, see make().
	function parse(text) {
		const lines = ('' + (text || '')).split('\n');
		const list = [];
		let i;
		let line;
		let isSeg;
		for (i = 0; i < lines.length; i++) {
			line = lines[i].trim();
			if (!line || line[0] === '#') {
				continue;
			}
			const negated = line[0] === '!';
			if (negated) {
				line = line.slice(1);
			}
			if (!line) {
				continue;
			}
			const dirOnly = line.slice(-1) === '/';
			if (dirOnly) {
				line = line.slice(0, -1);
			}
			if (line.indexOf('./') === 0) {
				line = line.slice(2);
				isSeg = false;
			} else if (line[0] === '/') {
				line = line.slice(1);
				isSeg = false;
			} else {
				isSeg = line.indexOf('/') < 0;
			}
			if (!line) {
				continue;
			}
			const rule = make(line, negated, isSeg, dirOnly);
			if (rule) {
				list.push(rule);
			}
		}
		return list;
	}

	// Append the shorthand rules in `extra` to `rules`.
	function addExtra(extra, rules) {
		if (extra) {
			add(extra);
		}

		function add(value) {
			if (!value) {
				return;
			}
			if (typeof value === 'string') {
				const list = value.split(',');
				for (let j = 0; j < list.length; j++) {
					addShorthand(list[j]);
				}
				return;
			}
			if (Array.isArray(value)) {
				for (let j = 0; j < value.length; j++) {
					add(value[j]);
				}
				return;
			}
			if (typeof value === 'object') {
				for (const key in value) {
					if (hasOwn.call(value, key) && value[key]) {
						addShorthand(key);
					}
				}
				return;
			}
			addShorthand(value);
		}
		// One shorthand word: '.ext', a path or glob, 'name.ext', or a bare word.
		function addShorthand(raw) {
			const word = ('' + (raw || '')).trim().toLowerCase();
			let rule;
			let pattern;
			if (!word) {
				return;
			}
			if (word[0] === '.' && word[1] !== '/') {
				rule = make('*' + word, false, true, false);
				if (rule) {
					rules.push(rule);
				}
				return;
			}
			if (word.indexOf('/') >= 0 || word.indexOf('*') >= 0 || word.indexOf('?') >= 0) {
				const dirOnly = word.slice(-1) === '/';
				pattern = dirOnly ? word.slice(0, -1) : word;
				const anchored = pattern.indexOf('./') === 0 || pattern[0] === '/';
				if (pattern.indexOf('./') === 0) {
					pattern = pattern.slice(2);
				} else if (pattern[0] === '/') {
					pattern = pattern.slice(1);
				}
				if (pattern && (rule = make(pattern, false, !anchored && pattern.indexOf('/') < 0, dirOnly))) {
					rules.push(rule);
				}
				return;
			}
			if (word.indexOf('.') >= 0) {
				rule = make(word, false, true, false);
				if (rule) {
					rules.push(rule);
				}
				return;
			}
			rule = make('*.' + word, false, true, false);
			if (rule) {
				rules.push(rule);
			}
			rule = make(word, false, true, false);
			if (rule) {
				rules.push(rule);
			}
		}
	}

	// Build one rule {raw, neg, seg, dir, pat, pats}: `seg` rules match any single segment with `pat`;
	// path rules match the whole path with the segment list `pats`. Returns null for an empty pattern.
	function make(raw, negated, isSeg, dirOnly) {
		const pattern = ('' + raw).normalize('NFC').toLowerCase();
		let i;
		if (isSeg) {
			const packed = collapseStars(pattern);
			return packed
				? { raw: pattern, neg: !!negated, seg: true, dir: !!dirOnly, pat: packed, pats: null }
				: null;
		}
		const parts = pattern.split('/');
		const pats = [];
		for (i = 0; i < parts.length; i++) {
			let part = parts[i];
			if (!part) {
				continue;
			}
			part = part === '**' ? '**' : collapseStars(part);
			if (part === '**' && pats[pats.length - 1] === '**') {
				continue;
			}
			pats.push(part);
		}
		if (!pats.length) {
			return null;
		}
		// A trailing '**' must match at least one segment. Directory rules, and literal paths that
		// are not negated, also cover everything beneath them.
		if (pats[pats.length - 1] === '**' && pats.length > 1) {
			pats[pats.length - 1] = '*';
			pats.push('**');
		} else if (
			(dirOnly || (!negated && pattern.indexOf('*') < 0 && pattern.indexOf('?') < 0)) &&
			pats[pats.length - 1] !== '**'
		) {
			pats.push('**');
		}
		return { raw: pattern, neg: !!negated, seg: false, dir: !!dirOnly, pat: '', pats };
	}

	// Collapse runs of '*' into one.
	function collapseStars(pattern) {
		let out = '';
		let i;
		let afterStar = 0;
		for (i = 0; i < pattern.length; i++) {
			const char = pattern[i];
			if (char === '*') {
				if (!afterStar) {
					out += char;
					afterStar = 1;
				}
			} else {
				out += char;
				afterStar = 0;
			}
		}
		return out;
	}

	// Does `rule` match this path, given as a list of segments?
	function ruleHits(segments, rule) {
		if (!rule.seg) {
			return pathMatch(rule.pats, segments);
		}
		for (let j = 0; j < segments.length; j++) {
			if (globMatch(rule.pat, segments[j])) {
				return true;
			}
		}
		return false;
	}

	// Wildcard match ('*' and '?') of one segment, with backtracking to the last '*'.
	function globMatch(pattern, text) {
		let patternAt = 0;
		let textAt = 0;
		const patternLength = pattern.length;
		const textLength = text.length;
		let starAt = -1;
		let retryAt = 0;
		while (textAt < textLength) {
			if (patternAt < patternLength && (pattern[patternAt] === '?' || pattern[patternAt] === text[textAt])) {
				patternAt++;
				textAt++;
			} else if (patternAt < patternLength && pattern[patternAt] === '*') {
				starAt = patternAt++;
				retryAt = textAt;
			} else if (starAt >= 0) {
				patternAt = starAt + 1;
				textAt = ++retryAt;
			} else {
				return false;
			}
		}
		while (patternAt < patternLength && pattern[patternAt] === '*') {
			patternAt++;
		}
		return patternAt === patternLength;
	}

	// The same algorithm one level up: '**' spans any number of path segments.
	function pathMatch(patterns, segments) {
		let patternAt = 0;
		let segmentAt = 0;
		const patternCount = patterns.length;
		const segmentCount = segments.length;
		let starAt = -1;
		let retryAt = 0;
		while (segmentAt < segmentCount) {
			if (patternAt < patternCount && patterns[patternAt] === '**') {
				starAt = patternAt++;
				retryAt = segmentAt;
			} else if (patternAt < patternCount && globMatch(patterns[patternAt], segments[segmentAt])) {
				patternAt++;
				segmentAt++;
			} else if (starAt >= 0) {
				patternAt = starAt + 1;
				segmentAt = ++retryAt;
			} else {
				return false;
			}
		}
		while (patternAt < patternCount && patterns[patternAt] === '**') {
			patternAt++;
		}
		return patternAt === patternCount;
	}

	// Extension with its dot ('.js'), or '' when there is none.
	function extensionOf(segment) {
		const dotAt = segment.lastIndexOf('.');
		return dotAt < 0 ? '' : segment.slice(dotAt);
	}

	// Stable text form of `extra`, used in the cache key.
	function signature(value) {
		let i;
		if (!value) {
			return '';
		}
		if (typeof value === 'string') {
			return value;
		}
		if (Array.isArray(value)) {
			const parts = [];
			for (i = 0; i < value.length; i++) {
				parts.push(signature(value[i]));
			}
			return '[' + parts.join(',') + ']';
		}
		if (typeof value === 'object') {
			const keys = Object.keys(value).sort();
			const parts = [];
			for (i = 0; i < keys.length; i++) {
				if (value[keys[i]]) {
					parts.push(keys[i] + ':' + signature(value[keys[i]]));
				}
			}
			return '{' + parts.join(',') + '}';
		}
		return '' + value;
	}
})();
