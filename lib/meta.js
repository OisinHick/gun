(function () {
	// gun/lib/meta.js — "meta" keyboard command palette (browser UI widget).
	//
	// NOT a GUN-internals helper: nothing in gun.js / lib/*.js uses it. It is a
	// jQuery-based floating menu (a "+" button fixed bottom-right) driven by a
	// tree of key combos. Pages register actions with
	//   meta.edit({name: 'Fill', combo: ['D','F'], on: fn, up: fn, styles: {}})
	// and the user opens the menu with a meta key (Ctrl / Cmd / Alt, see
	// keys.meta), then types the combo letters to walk the tree and fire actions.
	//
	// Loading: browser-only, script-tagged by examples/docs.html,
	// examples/party.html, examples/game/furball.html, examples/game/win.html
	// (CDN copy) and test/normalize/normalize.html. Requires a global jQuery
	// `$`, `window` and `document.body` at load time (it appends #meta to the
	// body immediately). package.json script "unbuildMeta" runs
	// lib/unbuild.js on this file (splitting the USE() modules into files).
	// Exports: the global window.meta =
	//   meta.edit(action)        register an action at its combo path
	//   meta.ask(help, callback, live) show a text prompt in the menu; callback(value)
	//   meta.tap()               element under the pointer / last .meta-on
	//   meta.flip([bool]), meta.open(), meta.close(), meta.list(at, open)
	//   meta.key.down/up         key handlers (bound to document)
	//   meta.ui.blink/depth/iniline/board
	// Also adds $.fn.or(sel) (fallback selection when empty).
	//
	// Structure: same mini USE() module pattern as gun.js (see below) with three
	// sections — metaCore (state + combo tree), metaUI (DOM + injected CSS),
	// metaEvents (document key/mouse/touch bindings).
	// Combo tree: meta.edit is itself the root node; children are keyed by
	// key code (letters as uppercase char codes) and each node may carry
	// on/up handlers, name, combo, styles, and `back` (parent, set lazily when
	// entered). Keys 8 (backspace: back) and 27 (esc: wipe) are inherited by
	// every node via Object.create(defaults).
	// Gotchas: keystrokes inside input/textarea/contenteditable are ignored;
	// a meta-modified key with no registered action closes the menu (lets
	// Ctrl+C etc. through).
	function USE(arg, req) {
		return req
			? require(arg)
			: arg.slice
				? USE[R(arg)]
				: function (mod, path) {
						arg((mod = { exports: {} }));
						USE[R(path)] = mod.exports;
					};
		function R(p) {
			return p.split('/').slice(-1).toString().replace('.js', '');
		}
	}

	/* UNBUILD */
	// metaCore: state, combo tree and the public meta.* functions.
	USE((module) => {
		let defaults;
		const noop = function () {};
		// This set, or the fallback selection when it is empty.
		$.fn.or = function (selector) {
			return this.length ? this : $(selector || 'body');
		};
		const menu = (window.meta = { edit: [] });
		const keys = (menu.key = {});
		// Key codes that open the menu: Ctrl (17), Cmd (91, 93, 224) and Alt (18).
		keys.meta = { 17: 17, 91: 17, 93: 17, 224: 17, 18: 17 };
		function withMeta(event) {
			return event.metaKey || event.ctrlKey || event.altKey;
		}
		// Keydown. Also called with a fake event (event.fake = key code) for menu clicks.
		keys.down = function (event) {
			const key = ((keys.eve = menu.eve = event).which = event.which || event.fake || event.keyCode);
			if (event.repeat) {
				return;
			}
			if (!keys.meta[key] && withMeta(event) && !keys.at[key]) {
				return menu.flip(false);
			} // cancel and close when no action and "meta key" held down (e.g. ctrl+c)
			// Ignore auto-repeat of a held key, also where event.repeat is not supported.
			if (!event.fake && key === keys.last) {
				return;
			}
			keys.last = key;
			if (!event.fake && $(event.target).closest('input, textarea, [contenteditable=true]').length) {
				return;
			}
			menu.check('on', key, keys.at || (keys.at = menu.edit));
			if (keys.meta[key]) {
				menu.flip();
			}
		};
		// currently pressed keys
		keys.down.keys = {};
		// Keyup. Releasing the meta key closes the menu if an action ran while it was held.
		keys.up = function (event) {
			const key = ((keys.eve = menu.eve = event).which = event.which || event.fake || event.keyCode);
			keys.last = null;
			menu.check('up', key);
			if (keys.meta[key] && menu.check.fired) {
				menu.close();
			}
		};
		// Toggle the menu; `true` opens it and `false` closes it.
		menu.flip = function (force) {
			menu.flip.active = true;
			if (force === false || (!force && menu.ui.board.is(':visible'))) {
				menu.close();
			} else {
				menu.open();
			}
			menu.flip.active = false;
		};
		menu.open = function () {
			menu.check.fired = null;
			menu.ui.board.removeClass('meta-none');
		};
		// Close the menu, first running the 'up' handler of every action still held down.
		menu.close = function () {
			Object.keys(keys.down.keys).forEach((keyDown) => {
				menu.check('up', keyDown);
			});
			menu.ui.board.addClass('meta-none');
		};
		menu.flip.is = function () {
			return menu.ui.board.is(':visible');
		};
		menu.flip.wait = 500;
		// Dispatch: look up `key` under the current node (keys.at, default root
		// meta.edit). Run its `how` handler ('on' for keydown, 'up' for keyup)
		// if any, then on non-'up' events descend into that node and re-render
		// the menu with its children. Ignored while the menu is closed unless
		// the key itself is a meta key.
		menu.check = function (how, key, at) {
			// TEMP: cancel non-open events when closed TODO make optional
			if (!menu.flip.is() && !keys.meta[key]) {
				return;
			}
			at = keys.at || menu.edit;
			const next = at[key];
			if (!next) {
				return;
			}
			const event = keys.eve || noop;
			// prevent typing (etc) when action found
			if (event.preventDefault) {
				event.preventDefault();
			}
			if (next[how]) {
				next[how](menu.eve);
				meta.ui.blink();
				menu.check.fired = true;
				if (how == 'up') {
					delete keys.down.keys[key];
				} else {
					keys.down.keys[key] = 1;
				}
			}
			if (how == 'up') {
				return;
			}
			if (at != next && !next.back) {
				next.back = at;
			}
			(keys.combo || (keys.combo = [])).push(key);
			menu.list(next, true);
		};
		// Order actions by the last key of their combo.
		function defaultSort(a, b) {
			a = a.combo.slice(-1)[0] || 0;
			if (a.length) {
				a = a.toUpperCase().charCodeAt(0);
			}
			b = b.combo.slice(-1)[0] || 0;
			if (b.length) {
				b = b.toUpperCase().charCodeAt(0);
			}
			return a < b ? -1 : 1;
		}
		// Make `at` the current node and show its named children as menu items.
		// `open` also opens the menu. Without `at`, the menu closes.
		menu.list = function (at, open) {
			let actions;
			if (!at) {
				return menu.flip(false);
			}
			actions = [];
			$.each(at, (name, action) => {
				if (name != 'back' && action && action.combo && action.name) {
					actions.push(action);
				}
			});
			if (!actions.length) {
				return;
			}
			keys.at = at;
			if (at.sort !== null) {
				actions = actions.sort(at.sort || defaultSort);
			}
			const $ul = $('#meta .meta-menu ul');
			// Hide the old items now but remove them later, so a click still in progress keeps its target.
			$ul.children('li').addClass('meta-none').hide();
			setTimeout(() => {
				$ul.children('.meta-none').remove();
			}, 250);
			$.each(actions, (index, action) => {
				const $li = $('<li>').text(action.name).data(action);
				$ul.append($li);
				if (action.styles) {
					meta.ui.iniline($li[0], action.styles);
				}
			});
			if (open) {
				menu.flip(true);
			}
			$ul.append($('<li>').html('&larr;').on('click', back));
		};
		// Show a text prompt. callback(value) runs on submit and, if `live`, on every keyup.
		menu.ask = function (help, callback, live) {
			let $li;
			const $ul = $('#meta .meta-menu ul').empty();
			const $put = $('<input>').attr('id', 'meta-ask').attr('placeholder', help);
			const $form = $('<form>')
				.append($put)
				.on('submit', (event) => {
					event.preventDefault();
					callback($put.val());
					$li.remove();
					keys.wipe();
				});
			if (live) {
				$form.on('keyup', (event) => {
					callback($put.val());
				});
			}
			$li = $('<li>').append($form);
			$ul.append($li);
			menu.flip(true);
			$put.focus();
		};
		// Go back to the root of the combo tree, closing the menu unless `stayOpen`.
		keys.wipe = function (stayOpen) {
			keys.combo = [];
			if (!stayOpen) {
				menu.flip(false);
			}
			menu.list((keys.at = menu.edit));
		};
		// The element the user means: `.meta-on`, else the innermost hovered one, else the last tap.
		menu.tap = function () {
			const element = $('.meta-on')
				.or($($(document.querySelectorAll(':hover')).get().reverse()).first())
				.or($(document.elementFromPoint(meta.tap.x, meta.tap.y)));
			return element;
		};
		// Register `action` at its combo path: letters become uppercase char
		// codes, numbers are used as raw key codes. Missing intermediate nodes
		// are created; $.extend merges so a child defined before its parent is
		// kept. `meta` here is the window.meta global created above.
		meta.edit = function (action) {
			const path = [];
			$.each(action.combo || (action.combo = []), (index, key) => {
				if (!key || !key.length) {
					if (typeof key === 'number') {
						path.push(key);
					}
					return;
				}
				path.push(key.toUpperCase().charCodeAt(0));
			});
			let at = meta.edit;
			action.combo.length;
			$.each(path, (index, code) => {
				at = at[code] = at[code] || Object.create(defaults);
			});
			$.extend(at, action); // fixes overwriting when sub action is defined before parent
			action.combow = path.join(','); // deprecate?
			menu.list(keys.at || meta.edit);
		};
		function back() {
			// close root or go back on submenu
			if (keys.at == menu.edit) {
				menu.flip(false);
			} else {
				menu.check('down', 'back');
			}
		}
		defaults = {
			8: { on: back }, // backspace
			27: { up: keys.wipe } // esc: close and reset menu
		};
		$.extend(meta.edit, defaults);
	})(USE, './metaCore');
	USE((module) => {
		let $menu;
		/* UI */
		meta.ui = {
			blink: function () {
				// hint visually that action has happened
				$('#meta').css('transition', 'none').css('background', 'none');
				setTimeout(() => {
					$('#meta')[0].style.transition = null;
					$('#meta')[0].style.background = null;
				});
			},
			depth: function (level) {
				if (level) {
					$('#meta').css('background', 'hsl(60, 100%,' + (85 - level * 10) + '%)');
				} else {
					$('#meta')[0].style.background = null;
				}
			}
		};
		$menu = $('<div>').attr('id', 'meta');
		$menu.append($('<span>').html('+').addClass('meta-start'));
		$menu.append($('<div>').addClass('meta-menu meta-none').append('<ul>'));
		$menu.on('mouseenter', () => {
			if (meta.flip.active || meta.flip.is()) {
				return;
			}
			meta.flip();
		});
		$menu.on('mouseleave', () => {
			if (meta.flip.active || !meta.flip.is()) {
				return;
			}
			meta.flip(false);
		});
		$(document.body).append($menu);
		meta.ui.board = $('.meta-menu', $menu);
		css({
			'#meta': {
				display: 'block',
				position: 'fixed',
				bottom: '2em',
				right: '2em',
				'font-size': '18pt',
				'font-family': 'Tahoma, arial',
				'border-radius': '1em',
				'text-align': 'center',
				'z-index': 999999,
				margin: 0,
				padding: 0,
				width: '2em',
				height: '2em',
				outline: 'none',
				overflow: 'visible',
				background: 'rgba(0,0,0,0.5)',
				color: 'white',
				transition: 'all 0.2s ease-in'
			},
			'#meta *': { outline: 'none' },
			'#meta .meta-none': { display: 'none' },
			'#meta span': { 'line-height': '2em' },
			'#meta .meta-menu': {
				background: 'rgba(0,0,0,0.2)',
				width: '12em',
				right: '-2em',
				bottom: '-2em',
				overflow: 'visible',
				position: 'absolute',
				'overflow-y': 'scroll',
				'text-align': 'right',
				'min-height': '20em',
				height: '100vh'
			},
			'#meta .meta-menu ul': {
				padding: 0,
				margin: '1em 1em 2em 0',
				'list-style-type': 'none'
			},
			'#meta .meta-menu ul li': {
				display: 'block',
				float: 'right',
				padding: '0.5em 1em',
				'border-radius': '1em',
				'margin-left': '0.25em',
				'margin-top': '0.25em',
				background: 'rgba(0,0,0,0.2)',
				'backdrop-filter': 'blur(10px)',
				color: 'white',
				cursor: 'pointer'
			},
			'#meta .meta-menu ul li:hover': {
				background: 'rgba(0,0,0,0.5)'
			},
			'#meta a': { color: 'black' },
			'#meta:hover': { opacity: 1 },
			'#meta:hover .meta-menu': { display: 'block' },
			'#meta .meta-menu ul:before': {
				content: "' '",
				display: 'block',
				'min-height': '15em',
				height: '50vh'
			},
			'#meta .meta-start': {
				cursor: 'pointer'
			}
		});
		// Turn a {selector: {property: value}} object into a <style> tag inside the menu.
		function css(rules) {
			let text = '';
			$.each(rules, (selector, declarations) => {
				text += selector + ' {\n';
				$.each(declarations, (property, value) => {
					text += '\t' + property + ': ' + value + ';\n';
				});
				text += '}\n';
			});
			const tag = document.createElement('style');
			tag.innerHTML = text;
			$menu.append(tag);
		}
		meta.ui.iniline = function (element, styles) {
			for (const property in styles) {
				element.style[property] = styles[property];
			}
		};
	})(USE, './metaUI');
	USE((module) => {
		const menu = meta;
		const keys = menu.key;
		$(document).on('mousedown mousemove mouseup', (event) => {
			// Remember the last pointer position for meta.tap().
			menu.tap.eve = event;
			menu.tap.x = event.pageX || 0;
			menu.tap.y = event.pageY || 0;
			menu.tap.on = $(event.target);
		});
		var [start, end] = 'ontouchstart' in window ? ['touchstart', 'touchend'] : ['mousedown', 'mouseup'];
		// Tapping/clicking a menu item fakes the keypress of the last letter of
		// its combo (eve.fake), so mouse/touch reuses the keyboard path.
		$(document).on(start, '#meta .meta-menu li', function (event) {
			const combo = $(this).data().combo;
			event.fake = event.which = combo && combo.slice(-1)[0].toUpperCase().charCodeAt(0);
			event.tap = true;
			keys.down(event);
			$(document).one(end, () => keys.up(event));
		});
		$(document).on('keydown', keys.down).on('keyup', keys.up);
		$('#meta').on(start, (event) => {
			if (event.target.tagName == 'LI' || event.target.tagName == 'UL') {
				return;
			}
			meta.flip();
		});
	})(USE, './metaEvents');
})();
