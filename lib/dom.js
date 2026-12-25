// lib/dom.js — a tiny stand-in for the parts of jQuery that small GUN pages need.
//
// Browser-only, loaded with a <script> tag (see examples/basic/upload.html). It does nothing
// if the page already has a `$`; otherwise it defines the global `$`.
//
// Differences from jQuery: a wrapped set keeps its elements in `.tags` (there is no $(x)[0]);
// callbacks of each() get (index, element) and no `this`; attr() reads and writes DOM
// *properties*; on() has no delegated events.

(function () {
	if (window.$) {
		return;
	}
	// $(selector | '<html>' | element | list, scope): wrap elements. `scope` limits a selector.
	// `self` and `undef` are only local slots.
	(($ = window.$ =
		function (query, scope, self, undef) {
			if (query instanceof $) {
				return query;
			}
			self = this;
			if (!(self instanceof $)) {
				return new $(query, scope);
			}
			if (typeof query !== 'string') {
				self.tags = (query = query || []).tags || undef === query.length ? [query] : query;
				return self;
			}
			if (query[0] === '<') {
				return self.add(query);
			}
			query.split(',').forEach((selector) => {
				self.add((scope || document).querySelectorAll(selector));
			});
			return self;
		}).fn = $.prototype).each = function (callback) {
		$.each(this.tags, callback);
		return this;
	};
	// Call callback(key, value) for each own key.
	$.each = function (source, callback) {
		Object.keys(source).forEach((key) => {
			callback(key, source[key]);
		});
	};
	// True for `{}`-style objects, also those from another frame.
	$.isPlainObject = function (value) {
		return value
			? (value instanceof Object && value.constructor === Object) ||
					Object.prototype.toString.call(value).match(/^\[object (\w+)\]$/)[1] === 'Object'
			: false;
	};
	// Add HTML, a selector's matches, one element or a list to this set. Changes the set itself.
	$.fn.add = function (items, input, undef) {
		if (!items) {
			return this;
		}
		input = items;
		if (input[0] === '<') {
			items = document.createElement('div');
			items.innerHTML = input;
			items = items.children[0];
		}
		items = typeof items === 'string' ? $(items).tags : undef == items.length ? items : [].slice.call(items);
		this.tags = [].slice.call(this.tags || []).concat(items);
		return this;
	};
	// The element at `index`, or the list of all of them.
	$.fn.get = function (index, tags, undef) {
		tags = this.tags;
		return index === undef ? tags : tags[index];
	};
	// True if any element of the set matches the selector.
	$.fn.is = function (selector, matched) {
		this.each((index, tag) => {
			matched = matched || tag.matches(selector);
		});
		return matched;
	};
	$.fn.css = function (styles) {
		return this.each((index, tag) => {
			$.each(styles, (name, value) => {
				tag.style[name] = value;
			});
		});
	};
	$.fn.on = function (types, callback) {
		return this.each((index, tag) => {
			types.split(' ').forEach((type) => {
				tag.addEventListener(type, callback);
			});
		});
	};
	// Set `property` (default 'value') on every element, or without a value return the values of
	// all elements joined together. text(), html() and attr() are built on this.
	$.fn.val = function (value, property, isSetter, undef) {
		value = value === undef ? '' : (isSetter = 1) && value;
		property = property || 'value';
		this.each((index, tag) => {
			if (isSetter) {
				tag[property] = value;
			} else {
				value += tag[property] || '';
			}
		});
		return isSetter ? this : value;
	};
	$.fn.text = function (text) {
		return this.val(text, 'textContent');
	};
	$.fn.html = function (html) {
		return this.val(html, 'innerHTML');
	};
	$.fn.attr = function (name, value) {
		return this.val(value, name);
	};
	// All descendants matching the selector, without duplicates.
	$.fn.find = function (selector, found, tags) {
		found = $();
		tags = found.tags;
		this.each((index, root) => {
			$(selector, root).each((index, tag) => {
				if (tags.indexOf(tag) < 0) {
					tags.push(tag);
				}
			});
		});
		return found;
	};
	// Insert the elements of this set relative to `targets`. `where` is -1 before, -0.1 first
	// child, 0.1 last child, 1 after. `reversed` swaps the roles of tag and target.
	$.fn.place = function (where, targets, reversed, method, self) {
		self = this;
		return self.each((index, tag) => {
			$(targets).each((nodeIndex, node) => {
				(reversed ? tag : node)[method || 'insertAdjacentElement'](
					{
						'-1': 'beforebegin',
						'-0.1': 'afterbegin',
						0.1: 'beforeend',
						1: 'afterend'
					}[where],
					reversed ? node : tag
				);
			});
		});
	};
	$.fn.append = function (html) {
		$(html).place(0.1, this);
		return this;
	};
	$.fn.appendTo = function (html) {
		return this.place(0.1, $(html));
	};
	// A copy of the set in reverse order, because inserting at the start one by one flips it.
	function rev(source, reversed) {
		reversed = $();
		reversed.tags = [].slice.call(source.tags).reverse();
		return reversed;
	}
	$.fn.prependTo = function (html) {
		rev(this).place(-0.1, $(html));
		return this;
	};
	$.fn.prepend = function (html) {
		rev($(html)).place(-0.1, this);
		return this;
	};
	// Ancestors matching the selector. With `closestOnly`, start at the element itself and stop at
	// the first match (closest()); the wrapper object makes the loop's first step land on it.
	$.fn.parents = function (selector, closestOnly, found, tags, parentKey) {
		found = $();
		tags = found.tags;
		parentKey = 'parentElement';
		this.each((index, tag) => {
			if (closestOnly) {
				closestOnly = {};
				closestOnly[parentKey] = tag;
				tag = closestOnly;
			}
			while (tag) {
				tag = tag[parentKey];
				if (tag && $(tag).is(selector)) {
					tags.push(tag);
					if (closestOnly) {
						return;
					}
				}
			}
		});
		return found;
	};
	$.fn.closest = function (selector, unused) {
		return this.parents(selector, 1);
	};
	// Deep copies of the elements. Event listeners are not copied.
	$.fn.clone = function (unused, copies, tags) {
		copies = $();
		tags = copies.tags;
		this.each((index, tag) => {
			tags.push(tag.cloneNode(true));
		});
		return copies;
	};
})();
