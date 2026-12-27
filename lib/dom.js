// lib/dom.js: a tiny stand-in for the parts of jQuery that small GUN pages need.
//
// Browser-only, loaded with a <script> tag (see examples/basic/upload.html). It does nothing
// if the page already has a `$`; otherwise it defines the global `$`.
//
// Differences from jQuery: a wrapped set keeps its elements in `.tags` (there is no $(x)[0]);
// callbacks of each() get (index, element) and no `this`; attr() reads and writes DOM
// *properties*; on() has no delegated events; $('<html>') keeps only the first element.
//
// As in jQuery, text that starts with '<' becomes HTML, and html() does not clean it, so scripts in it
// can run. Show data from other people with text(), or clean it with lib/normalize.js.

(function () {
	if (window.$) {
		return;
	}
	// $(selector | '<html>' | element | list, scope): wrap elements. `scope` limits a selector.
	const $ = (window.$ = function (query, scope) {
		if (query instanceof $) {
			return query;
		}
		if (!(this instanceof $)) {
			return new $(query, scope);
		}
		this.tags = [];
		if (typeof query !== 'string' || query[0] === '<') {
			this.add(query);
			return;
		}
		this.add((scope || document).querySelectorAll(query));
	});
	$.fn = $.prototype;
	// A form, a select and the window have a `length` too, but are one element.
	function isList(value) {
		return value.length !== undefined && !value.nodeType && value !== value.window;
	}
	$.fn.each = function (callback) {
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
		return !!value && Object.prototype.toString.call(value) === '[object Object]';
	};
	// Add HTML, a selector's matches, one element or a list to this set. Changes the set itself.
	$.fn.add = function (items) {
		if (!items) {
			return this;
		}
		if (items[0] === '<') {
			const container = document.createElement('div');
			container.innerHTML = items;
			items = container.children[0] || [];
		} else if (typeof items === 'string' || items instanceof $) {
			items = $(items).tags;
		}
		this.tags = this.tags.concat(isList(items) ? [].slice.call(items) : items);
		return this;
	};
	// The element at `index`, or the list of all of them.
	$.fn.get = function (index) {
		return index === undefined ? this.tags : this.tags[index];
	};
	// True if any element of the set matches the selector.
	$.fn.is = function (selector) {
		return this.tags.some((tag) => tag.matches(selector));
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
	$.fn.val = function (value, property) {
		property = property || 'value';
		if (value === undefined) {
			return this.tags.map((tag) => tag[property] || '').join('');
		}
		return this.each((index, tag) => {
			tag[property] = value;
		});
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
	// Add an element to a set, once.
	function addOnce(set, tag) {
		if (set.tags.indexOf(tag) < 0) {
			set.tags.push(tag);
		}
	}
	// All descendants matching the selector, without duplicates.
	$.fn.find = function (selector) {
		const found = $();
		this.each((index, root) => {
			$(selector, root).each((index, tag) => addOnce(found, tag));
		});
		return found;
	};
	// Insert the elements of this set relative to `targets`. `where` is -1 before, -0.1 first
	// child, 0.1 last child, 1 after. `reversed` swaps the roles of tag and target.
	const POSITIONS = { '-1': 'beforebegin', '-0.1': 'afterbegin', 0.1: 'beforeend', 1: 'afterend' };
	$.fn.place = function (where, targets, reversed) {
		return this.each((index, tag) => {
			$(targets).each((targetIndex, target) => {
				if (reversed) {
					tag.insertAdjacentElement(POSITIONS[where], target);
				} else {
					target.insertAdjacentElement(POSITIONS[where], tag);
				}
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
	function reverse(source) {
		const reversed = $();
		reversed.tags = source.tags.slice().reverse();
		return reversed;
	}
	$.fn.prependTo = function (html) {
		reverse(this).place(-0.1, $(html));
		return this;
	};
	$.fn.prepend = function (html) {
		reverse($(html)).place(-0.1, this);
		return this;
	};
	// All ancestors matching the selector, without duplicates.
	$.fn.parents = function (selector) {
		const found = $();
		this.each((index, tag) => {
			while ((tag = tag.parentElement)) {
				if (tag.matches(selector)) {
					addOnce(found, tag);
				}
			}
		});
		return found;
	};
	// For each element, the element itself or its nearest ancestor that matches the selector.
	$.fn.closest = function (selector) {
		const found = $();
		this.each((index, tag) => {
			const match = tag.closest(selector);
			if (match) {
				addOnce(found, match);
			}
		});
		return found;
	};
	// Deep copies of the elements. Event listeners are not copied.
	$.fn.clone = function () {
		const copies = $();
		copies.tags = this.tags.map((tag) => tag.cloneNode(true));
		return copies;
	};
})();
