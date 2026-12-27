// as.js — jQuery data binding for GUN ("as": show a page *as* a graph), plus a small
// hash router and the JOY start-up helper.
//
// Browser-only, loaded with a <script> tag after jQuery and gun.js (SEA for logins);
// see examples/party.html and examples/contact/index.html.
//
// Exports (globals):
//   as(el, gun, cb, opt)  binds every [name] element inside `el` to the matching graph path;
//                         also available as $.as
//   as.wait, as.sort      event debounce, and position lookup for `.sort` elements
//   as.route              hash router: as.route(page), as.route.page(name, onEnter),
//                         as.route.render(id, model, onto, data)
//   JOY, gun              JOY.auth(alias, pass, cb, opt), JOY.opt (from window.CONFIG), and a
//                         ready-made `gun` instance unless the page already made one
//
// Requires jQuery as `$` and assumes `document.body` markup uses `.page` for router pages.

(function () {
	// Bind the leaf [name] elements under `element` to `gun`, in both directions.
	// A leaf's path is the `name` of each ancestor plus its own. A `name="#"` ancestor means
	// "every item of this list" (gun.map()): its markup is cloned once per item.
	// callback(data, key, ui) runs after each update that reaches the page.
	// options.match / options.end are the template delimiters, by default `{{ ` and ` }}`.
	function as(element, gun, callback, options) {
		element = $(element);
		if (gun === as.gui && as.el && as.el.is(element)) {
			return;
		}

		options = options || {};
		options.match = options.match || '{{ ';
		options.end = options.end || ' }}';
		(function () {
			// Experimental. Without `values`: returns the texts found between `open` and `close`.
			// With `values`: returns `text` with each delimited part replaced by the next value.
			function nest(text, open, close, values, index) {
				if (values && !values.length) {
					return text || '';
				}
				if (!text) {
					return [];
				}
				close = close || open;
				index = text.indexOf(open, index || 0);
				if (index < 0) {
					return [];
				}
				const end = text.indexOf(close, index + 1);
				if (!values) {
					return [text.slice(index + open.length, end)].concat(nest(text, open, close, values, end));
				}
				return (
					text.slice(0, index) +
					values[0] +
					nest(text.slice(end + close.length), open, close, values.slice(1))
				);
			}

			// Experimental. Fill `{{ path.to.value expression }}` in an element's text, or in one attribute
			// when `attrName` is given, and keep it updated. The optional expression is appended to the
			// value as JavaScript source, so templates must come from the page author, never from users.
			function template(target, attrName) {
				target = $(target);
				if (target.is('script, style')) {
					return;
				}
				const html = target[0].outerHTML;
				if (html && html.indexOf(options.match) < 0) {
					return;
				}
				if (!attrName) {
					$.each(target[0].attributes, (index, attribute) => {
						if (!attribute) {
							return;
						}
						if (!nest(attribute.value, options.match, options.end).length) {
							return;
						}
						template(target, attribute.name);
					});
					const children = target.children();
					if (children.length) {
						return children.each(function () {
							template(this);
						});
					}
				}
				const data = [];
				const text = attrName ? target.attr(attrName) : target.html();
				const expressions = nest(text, options.match, options.end);
				if (!expressions.length) {
					return;
				}
				$.each(expressions, (position, match) => {
					const words = match.split(' ');
					const path = words[0].split('.');
					const source = words.slice(1).join(' ');
					const expr = source && new Function('_', 'return (_)' + source);
					const initial = (expr && expr('')) || '';
					data.push(initial);
					if (!attrName) {
						target.text(initial);
					}

					let ref = gun;
					const parentNames = [];
					const ownName = target.attr('name');
					if (ownName) {
						parentNames.push(ownName);
					}
					target.parents('[name]').each(function () {
						parentNames.push($(this).attr('name'));
					});
					parentNames
						.reverse()
						.concat(path)
						.forEach((key) => {
							ref = ref.get(key);
						});
					ref.on((value) => {
						data[position] = expr ? expr(value) : value;
						const rendered = nest(text, options.match, options.end, data);
						if (attrName) {
							target.attr(attrName, rendered);
						} else {
							target.text(rendered);
						}
					});
				});
			}
			template(element);
		})();

		// Remember what is bound now, and restore the original markup when binding an element again.
		as.gui = gun;
		as.el = element;
		if (element.data('as')) {
			element.html(element.data('as').fresh);
		} else {
			element.data('as', {
				fresh: element.html()
			});
		}
		element.find('[name]').each(function () {
			let model;
			let template;
			if ($(this).find('[name]').length) {
				return;
			}
			const name = $(this);
			const parents = name.parents('[name]');
			let path = [];
			let ref = gun;

			path.push(name.attr('name'));
			parents.each(function () {
				path.push($(this).attr('name'));
			});
			path = path.reverse();

			path.forEach((key) => {
				if (key === '#') {
					ref = ref.map();
				} else {
					ref = ref.get(key);
				}
			});

			// How many levels up the nearest list ("#") is, or false when the leaf is not in a list.
			let many = path.slice().reverse().indexOf('#');
			many = ++many > 0 ? many : false;
			if (many) {
				// The list item's markup is the hidden model that every item is cloned from.
				template = name.closest("[name='#']");
				model =
					template.data('model') ||
					template
						.data('model', { $: template.clone(), on: template.parent(), has: {} })
						.hide()
						.data('model');
			}

			ref.get((msg) => {
				const data = msg.put;
				const key = msg.get;
				const node = msg.gun || msg.$;
				// In a list, find this item's clone, or create it on the item's first update.
				let ui = name;
				if (model) {
					ui = model.has[node._.id];
					if (!ui) {
						const listNode = node.back(many - 1);
						ui = model.has[listNode._.id];
						if (!ui) {
							if (!listNode._.get) {
								return;
							}
							ui = model.has[listNode._.id] = model.$.clone(true).prependTo(model.on);
						}
						ui = ui.find("[name='" + key + "']").first();
						model.has[node._.id] = ui;
					}
				}
				ui.data('gun', node);
				if (ui.data('was') === data) {
					return;
				}
				if (many && ui.is('.sort')) {
					const item = ui.closest("[name='#']");
					// The hidden template is a sibling of the items, but has no place in their order.
					const previous = as.sort(data, item.siblings().not(template).last());
					if (previous.length) {
						item.insertAfter(previous);
					} else {
						item.prependTo(item.parent());
					}
				}
				// The user is typing in this field: do not overwrite it with its own echo.
				if (as.lock === node && ui.is(':focus')) {
					return;
				}
				if (!(data && data instanceof Object)) {
					if (ui[0] && ui[0].value === undefined) {
						ui.text(data);
					} else {
						ui.val(data);
					}
				}
				ui.data('was', data);
				if (callback) {
					callback(data, key, ui);
				}
			});
		});
	}
	// Debounce an event handler: run it `wait` ms (default 200) after the last event.
	as.wait = function (callback, wait) {
		let timer;
		return function (...args) {
			as.typing = this;
			clearTimeout(timer);
			timer = setTimeout(() => {
				callback.apply(this, args);
				as.typing = false;
			}, wait || 200);
		};
	};
	// Starting at `item` and walking backwards, find the element that `value` must be placed after:
	// the first whose `.sort` text is not greater. The result is an empty set when there is none.
	as.sort = function (value, item) {
		item = $(item);
		while (item.length && isLess(value, item.find('.sort').text())) {
			item = item.prev();
		}
		return item;
	};
	// Compare as numbers if both are, else as text. Every value comes after an empty text.
	function isLess(value, other) {
		if (!other) {
			return false;
		}
		const number = parseFloat(value);
		const otherNumber = parseFloat(other);
		if (isNaN(number) || isNaN(otherNumber)) {
			return String(value == null ? '' : value) < other;
		}
		return number < otherNumber;
	}
	$(document).on(
		// Save edits to the graph as the user types.
		'keyup',
		'input, textarea, [contenteditable]',
		as.wait(function () {
			const element = $(this);
			const data = element[0] && element[0].value === undefined ? element.text() : element.val();
			const node = element.data('gun');
			if (!node) {
				return;
			}
			as.lock = node;
			node.put(data);
		}, 99)
	);

	window.as = as;
	$.as = as;
})();

(function () {
	// Router. Links and buttons go to the page named in their href, unless it is an http(s) URL.
	$(document).on('click', 'a, button', function (e) {
		const href = $(this).attr('href') || '';
		if (href.indexOf('http') === 0) {
			return;
		}
		e.preventDefault();
		route(href);
	});
	// Show the `.page` element whose id is the first part of `href`, update the URL hash and run
	// the page's onEnter handler. Does nothing more when that page is already open.
	function route(href) {
		if (!href) {
			return;
		}
		if (href[0] == '#') {
			href = href.slice(1);
		}
		const page = href.split('/')[0];
		$('.page').hide();
		$(document.getElementById(page)).show(); // not a selector: the hash can hold any text
		if (route.on === page) {
			return;
		}
		location.hash = href;
		route.on = page; // before the handler, because that may go to another page
		// `route.page` is a function, which has properties such as `name` and `length` of its own.
		if (route.page[page] && typeof route.page[page].on === 'function') {
			route.page[page].on();
		}
		return route;
	}
	// Register the handler that runs when a page is entered. The first registration wins.
	route.page = function (page, onEnter) {
		route.page[page] = route.page[page] || { on: onEnter };
		return route;
	};
	// Fill the [name] fields of element `id` with `data`. If there is no such element, clone
	// `model` from inside `.model`, give it that id and append it to `onto`.
	route.render = function (id, model, onto, data) {
		const $data = $(
			document.getElementById(id) || $('.model').find(model).clone(true).attr('id', id).appendTo(onto)
		);
		$.each(data, (field, value) => {
			if ($.isPlainObject(value)) {
				return;
			}
			$data
				.find("[name='" + field + "']")
				.val(value)
				.text(value);
		});
		return $data;
	};
	window.onhashchange = function () {
		route(location.hash.slice(1));
	};
	if ($.as) {
		$.as.route = route;
	}
	if (window.as) {
		as.route = route;
	} else {
		$.route = route;
	}
})();

// JOY: a one-line start for pages. Creates the global `gun` from window.CONFIG and the page.
// It is part of this file because pages load as.js for both.
(function () {
	let peers;
	const joy = (window.JOY = function () {});
	// Sign up when `options` (or the third argument) is `true`, otherwise log in. The third argument
	// may be the callback or the options.
	joy.auth = function (alias, pass, callback, options) {
		if (!options) {
			options = callback;
			callback = undefined;
		}
		if (options === true) {
			gun.user().create(alias, pass, (ack) => {
				// With a callback, create() does not log in by itself.
				if (ack.err) {
					return callback && callback(ack);
				}
				gun.user().auth(alias, pass, callback);
			});
			return;
		}
		gun.user().auth(alias, pass, callback, options);
	};

	const options = (joy.opt = window.CONFIG || {});
	// Peers come from CONFIG.peers, else from <link type="peer" href="...">, else the page's own server.
	$('link[type=peer]').each(function () {
		(peers || (peers = [])).push($(this).attr('href'));
	});
	if (!window.gun) {
		options.peers = options.peers || peers;
		if (!options.peers) {
			options.peers = location.host ? [location.origin + '/gun'] : [];
			console.warn(
				'Warning: No peer provided, using ' +
					(options.peers[0] || 'none') +
					'. For more info, check https://github.com/eraeco/joydb#peers !'
			);
		}
	}
	window.gun = window.gun || Gun(options);

	gun.on('auth', function (ack) {
		this.to.next(ack); // without this, no later 'auth' listener of the page would run
		console.log('Your namespace is publicly available at', ack.soul);
	});
})();

$(() => {
	// On document ready: open the page in the URL hash, then bind the whole document.
	$('.page').not(':first').hide();
	$.as.route(location.hash.slice(1));
	JOY.start =
		JOY.start ||
		function () {
			$.as(document, gun, null, JOY.opt);
		};
	$(JOY.start);

	if ($('body').attr('peers')) {
		console.warn('Warning: Please upgrade <body peers=""> to https://github.com/eraeco/joydb#peers !');
	}
});
