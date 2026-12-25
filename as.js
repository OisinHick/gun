// as.js — jQuery data binding for GUN ("as": show a page *as* a graph), plus a small
// hash router and the JOY start-up helper.
//
// Browser-only, loaded with a <script> tag after jQuery and gun.js (SEA for logins);
// see examples/party.html and examples/contact/index.html.
//
// Exports (globals):
//   as(el, gun, cb, opt)  binds every [name] element inside `el` to the matching graph path;
//                         also available as $.as
//   as.wait, as.sort      keyup debounce, and position lookup for `.sort` elements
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
			// `end` and `unused` are only local slots.
			function nest(text, open, close, values, index, end, unused) {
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
				end = text.indexOf(close, index + 1);
				if (!values) {
					return [text.slice(index + open.length, end)].concat(
						nest(text, open, close, values, end, end, unused)
					);
				}
				return (
					text.slice(0, index) +
					values[0] +
					nest(text.slice(end + close.length), open, close, values.slice(1), 0, end, unused)
				);
			}

			// Experimental. Fill `{{ path.to.value expression }}` in an element's text, or in one attribute
			// when `attrName` is given, and keep it updated. The optional expression is appended to the
			// value as JavaScript source, so templates must come from the page author, never from users.
			function template(target, attrName) {
				target = $(target);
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
				const source = attrName ? target.attr(attrName) : target.html();
				const expressions = nest(source, options.match, options.end);
				if (!expressions.length) {
					return;
				}
				$.each(expressions, (position, match) => {
					let expr;
					expr = match.split(' ');
					let path = expr[0].split('.');
					expr = expr.slice(1).join(' ');
					if (expr) {
						expr = new Function('_', 'b', 'return (_)' + expr);
					}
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
					$.each((path = parentNames.reverse().concat(path)), (index, key) => {
						ref = ref.get(key);
					});
					ref.on((value) => {
						value = data[position] = expr ? expr(value) : value;
						const rendered = nest(source, options.match, options.end, data);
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
				model = name.closest("[name='#']");
				model =
					model.data('model') ||
					model.data('model', { $: model.clone(), on: model.parent(), has: {} }).hide().data('model');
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
					const previous = as.sort(data, item.parent().children().last());
					if (previous) {
						item.insertAfter(previous);
					} else {
						item.prependTo(item.parent());
					}
				}
				// The user is typing in this field: do not overwrite it with its own echo.
				if (as.lock === node) {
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
	// `timer` is not meant to be passed; it holds the pending timeout.
	as.wait = function (callback, wait, timer) {
		return function (arg1, arg2, arg3) {
			let element = (as.typing = this);
			clearTimeout(timer);
			timer = setTimeout(() => {
				callback.call(element, arg1, arg2, arg3);
				as.typing = element = false;
			}, wait || 200);
		};
	};
	// Starting at `item` and walking backwards, find the element that `value` must be placed after.
	as.sort = function sort(value, item) {
		return parseFloat(value) >= parseFloat($(item).find('.sort').text() || -Infinity)
			? item
			: sort(value, item.prev());
	};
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
		$('#' + page).show();
		if (route.on === page) {
			return;
		}
		location.hash = href;
		(route.page[page] || { on: function () {} }).on();
		route.on = page;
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
		const $data = $($('#' + id).get(0) || $('.model').find(model).clone(true).attr('id', id).appendTo(onto));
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

$(() => {
	// On document ready: open the page in the URL hash, then bind the whole document.
	$('.page').not(':first').hide();
	$.as.route(location.hash.slice(1));
	$(
		(JOY.start =
			JOY.start ||
			function () {
				$.as(document, gun, null, JOY.opt);
			})
	);

	if ($('body').attr('peers')) {
		(console.warn || console.log)(
			'Warning: Please upgrade <body peers=""> to https://github.com/eraeco/joydb#peers !'
		);
	}
});
// JOY: a one-line start for pages. Creates the global `gun` from window.CONFIG and the page.
// TODO: move into a module of its own.
(function () {
	let peers;
	const joy = (window.JOY = function () {});
	// Sign up when `options` (or the third argument) is `true`, otherwise log in.
	joy.auth = function (alias, pass, callback, options) {
		if (!options) {
			options = callback;
			callback = 0;
		}
		if (options === true) {
			gun.user().create(alias, pass);
			return;
		}
		gun.user().auth(alias, pass, callback, options);
	};

	const options = (joy.opt = window.CONFIG || {});
	// Peers come from CONFIG.peers, else from <link type="peer" href="...">, else the demo peer.
	$('link[type=peer]').each(function () {
		(peers || (peers = [])).push($(this).attr('href'));
	});
	if (!window.gun) {
		options.peers =
			options.peers ||
			peers ||
			(function () {
				(console.warn || console.log)(
					'Warning: No peer provided, defaulting to DEMO peer. Do not run in production, or your data will be regularly wiped, reset, or deleted. For more info, check https://github.com/eraeco/joydb#peers !'
				);
				return ['https://gunjs.herokuapp.com/gun'];
			})();
	}
	window.gun = window.gun || Gun(options);

	gun.on('auth', (ack) => {
		console.log('Your namespace is publicly available at', ack.soul);
	});
})();
