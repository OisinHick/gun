// gun/lib/normalize.js — jQuery HTML sanitizer/normalizer ($.normalize).
//
// NOT a GUN-internals helper: gun.js and lib/*.js never call it. It cleans
// untrusted rich-text HTML (e.g. contenteditable content synced through
// GUN) before it is inserted into the page: examples/docs.html runs
// `$.normalize(data)` on every incoming document. Also script-tagged by
// examples/party.html and exercised by test/normalize/normalize.html.
// Browser-only; requires a global jQuery `$` at load time.
//
// API: $.normalize(html, customOptions?) -> normalized HTML string.
//   Recursive calls pass an internal `record` ({$, opt, tag, attr, ...})
//   instead of a string; only the top-level call returns a value.
//
// What "normalize" means (baseOpt):
//   - whitelist: only tags in `hierarchy` survive; others are unwrapped
//     (their children kept). em->i, strong->b, strike->s.
//   - attributes: only id/class/style plus per-tag extras (a[href],
//     img[src]); any attribute whose value, stripped of non [a-z:] chars,
//     contains "javascript:" or "vbscript:" is removed, and so is a data: link.
//   - nesting: tags may not appear inside themselves or their `exclude`
//     list; a lone child with a lower hierarchy index than its parent is
//     swapped outward (parentOrderWrap) so block tags wrap inline ones.
//   - adjacent identical inline tags with identical attributes merge (next);
//     leading/trailing spaces move up out of inline tags (moveSpaceUp);
//     empty, attribute-less non-void elements are removed.
// The mutators run as a work-list "state machine": every element starts in
// unstableList; a mutation re-queues the elements it affected until the
// list drains.
//
// Safety: the HTML is parsed in a separate document without scripts and network, so nothing in it can
// run or load before it is cleaned. Insert only the returned string into the page.
//
// customOptions is merged over baseOpt with $.extend(true, ...), so arrays such as `hierarchy` are
// merged by index: a shorter custom list keeps the tail of the default one.
(function () {
	// Records of the elements that still have to go through the mutators.
	const unstableList = [];

	// For attribute values: everything but letters and colons is stripped before looking for a script
	// URL, so spaces and control characters cannot hide it.
	const NOT_URL_LETTER = /[^a-z:]/gi;
	const SCRIPT_URL = /(java|vb)script:/i;

	// Clean `html` and return the result; recursive calls get a record and return nothing.
	$.normalize = function (html, customOptions) {
		html = html || '';
		let root$;
		const options =
			html.opt || (customOptions ? prepareOptTags($.extend(true, {}, baseOpt, customOptions)) : defaultOpt);
		if (!html.opt) {
			// first call
			unstableList.length = 0; // drop state from previous run (in case there has been error)
			root$ = parse(html);
		}
		// initial recursion
		(html.$ || root$).contents().each(function () {
			if (this.nodeType === 3) {
				this.textContent = this.textContent.replace(/^[ \n]+|[ \n]+$/g, ' ');
				return;
			}
			if (this.nodeType !== 1) {
				$(this).remove(); // a comment
				return;
			}
			const record = { $: $(this), opt: options };
			initTag(record);
			$.normalize(record);
		});
		if (root$) {
			stateMachine();
			return root$.html();
		}
	};

	// Parse in a document that has no window. $(html) would use the page itself, where
	// <img src=x onerror=...> runs at once, even when it is never inserted.
	function parse(html) {
		const root = document.implementation.createHTMLDocument('').createElement('div');
		root.innerHTML = html;
		const root$ = $(root);
		// jQuery cannot read the contents of a frame that has no window.
		root$.find('iframe').remove();
		// Fields hide properties of their form: <input name="attributes"> replaces form.attributes.
		root$.find('[name], [form]').removeAttr('name').removeAttr('form');
		root$.find('form [id]').removeAttr('id');
		// <b is="x"> keeps its `is` in the HTML even without the attribute, so make those anew.
		root$.find('[is]').each(function () {
			const plain = this.ownerDocument.createElement(this.localName);
			$.each($.makeArray(this.attributes), (index, { name, value }) => {
				if (name !== 'is') {
					$(plain).attr(name, value);
				}
			});
			$(this).replaceWith($(plain).append($(this).contents()));
		});
		return root$;
	}

	// hierarchy order matters: a tag's index is its `order` (prepareOptTags);
	// blockTag(record) is "order < order of 'a'", i.e. everything listed before 'a'.
	// mutate lists the looping mutators applied, in order, per element; a
	// mutator returning false stops the rest for that element (jQuery .each).
	const baseOpt = {
		hierarchy: [
			'div',
			'pre',
			'ol',
			'ul',
			'li',
			'h1',
			'h2',
			'h3',
			'h4',
			'h5',
			'h6',
			'p',
			'a', // block
			'b',
			'code',
			'i',
			'span',
			's',
			'sub',
			'sup',
			'u', // inline
			'br',
			'img'
		], // empty
		tags: {
			a: { attrs: { href: 1 }, exclude: { a: 1 } },
			b: { exclude: { b: 1, p: 1 } },
			br: { empty: 1 },
			i: { exclude: { i: 1, p: 1 } },
			img: { attrs: { src: 1 }, empty: 1 },
			span: { exclude: { p: 1, ul: 1, ol: 1, li: 1, br: 1 } },
			s: { space: 1 },
			u: { exclude: { u: 1, p: 1 }, space: 1 }
		},
		convert: {
			em: 'i',
			strong: 'b',
			strike: 's'
		},
		attrs: {
			id: 1,
			class: 1,
			style: 1
		},
		blockTag: function (record) {
			return record.opt.tags[record.tag].order < record.opt.tags.a.order;
		},
		mutate: [exclude, moveSpaceUp, next, parentOrderWrap]
	};

	const defaultOpt = prepareOptTags($.extend(true, {}, baseOpt));

	// Queue a record for another round of mutators, once.
	function addUnstable(record) {
		if (!record || record.unstable) {
			return;
		}
		unstableList.push(record);
		record.unstable = true;
	}

	function initTag(record) {
		// initial handling (container, convert, attributes):
		record.tag = tag(record.$);
		if (empty(record)) {
			return;
		}
		parseAndRemoveAttrs(record);
		convert(record);
		setAttrs(record);
		record.$[0].a = record; // link from the DOM element back to its record
		// state machine init
		unstableList.push(record);
		record.unstable = true;
		return record;
	}

	// Run the mutators on queued records until no record changes any more.
	function stateMachine() {
		let record;
		while ((record = unstableList.pop())) {
			record.unstable = false;
			$(record.opt.mutate).each((index, mutator) => {
				return mutator && mutator(record, addUnstable);
			});
		}
	}

	// Complete the options: give every tag its allowed attributes and its hierarchy `order`.
	function prepareOptTags(options) {
		// Without a prototype, so that names like 'constructor' are not found in them.
		const tags = (options.tags = Object.assign(Object.create(null), options.tags));
		options.convert = Object.assign(Object.create(null), options.convert);
		for (const name in tags) {
			if (options.hierarchy.indexOf(name) === -1) {
				throw Error('tag "' + name + '" is missing hierarchy definition');
			}
		}
		options.hierarchy.forEach((name) => {
			const tagOptions = tags[name] || (tags[name] = {});
			tagOptions.attrs = Object.assign(Object.create(null), tagOptions.attrs, options.attrs);
			tagOptions.order = options.hierarchy.indexOf(name);
		});
		return options;
	}

	// ELEMENT UTILS

	// Lower-case tag name of an element, or ''.
	function tag(element) {
		return (($(element)[0] || {}).nodeName || '').toLowerCase();
	}

	// The sibling node after (`forward`) or before the element, wrapped in jQuery.
	function joint(element, forward) {
		forward = (forward ? 'next' : 'previous') + 'Sibling';
		return $(($(element)[0] || {})[forward]);
	}

	// Attributes of an element as {name: value}. Removes those with a script URL from the element.
	// filter(value, name, element) may change a value, or drop it by returning undefined/false.
	function attrsAsObj(element, filter) {
		const attributes = {};
		element = $(element);
		if (element && element.length) {
			$(element[0].attributes || []).each((value, name) => {
				name = name.nodeName || name.name;
				value = element.attr(name);
				const letters = value.replace(NOT_URL_LETTER, '');
				if (SCRIPT_URL.test(letters) || (name === 'href' && /^data:/i.test(letters))) {
					element.removeAttr(name);
					return;
				}
				value = filter ? filter(value, name, element) : value;
				if (value !== undefined && value !== false) {
					attributes[name] = value;
				}
			});
		}
		return attributes;
	}

	function sameAttrs(a, b) {
		return JSON.stringify(a.attr) === JSON.stringify(b.attr);
	}

	// INITIAL MUTATORS

	// Move the allowed attributes into record.attr / record.attrs and strip all from the element.
	function parseAndRemoveAttrs(record) {
		record.attrs = [];
		const tagName = record.opt.convert[record.tag] || record.tag;
		const tagOptions = record.opt.tags[tagName];
		record.attr =
			tagOptions &&
			attrsAsObj(record.$, (value, name) => {
				record.$.removeAttr(name);
				if (tagOptions.attrs[name.toLowerCase()]) {
					record.attrs.push(name);
					return value;
				}
			});
	}

	// Write the kept attributes back, sorted, so equal elements get equal HTML.
	function setAttrs(record) {
		const setAttr = function (key, name) {
			const original = name;
			name = record.attrs ? name : key;
			const value = record.attrs ? record.attr[name.toLowerCase()] : original;
			record.$.attr(name, value);
		};
		if (record.attrs) {
			$(record.attrs.sort()).each(setAttr);
		} else {
			$.each(record.attr, setAttr);
		}
	}

	// Replace the element by its preferred tag, e.g. <strong> by <b>.
	function convert(record) {
		const newTag = record.opt.convert[record.tag];
		if (newTag) {
			record.tag = newTag.toLowerCase();
			// In the same document: in the page, content that is not cleaned yet could run.
			const converted$ = $(record.$[0].ownerDocument.createElement(record.tag));
			record.$.replaceWith(converted$.append(record.$.contents()));
			record.$ = converted$;
		}
	}

	// LOOPING (STATE MACHINE) MUTATORS

	// Unwrap a tag that is unknown or not allowed inside its parent. Returns false to stop the
	// other mutators for it.
	function exclude(record, addUnstable) {
		const tagOptions = record.opt.tags[record.tag];
		const parentOptions = record.opt.tags[tag(record.$.parent())];
		if (!tagOptions || (parentOptions && parentOptions.exclude && parentOptions.exclude[record.tag])) {
			const contents = record.$.contents();
			record.$.replaceWith(contents);
			if (contents.length === 1 && contents[0].a) {
				addUnstable(contents[0].a);
			}
			return false;
		}
	}

	// Move spaces at the edges of an inline element out of it.
	function moveSpaceUp(record, addUnstable) {
		const node = record.$[0];
		if (moveSpace(node, true) + moveSpace(node, false)) {
			// either front, back or both spaces moved
			let firstChild;
			if (node.textContent === '') {
				empty(record);
			} else if ((firstChild = record.$.contents()[0]) && firstChild.a) {
				parentOrderWrap(firstChild.a, addUnstable);
			}
		}
	}

	// Move the space at one edge of `node`; returns 1 if it moved, else 0.
	function moveSpace(node, atStart) {
		const childSpace = atStart ? /^ / : / $/;
		const siblingSpace = atStart ? / $/ : /^ /;
		const edgeChild = atStart ? 'firstChild' : 'lastChild';
		const sibling = atStart ? 'previousSibling' : 'nextSibling';
		const addBeside = atStart ? 'after' : 'before';
		const addInside = atStart ? 'prepend' : 'append';

		if (
			!node ||
			!node[edgeChild] ||
			node[edgeChild].nodeType !== node.TEXT_NODE ||
			!node[edgeChild].wholeText.match(childSpace)
		) {
			return 0;
		}
		let neighbour = node[sibling];
		if (neighbour && !node.a.opt.blockTag(node.a)) {
			if (neighbour.nodeType === 3 && !neighbour.textContent.match(siblingSpace)) {
				neighbour.textContent = (atStart ? '' : ' ') + neighbour.textContent + (atStart ? ' ' : '');
			} else if (neighbour.nodeType === 1) {
				$(neighbour)[addBeside](' ');
			}
		} else if ((neighbour = node.parentNode) && !node.a.opt.blockTag(node.a)) {
			$(neighbour)[addInside](' ');
		} else {
			return 0;
		}
		node[edgeChild].textContent = node[edgeChild].wholeText.replace(childSpace, '');
		if (!node[edgeChild].wholeText.length) {
			$(node[edgeChild]).remove();
		}
		return 1;
	}

	// Merge an inline element into an identical one that follows it directly.
	function next(record, addUnstable, $next) {
		$next = $next || joint(record.$, true);
		if (!$next.length || record.opt.blockTag(record)) {
			return;
		}
		if (
			record.opt.spaceMerge &&
			$next.length === 1 &&
			$next[0].nodeType === 3 &&
			$next[0].wholeText === ' '
		) {
			const $afterNext = joint($next, true);
			if (!$afterNext.length || !$afterNext[0].a || record.opt.blockTag($afterNext[0].a)) {
				return;
			}
			$next.remove();
			$afterNext.prepend(' ');
			return next(record, addUnstable, $afterNext);
		}
		if (!$next[0].a || record.tag !== $next[0].a.tag || !sameAttrs(record, $next[0].a)) {
			return;
		}
		$next.prepend(record.$.contents());
		empty(record);
		addUnstable($next[0].a);
		$next = $next.children(':first');
		if ($next.length) {
			addUnstable($next[0].a);
		}
	}

	// Remove the element if it has no content and no attributes, unless its tag is always empty.
	// Returns true when it was removed.
	function empty(record) {
		const tagOptions = record.opt.tags[record.tag];
		if ((!tagOptions || !tagOptions.empty) && !record.$.contents().length && !record.$[0].attributes.length) {
			record.$.remove();
			return true;
		}
	}

	// If the element is an only child that belongs outside its parent, swap the two.
	function parentOrderWrap(record, addUnstable) {
		const parent = record.$.parent();
		const children = parent.contents();
		const tags = record.opt.tags;
		let parentOptions;

		if (
			children.length === 1 &&
			children[0] === record.$[0] &&
			(parentOptions = tags[tag(parent)]) &&
			parentOptions.order > tags[record.tag].order
		) {
			parent.after(record.$);
			parent.append(record.$.contents());
			record.$.append(parent);
			addUnstable(parent[0].a);
			addUnstable(record);
		}
	}
})();
