// kit/web.js — "kit": browser helpers for apps made of one page plus <iframe>s of the same origin.
//
// Browser-only, loaded with a <script> tag (kit/web.css is its style sheet) in the top page and
// in every framed page. Nothing else in this repository loads it.
//
// Defines the global `kit`:
//   kit.ear(type, listener, target)   listen for an event, also one from another frame
//   kit.say(detail, type, target)     send an event, across frames
//   kit.up(data, type)                post an event to the parent frame
//   kit.vars.*                        copy CSS variables from a page into its iframes
//   kit.frame.*                       which iframe is the main one, and who may scroll
//   kit.watch.*                       report body height to the parent, 'join>tag' events for new nodes
//   kit.fetch, kit.createServer       HTTP-like requests between framed pages
//   kit.bind(top, body)               fill [name] elements from an object
//   kit.path / location.path          the page (iframe) that is open
//   kit.fs, kit.querystring           small stand-ins for the Node modules; most of kit.fs is empty

(function () {
	let nativeOnload;
	const win = window;
	const doc = document;
	const ADD_LISTENER = 'addEventListener';
	const CREATE_ELEMENT = 'createElement';
	const GET_BY_ID = 'getElementById';
	const IS_FILE = location.protocol === 'file:';
	if (win.parent !== win) {
		doc.documentElement.classList.add('part');
	}
	let target = doc[CREATE_ELEMENT]('meta');
	target.name = 'viewport';
	target.content =
		'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content';
	doc.head.appendChild(target);
	target = doc.head.parentNode.style;
	if (win.parent === win) {
		target['overscroll-behavior-y'] = 'contain';
		target['background-color'] = 'var(--fill)';
	} else {
		target['overflow-y'] = 'auto';
		target['overscroll-behavior-y'] = 'auto';
	}
	// On phones (portrait screens) there is no console: show log output and errors in a box at the
	// top of the page. Tapping the box resizes it and copies its text.
	(function () {
		if (screen.width > screen.height) {
			return;
		}
		// Errors have no JSON, and circular objects throw.
		const readable = function (value) {
			try {
				value = value instanceof Event && value.reason ? value.reason : value; // an unhandled rejection
				return value instanceof Error ? value.stack || '' + value : JSON.stringify(value);
			} catch (error) {
				return '' + value;
			}
		};
		const showConsole = function () {
			if (console.view) {
				return;
			}
			(console.view = document[CREATE_ELEMENT]('textarea')).style =
				'position:fixed; z-index:99999; inset:0; width:100%; height:4em; min-height: 0; padding: 0; background:rgba(100%,100%,100%,0.8); color:black; transition: 0.5s all; white-space: pre-wrap; overflow-wrap: break-word; word-break: break-all;';
			console.view.readOnly = 1;
			setTimeout(() => {
				doc.body.appendChild(console.view);
			}, 99);
			console.view.onclick = function () {
				console.view.style.height = console.view.style.height == '4em' ? '50vh' : '0em';
				console.view.select();
				doc.execCommand('copy');
				// Not on http pages.
				if (navigator.clipboard) {
					navigator.clipboard.writeText(console.view.value);
				}
			};
		};
		console.log =
			console.warn =
			console.error =
				function (...args) {
					if (console.off) {
						return;
					}
					showConsole();
					console.view.value += args.map(readable).join() + '\n';
					console.view.scrollTop = console.view.scrollHeight;
				};
		window.onerror = window.onunhandledrejection = console.log;
	})();
	const kit = (win.kit = function () {});
	kit.ears = {};
	kit.q = {};
	kit.ios =
		/iP(ad|hone|od)/.test(navigator.userAgent) ||
		(navigator.platform == 'MacIntel' && navigator.maxTouchPoints > 1);
	// Listen for `type` on `target` (default: window). Accepts (listener, type) or (type, listener).
	// Adds listener.off(), tells the parent frame what this one listens to, and delivers messages
	// that were queued because nobody was listening yet.
	kit.ear = function (listener, type, target) {
		target = target || win;
		target[ADD_LISTENER](
			(type =
				(listener.call ? (listener.where = type) : ((type.where = listener), (listener = type).where)) || ''),
			listener
		);
		if (target.tagName === 'IFRAME' && target.contentWindow) {
			kit.views.set(target.contentWindow, target);
		}
		kit.ears[type] = 1;
		listener.off = function () {
			target.removeEventListener(type, listener);
		};
		if (win === target) {
			kit.up(type, 'ear');
		}
		if (kit.q[type]) {
			const queued = kit.q[type];
			kit.q[type] = null;
			queued.forEach((message) => {
				kit.say(message.d, type, target, message.s);
			});
		}
		return listener;
	};
	// Dispatch a CustomEvent on `target` (default: window), and forward it to other frames.
	// `wrap` tells where it came from: empty = said here, -1 = from the parent (do not send it back
	// up), 1 = from a child (send it up unless a listener called preventDefault()).
	// Without a listener on window, it waits in kit.q for up to 10 seconds.
	kit.say = function (detail, type, target, wrap) {
		let send;
		type = type || '';
		target = target || win;
		if (target.tagName === 'IFRAME' && target.contentWindow) {
			kit.views.set(target.contentWindow, target);
		}
		if (target === win && !kit.ears[type]) {
			const entry = { d: detail, s: wrap };
			(kit.q[type] = kit.q[type] || []).push(entry);
			setTimeout(() => {
				if (kit.q[type]) {
					const index = kit.q[type].indexOf(entry);
					if (index > -1) {
						kit.q[type].splice(index, 1);
					}
				}
			}, 9999);
		}
		const event = new CustomEvent(type, { detail: detail, bubbles: true, cancelable: true });
		target.dispatchEvent(event);
		if ((!wrap && win === target) || (wrap === 1 && !event.defaultPrevented)) {
			kit.up(detail, type);
		}
		if (target.tagName === 'IFRAME') {
			// Do not send a message back to the iframe it is coming from.
			if (kit._echo && kit._echo.i === target && kit._echo.t === type) {
				return;
			}
			send = function () {
				if (send.off) {
					send.off();
				}
				if (target.contentWindow) {
					target.contentWindow.postMessage(
						{ data: detail, type: type, wrap: -1 },
						IS_FILE ? '*' : location.origin
					);
				}
			};
			if (target.readyState) {
				send();
			} else {
				kit.ear('ready', send, target);
			}
		}
	};
	// Post an event to the parent frame. Pages opened from disk (file:) have no usable origin,
	// hence the '*'.
	kit.up = function up(data, type) {
		if (win === win.parent) {
			return;
		}
		if (data === undefined) {
			return;
		}
		if (type == 'message') {
			return;
		}
		win.parent.postMessage({ detail: data, type, wrap: 1 }, IS_FILE ? '*' : location.origin);
	};
	// Receive messages from the parent and child frames; other origins are blocked.
	win[ADD_LISTENER]('message', (event) => {
		if (win === event.source) {
			return;
		}
		if (event.origin !== (IS_FILE ? 'null' : location.origin)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			event.stopPropagation();
			return;
		}
		const data = event.data || event.detail;
		if (data === undefined) {
			return;
		}
		let frame = kit.views.get(event.source);
		// Unknown sender: find its iframe if it is ours, else accept it only from our parent.
		if (!frame) {
			try {
				frame = event.source.frameElement;
			} catch (error) {
				// A window of another origin: not one of our frames.
			}
			if (frame && frame.ownerDocument !== doc) {
				frame = null;
			}
			if (frame) {
				kit.views.set(event.source, frame);
				kit.frame.lockScroll(frame);
				kit.frame.refresh();
			} else {
				if (event.source !== win.parent) {
					return;
				}
				kit.say(data.data || data.detail, data.type, 0, data.wrap || -1);
				return;
			}
		}
		if (frame.hasAttribute('sandbox') && !frame.sandbox.contains('allow-same-origin')) {
			return;
		}
		frame.readyState = 1;

		if (!kit.frame.pass(frame, data.type === 'ear' ? data.detail || data.data : data.type)) {
			return;
		}

		// The child announces an event type that it listens to: from now on forward that type to it.
		if (data.type == 'ear') {
			const type = data.detail || data.data;
			const heardTypes = frame.ears || (frame.ears = new Set());
			if (heardTypes.has(type)) {
				return;
			}
			heardTypes.add(type);
			kit.ear(type, function hear(event) {
				if (!(frame || '').contentWindow) {
					hear.off();
					return;
				}
				if (event.defaultPrevented || (kit._echo && kit._echo.i === frame && kit._echo.t === event.type)) {
					return;
				}
				if ((event.target || '').tagName === 'IFRAME') {
					return;
				}
				frame.contentWindow.postMessage(
					{ data: event.detail || event.data, type: event.type, wrap: -1 },
					IS_FILE ? '*' : location.origin
				);
			});
			return;
		}
		kit._echo = { i: frame, t: data.type };
		kit.say(data.data || data.detail, data.type, frame, data.wrap || 1);
		kit._echo = null;
	});
	kit.views = new Map();
	// Height of the body, from ResizeObserver entries or measured directly.
	kit.size = function (entries) {
		const box = ((entries || [])[0] || '').borderBoxSize || '';
		let height = (box[0] || box).blockSize;
		if (height === undefined) {
			height = doc.body ? doc.body.getBoundingClientRect().height : 0;
		}
		return { height: Math.ceil(height) };
	};
	kit.watch = {};
	// Tell the parent our height, so that it can size our iframe (see kit.ear('style')).
	kit.watch.resize = function (entries) {
		const size = kit.size(entries);
		if (size.height === kit.watch.last) {
			return;
		}
		kit.watch.last = size.height;
		kit.up(size, 'style');
	};
	// Start watching the size of the body, again if the body was replaced. Only in iframes.
	kit.watch.start = function () {
		if (!doc.body || kit.watch.body === doc.body || win === win.parent) {
			return;
		}
		kit.watch.body = doc.body;
		kit.watch.last = undefined;
		if (kit.watch.ro) {
			kit.watch.ro.disconnect();
		}
		if (win.ResizeObserver) {
			kit.watch.ro = new ResizeObserver(kit.watch.resize);
			kit.watch.ro.observe(doc.body);
		} else {
			kit.watch.resize();
		}
	};
	// Dispatch 'join' and 'join>tagname' on a newly added node and all its descendants.
	kit.watch.join = function (node) {
		if (!node || !node.nodeName) {
			return;
		}
		node.dispatchEvent(new CustomEvent('join>' + node.nodeName.toLowerCase(), { bubbles: true }));
		node.dispatchEvent(new CustomEvent('join', { bubbles: true }));
		Array.from(node.children || []).forEach(kit.watch.join);
	};
	(kit.watch.observer = new MutationObserver((mutations) => {
		mutations.forEach((mutation) => {
			mutation.addedNodes.forEach((node) => {
				kit.watch.join(node);
			});
		});
		kit.watch.start();
		if (kit.vars && kit.vars.sync) {
			kit.vars.sync();
		}
		if (win !== win.parent) {
			kit.watch.resize();
		}
	})).observe(doc.documentElement || doc, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true
	});
	kit.watch.start();
	kit.vars = {};
	kit.vars.face = 'font-family font-size font-weight font-style line-height color'.split(' ');
	// Resolve var(--x, fallback) references in a value. `seen` stops circular references.
	kit.vars.fix = function (value, vars, seen) {
		return String(value || '')
			.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (match, key, fallback) => {
				seen = seen || {};
				if (seen[key]) {
					return fallback || '';
				}
				seen[key] = 1;
				return kit.vars.fix(vars[key] || fallback || '', vars, seen);
			})
			.trim();
	};
	// Copy the custom properties (--*) of a style declaration into `out`.
	kit.vars.take = function (css, out) {
		let index;
		let key;
		let value;
		if (!css) {
			return out;
		}
		for (index = 0; index < css.length; index += 1) {
			key = css[index];
			if (key.slice(0, 2) !== '--') {
				continue;
			}
			value = css.getPropertyValue(key);
			if (value) {
				out[key] = value;
			}
		}
		value = css.getPropertyValue && css.getPropertyValue('--font');
		if (value) {
			out['--font'] = value;
		}
		return out;
	};
	// Collect custom properties from the rules that match `element`, including nested rules.
	kit.vars.rule = function (element, out, rules) {
		let index;
		let rule;
		let css;
		if (!rules) {
			return out;
		}
		for (index = 0; index < rules.length; index += 1) {
			rule = rules[index];
			if (rule.conditionText && win.matchMedia && !win.matchMedia(rule.conditionText).matches) {
				continue;
			}
			if (rule.cssRules) {
				kit.vars.rule(element, out, rule.cssRules);
				continue;
			}
			css = rule.style;
			if (!css || !rule.selectorText) {
				continue;
			}
			try {
				if (!element.matches(rule.selectorText)) {
					continue;
				}
			} catch (e) {
				continue;
			}
			kit.vars.take(css, out);
		}
		return out;
	};
	// All custom properties of an element: style sheets, then inline, then computed style.
	kit.vars.get = function (element) {
		const out = {};
		for (let index = 0; index < doc.styleSheets.length; index += 1) {
			try {
				kit.vars.rule(element, out, doc.styleSheets[index].cssRules);
			} catch (error) {
				// The rules of a style sheet from another site cannot be read.
			}
		}
		kit.vars.take(element.style, out);
		kit.vars.take(win.getComputedStyle(element), out);
		return out;
	};
	// The page's custom properties (root element, then body), with var() references resolved.
	kit.vars.all = function () {
		let key;
		const vars = kit.vars.get(doc.documentElement);
		if (doc.body) {
			const bodyVars = kit.vars.get(doc.body);
			for (key in bodyVars) {
				vars[key] = bodyVars[key];
			}
		}
		for (key in vars) {
			vars[key] = kit.vars.fix(vars[key], vars);
		}
		return vars;
	};
	// Copy the inline custom properties of `source` (our iframe element) to `target`. A value that
	// the page itself changed since the last copy is kept.
	kit.vars.pull = function (source, target) {
		let written;
		let key;
		let value;
		let current;
		source = source && source.style;
		if (!source) {
			return;
		}
		target = target || doc.documentElement;
		if (!target) {
			return;
		}
		written = target._kitVar || (target._kitVar = {});
		for (let index = 0; index < source.length; index += 1) {
			key = source[index];
			if (key.slice(0, 2) !== '--') {
				continue;
			}
			value = source.getPropertyValue(key);
			current = target.style.getPropertyValue(key);
			if (written[key] && current && current !== written[key]) {
				continue;
			}
			target.style.setProperty(key, value);
			written[key] = value;
		}
	};
	// Give the framed document the font and text colour of the iframe element around it.
	kit.vars.ink = function (frame, frameDoc, root) {
		let frameStyle;
		let index;
		let key;
		let value;
		frameDoc = frameDoc || (frame && frame.contentDocument);
		root = root || (frameDoc && frameDoc.documentElement);
		if (!frame || !root) {
			return;
		}
		try {
			frameStyle = win.getComputedStyle(frame);
		} catch (e) {
			return;
		}
		for (index = 0; index < kit.vars.face.length; index++) {
			key = kit.vars.face[index];
			value = frameStyle && frameStyle.getPropertyValue(key);
			// root keeps the page's rem (like a div), the body takes the iframe's text size
			if (value) {
				root.style.setProperty(
					key,
					key === 'font-size' ? win.getComputedStyle(doc.documentElement).fontSize : value
				);
				if (frameDoc.body) {
					frameDoc.body.style.setProperty(key, value);
				}
			}
		}
	};
	// Copy this page's custom properties to an iframe element and into its document. A value that
	// the framed page changed itself is kept.
	kit.vars.put = function (frame) {
		let frameDoc;
		let root;
		let rootStyle;
		let vars;
		let written;
		let key;
		let value;
		let current;
		try {
			if (!frame) {
				return;
			}
			vars = kit.vars.all();
			for (key in vars) {
				frame.style.setProperty(key, vars[key]);
			}
			frameDoc = frame.contentDocument;
			if (!frameDoc) {
				return;
			}
			root = frameDoc.documentElement;
			if (!root) {
				return;
			}
			if (frame._kitDoc !== frameDoc) {
				frame._kitDoc = frameDoc;
				frame._kitVar = {};
			}
			rootStyle = frame.contentWindow && frame.contentWindow.getComputedStyle(root);
			written = frame._kitVar || (frame._kitVar = {});
			for (key in vars) {
				value = vars[key];
				current = rootStyle ? rootStyle.getPropertyValue(key) : root.style.getPropertyValue(key);
				if (written[key] && current && current !== written[key]) {
					continue;
				}
				root.style.setProperty(key, value);
				written[key] = value;
			}
			kit.vars.ink(frame, frameDoc, root);
		} catch (error) {
			// The framed page is of another origin: it keeps its own look.
		}
	};
	// Update every iframe now; kit.vars.sync does it once per animation frame.
	kit.vars.push = function () {
		doc.querySelectorAll('iframe').forEach((frame) => kit.vars.put(frame));
	};
	kit.vars.sync = function () {
		if (kit.vars.wait) {
			return;
		}
		kit.vars.wait = win.requestAnimationFrame(() => {
			kit.vars.wait = 0;
			kit.vars.push();
		});
	};
	// Framed page: take over the parent's variables right away. A cross-origin parent throws.
	if (win.parent !== win) {
		try {
			if (win.parent.kit && win.parent.kit.vars && win.frameElement) {
				win.parent.kit.vars.put(win.frameElement);
			}
			kit.vars.pull(win.frameElement);
		} catch (error) {
			// The parent is of another origin: we keep our own look.
		}
	}
	kit.frame = {};
	// May this event type pass through the iframe? Its `flow` attribute, if any, lists the types.
	kit.frame.pass = function (frame, type) {
		if (!frame || !frame.hasAttribute('flow')) {
			return 1;
		}
		const allowed = (' ' + (frame.getAttribute('flow') || '').trim() + ' ').replace(/\s+/g, ' ');
		return allowed.indexOf(' ' + type + ' ') > -1;
	};
	kit.frame.visible = function (frame) {
		let rect;
		let style;
		if (!frame || !frame.isConnected) {
			return 0;
		}
		rect = frame.getBoundingClientRect();
		if (!rect || rect.width < 2 || rect.height < 2) {
			return 0;
		}
		style = win.getComputedStyle(frame);
		if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
			return 0;
		}
		return 1;
	};
	// The main iframe: the one named in the URL hash, else .main / .page, else the visible one with
	// the highest z-index, and among equals the one with the largest visible area.
	kit.frame.active = function () {
		let bestZ;
		let bestArea;
		const hash = (location.hash || '').replace(/^#/, '');
		let frameByHash;
		if (
			hash &&
			(frameByHash = doc.getElementById(hash)) &&
			frameByHash.tagName === 'IFRAME' &&
			kit.frame.visible(frameByHash)
		) {
			return frameByHash;
		}
		let best =
			doc.querySelector('iframe.main.page') ||
			doc.querySelector('iframe.main') ||
			doc.querySelector('iframe.page');
		if (best && kit.frame.visible(best)) {
			return best;
		}
		best = null; // hidden, so compare all the others
		const viewWidth = win.innerWidth || doc.documentElement.clientWidth || 0;
		const viewHeight = win.innerHeight || doc.documentElement.clientHeight || 0;
		doc.querySelectorAll('iframe').forEach((frame) => {
			if (!kit.frame.visible(frame)) {
				return;
			}
			const rect = frame.getBoundingClientRect();
			const visibleWidth = Math.max(0, Math.min(viewWidth, rect.right) - Math.max(0, rect.left));
			const visibleHeight = Math.max(0, Math.min(viewHeight, rect.bottom) - Math.max(0, rect.top));
			const area = visibleWidth * visibleHeight;
			if (area <= 0) {
				return;
			}
			const zIndex = parseInt(win.getComputedStyle(frame).zIndex, 10) || 0;
			if (
				!best ||
				zIndex > bestZ ||
				(zIndex === bestZ && area > bestArea) ||
				(zIndex === bestZ && area === bestArea) // the last one lies on top
			) {
				best = frame;
				bestZ = zIndex;
				bestArea = area;
			}
		});
		return best;
	};
	kit.frame.isMain = function (frame) {
		return !!(frame && frame === kit.frame.active());
	};
	// Let the framed page scroll.
	kit.frame.setMainScroll = function (frame) {
		try {
			const frameDoc = frame && frame.contentDocument;
			if (!frameDoc) {
				return;
			}
			frame._kitSubLocked = 0;
			const body = frameDoc.body || frameDoc.documentElement;
			frameDoc.documentElement.style.overflow = '';
			frameDoc.documentElement.style.overscrollBehavior = '';
			if (body) {
				body.style.overflow = '';
				body.style.overscrollBehavior = '';
				body.style.touchAction = '';
			}
			frame.style.overscrollBehavior = '';
			frame.style.touchAction = '';
		} catch (error) {
			// A page of another origin scrolls as it likes.
		}
	};
	// Stop the framed page from scrolling itself: only the main frame scrolls.
	kit.frame.setSubScroll = function (frame) {
		try {
			const frameDoc = frame && frame.contentDocument;
			if (!frameDoc) {
				return;
			}
			frame._kitSubLocked = 1;
			const body = frameDoc.body || frameDoc.documentElement;
			frameDoc.documentElement.style.overflow = 'hidden';
			frameDoc.documentElement.style.overscrollBehavior = '';
			if (body) {
				body.style.overflow = 'hidden';
				body.style.overscrollBehavior = '';
				body.style.touchAction = '';
			}
			frame.style.overscrollBehavior = '';
			frame.style.touchAction = '';
		} catch (error) {
			// As above.
		}
	};
	kit.frame.refresh = function () {
		doc.querySelectorAll('iframe').forEach((frame) => {
			if (kit.frame.isMain(frame)) {
				kit.frame.setMainScroll(frame);
			} else {
				kit.frame.setSubScroll(frame);
			}
		});
	};
	// Apply the right scroll mode now and again after each load of the iframe.
	kit.frame.lockScroll = function (frame) {
		if (!frame) {
			return;
		}
		function apply() {
			if (kit.frame.isMain(frame)) {
				kit.frame.setMainScroll(frame);
			} else {
				kit.frame.setSubScroll(frame);
			}
		}
		apply();
		frame.addEventListener('load', apply);
	};
	kit.ear(
		// Set up every iframe that is added to the page.
		'join>iframe',
		(kit.add = function (event) {
			kit.views.set(event.target.contentWindow, event.target);
			kit.vars.put(event.target);
			event.target.addEventListener('load', () => {
				kit.vars.put(event.target);
			});
			kit.frame.lockScroll(event.target);
			kit.frame.refresh();
		})
	);
	win[ADD_LISTENER]('hashchange', kit.frame.refresh);
	win[ADD_LISTENER]('load', kit.vars.push);
	win[ADD_LISTENER]('resize', kit.vars.sync);
	win[ADD_LISTENER]('pageshow', kit.vars.push);
	win[ADD_LISTENER]('transitionend', kit.vars.push, true);
	win[ADD_LISTENER]('animationend', kit.vars.push, true);
	kit.ear(
		// An iframe reported its height (kit.watch.resize): size the iframe element to fit.
		'style',
		(event) => {
			if (!event.target || !event.target.style) {
				return;
			}
			event.preventDefault();
			let height = (event.detail || '').height;
			let value;
			if (height !== undefined && height !== null && height !== '') {
				if (isNaN(height)) {
					value = height;
				} else {
					const style = win.getComputedStyle(event.target);
					height = +height;
					if (style.boxSizing === 'border-box') {
						height +=
							(parseFloat(style.borderTopWidth) || 0) +
							(parseFloat(style.borderBottomWidth) || 0) +
							(parseFloat(style.paddingTop) || 0) +
							(parseFloat(style.paddingBottom) || 0);
					}
					value = Math.ceil(height) + 'px';
				}
				if (event.target.style.height !== value) {
					event.target.style.height = value;
				}
			}
		},
		document
	);

	(function () {
		// HTTP-like messaging. A request {ask: id, url, body, to} travels as an 'http' event to the
		// frame that serves it, and the answer {reply: id, code, body} comes back the same way.
		//   jobs           open requests by id: {ok, no} = asked here, {view} = sent to that iframe,
		//                  {back} = came from that iframe
		//   queues         iframe -> requests waiting; an iframe handles one at a time (busyWith)
		//   readyUrls      iframe -> URL it has loaded and is ready to serve
		//   hiddenFrames   URL -> hidden iframe made for requests without a target
		//   earlyRequests  requests that came in before kit.createServer()
		let handledRequest;
		let sending;
		let server;
		let earlyRequests = [];
		let sequence = 0;
		const idPrefix = Math.random().toString(36).slice(2);
		const jobs = {};
		const hiddenFrames = {};
		const readyUrls = new WeakMap();
		const queues = new WeakMap();
		const busyWith = new WeakMap();
		function resolveRoot(node) {
			return node === win ? doc : node || doc;
		}
		// The value for a node: follow the `name` of each ancestor below `top` down into `body`.
		function readValue(node, top, body) {
			if (node !== top) {
				body = readValue(node.parentNode, top, body);
				const key = node.getAttribute && node.getAttribute('name');
				if (key && body != null) {
					body = body[key];
				}
			}
			return body;
		}
		// The name of the outermost [name] between `node` and `top`, i.e. the key in the body object.
		function topName(node, top) {
			let key;
			let name;
			while (node !== top) {
				name = node.getAttribute && node.getAttribute('name');
				if (name) {
					key = name;
				}
				node = node.parentNode;
			}
			return key;
		}
		// Fill the [name] elements inside `top` from `body`. Elements whose value is missing or false
		// are hidden; names that are not in `body` are left alone. Returns `top`.
		kit.bind = function (top, body) {
			let nodes;
			let index;
			let node;
			let value;
			top = resolveRoot(top);
			top.bound = body;
			nodes = top.querySelectorAll('[name]');
			for (index = 0; index < nodes.length; index += 1) {
				node = nodes[index];
				if (body == null || !(topName(node, top) in Object(body))) {
					continue;
				}
				value = readValue(node, top, body);
				node.hidden = value === undefined || value === null || value === false;
				if (node.hidden || (value && typeof value === 'object')) {
					continue;
				}
				if (/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)) {
					node.value = value;
				} else {
					node.textContent = value;
				}
			}
			return top;
		};
		// Absolute URL without its hash. Throws if it is not same-origin (or not file: on disk).
		function localUrl(raw) {
			const parsed = new URL(raw || location.href, location.href);
			if (IS_FILE ? parsed.protocol !== 'file:' : location.origin !== parsed.origin) {
				throw new TypeError('Kit URL must be local');
			}
			parsed.hash = '';
			return parsed.href;
		}
		// A usable frame name: '' for empty names and for _blank, _self and the like.
		function frameName(raw) {
			raw = '' + (raw || '');
			return raw[0] === '_' ? '' : raw;
		}
		// Send an 'http' message to an iframe. `sending` stops our own listener from handling it.
		function sendTo(view, message) {
			sending = message;
			kit.say(message, 'http', view);
			sending = null;
		}
		// Get or create the job for a request id. It fails after kit.wait ms (default about 5 s).
		function openJob(id) {
			let job = jobs[id];
			if (job) {
				return job;
			}
			job = jobs[id] = {};
			// kit.wait: a page whose requests can run long (a git clone) sets it
			job.stop = setTimeout(() => {
				closeJob(id, 1);
			}, kit.wait || 5099);
			return job;
		}
		// Forget a job and free its iframe for the next request. `shouldReject` fails its promise.
		function closeJob(id, shouldReject) {
			const job = jobs[id];
			if (!job) {
				return;
			}
			delete jobs[id];
			clearTimeout(job.stop);
			if (job.view) {
				const list = queues.get(job.view) || [];
				const index = list.findIndex((request) => request.ask === id);
				if (index > -1) {
					list.splice(index, 1);
				}
				if (busyWith.get(job.view) === id) {
					busyWith.delete(job.view);
				}
				// next request after this reply's message is handled: said during it, kit's echo guard drops it
				Promise.resolve().then(() => {
					pump(job.view);
				});
			}
			if (shouldReject && job.no) {
				job.no(new Error());
			}
			return job;
		}
		// Hand a reply to whoever asked: a promise here, the iframe it came from, or our parent.
		function deliverReply(message) {
			const job = closeJob(message.reply);
			if (job && job.ok) {
				if (message.code < 300) {
					job.ok(message.body);
				} else {
					const error = new Error(message.body || message.code);
					error.status = message.code;
					error.body = message.body;
					job.no(error);
				}
				return;
			}
			if (job && job.back) {
				sendTo(job.back, message);
				return;
			}
			if (win !== win.parent) {
				kit.up(message, 'http');
			}
		}
		function fail(req, code, body) {
			deliverReply({ reply: req.ask, code, body });
		}
		// All iframes with this name, except `excluded`.
		function findFrames(wantedName, excluded) {
			return [].filter.call(doc.getElementsByName(wantedName), (frame) => {
				return frame !== excluded && frame.tagName === 'IFRAME';
			});
		}
		// Send the next queued request to an iframe, first loading the right URL if needed.
		function pump(view) {
			if (busyWith.has(view)) {
				return;
			}
			const list = queues.get(view);
			if (!list || !list.length) {
				queues.delete(view);
				return;
			}
			const request = list[0];
			if (readyUrls.get(view) !== request.url) {
				let frameUrl;
				try {
					frameUrl = localUrl(view.getAttribute('src'));
				} catch (error) {
					frameUrl = '';
				}
				if (frameUrl !== request.url || view.readyState) {
					readyUrls.delete(view);
					view.readyState = 0;
					view.src = request.url + '#kit';
				}
				return;
			}
			list.shift();
			busyWith.set(view, request.ask);
			request.to = '';
			sendTo(view, request);
		}
		// Queue a request for an iframe.
		function enqueue(view, request) {
			if (!view || !view.contentWindow) {
				throw new TypeError();
			}
			// already queued there: a relayed duplicate of the same request (else it runs twice and the 2nd reply leaves the view busy forever)
			if ((jobs[request.ask] || '').view === view) {
				return;
			}
			try {
				if (view.readyState && localUrl(view.contentWindow.location.href) === request.url) {
					readyUrls.set(view, request.url);
				}
			} catch (error) {
				// Another origin, or not loaded: pump() loads the right page.
			}
			const queue = queues.get(view) || [];
			queue.push(request);
			queues.set(view, queue);
			openJob(request.ask).view = view;
			pump(view);
		}
		// An iframe finished loading: if it shows the URL we expect, start sending requests to it.
		function onFrameReady(event) {
			let readyUrl;
			const view = event.target;
			if (!view || view.tagName !== 'IFRAME') {
				return;
			}
			try {
				readyUrl = localUrl(event.detail || view.getAttribute('src'));
			} catch (error) {
				return;
			}
			if (readyUrl !== localUrl(view.getAttribute('src'))) {
				return;
			}
			readyUrls.set(view, readyUrl);
			pump(view);
		}
		// Send a request to the frame named request.to: one of ours, else ask our parent.
		// 409 = the name is ambiguous, 410 = the iframe is gone, 404 = not found.
		function routeByName(request, excluded) {
			const matches = findFrames(request.to, excluded);
			if (matches.length > 1) {
				fail(request, 409);
				return;
			}
			if (matches.length) {
				try {
					enqueue(matches[0], request);
				} catch (error) {
					fail(request, 410);
				}
				return;
			}
			if (win !== win.parent) {
				kit.up(request, 'http');
				return;
			}
			fail(request, 404);
		}
		// Handle a request with this page's kit.createServer() handler. 501 = the page has none.
		function serve(request, response) {
			request.query = kit.querystring.parse(new URL(request.url).search);
			if (!server) {
				if (doc.readyState === 'loading') {
					earlyRequests.push(request);
				} else {
					fail(request, 501);
				}
				return;
			}
			handledRequest = 1;
			response = response || { status: 200, sent: 0 };
			response.end =
				response.end ||
				function (body) {
					if (response.sent) {
						return;
					}
					response.sent = 1;
					deliverReply({ reply: request.ask, code: response.status, body });
				};
			// Reply with the body last given to kit.bind(node), else the request body, else `node`.
			response.send = function (node, body) {
				node = resolveRoot(node);
				body = node.bound;
				node.bound = undefined;
				response.end(body === undefined ? (node.nodeType ? request.body : node) : body);
				return node;
			};
			Promise.resolve()
				.then(() => {
					return server(request, response);
				})
				.then(
					(result) => {
						if (!response.sent) {
							response.end(result);
						}
					},
					(error) => {
						if (!response.sent) {
							response.status = 500;
							response.end(error.message || '' + error);
						}
					}
				);
		}
		// Serve the requests that arrived early. `isFinal`: the page has loaded, so without a handler
		// they now fail.
		function serveEarly(isFinal) {
			const waiting = earlyRequests;
			earlyRequests = [];
			waiting.forEach((request) => {
				if (isFinal && !server) {
					fail(request, 501);
				} else {
					serve(request);
				}
			});
		}
		// Give a request an id and return a promise for its reply.
		function sendRequest(request, send) {
			return new Promise((resolve, reject) => {
				const id = (request.ask = idPrefix + ++sequence);
				const job = openJob(id);
				job.ok = resolve;
				job.no = reject;
				try {
					send(request);
				} catch (error) {
					closeJob(id);
					reject(error);
				}
			});
		}
		// The hidden iframe for a URL, created on first use.
		function hiddenFrame(frameUrl) {
			let view = hiddenFrames[frameUrl];
			if (view && view.isConnected) {
				return view;
			}
			view = doc[CREATE_ELEMENT]('iframe');
			view.hidden = true;
			view.src = frameUrl + '#kit';
			(doc.body || doc.documentElement).appendChild(view);
			return (hiddenFrames[frameUrl] = view);
		}
		// Send `body` to a page and get a promise for its answer. `to` is a URL or an iframe; `target`
		// is an iframe or a frame name, and by default a hidden iframe is used.
		kit.fetch = function (to, body, target) {
			let view;
			let frameUrl;
			try {
				if (to && to.tagName === 'IFRAME') {
					view = to;
					frameUrl = view.getAttribute('src');
					if (!frameUrl) {
						throw new TypeError('Kit iframe needs a URL');
					}
				} else {
					frameUrl = to;
				}
				frameUrl = localUrl(frameUrl);
				const request = { url: frameUrl, body, to: '' };
				if (view) {
					return sendRequest(request, (message) => {
						enqueue(view, message);
					});
				}
				if (target && target.tagName === 'IFRAME') {
					return sendRequest(request, (message) => {
						enqueue(target, message);
					});
				}
				if (target) {
					const targetName = frameName(target);
					if (!targetName) {
						return Promise.reject(Object.assign(new Error(400), { status: 400 }));
					}
					request.to = targetName;
					return sendRequest(request, (message) => {
						routeByName(message);
					});
				}
				return sendRequest(request, (message) => {
					enqueue(hiddenFrame(frameUrl), message);
				});
			} catch (error) {
				return Promise.reject(error);
			}
		};
		// Set the handler(request, response) of this page. Its return value is the reply, unless it
		// called response.end() or response.send(). A page opened with a ?query also gets that as a
		// request, once.
		kit.createServer = function (handler) {
			server = handler || function () {};
			Promise.resolve().then(serveEarly);
			if (location.search && location.hash !== '#kit') {
				win[ADD_LISTENER]('load', () => {
					if (handledRequest) {
						return;
					}
					serve(
						{ url: location.href, body: kit.querystring.parse(location.search) },
						{ status: 200, end: function () {} }
					);
				});
			}
		};
		kit.ears.http = 1;
		doc[ADD_LISTENER]('ready', onFrameReady);
		win[ADD_LISTENER]('http', (event) => {
			const message = event.detail;
			if (!message || sending === message) {
				return;
			}
			if (message.reply) {
				deliverReply(message);
				return;
			}
			if (!message.ask) {
				return;
			}
			const sourceFrame = event.target && event.target.tagName === 'IFRAME' ? event.target : null;
			// a duplicate of a request already on its way: once
			if (sourceFrame) {
				if ((jobs[message.ask] || '').back === sourceFrame) {
					return;
				}
				openJob(message.ask).back = sourceFrame;
			}
			if (message.to) {
				routeByName(message, sourceFrame);
			} else {
				serve(message);
			}
		});
		win[ADD_LISTENER]('DOMContentLoaded', () => {
			serveEarly(1);
		});

		// Form fields as an object; repeated names become arrays.
		function formData(form) {
			const data = {};
			new FormData(form).forEach((value, key) => {
				data[key] = data[key] === undefined ? value : [].concat(data[key], value);
			});
			return data;
		}
		// A POST form whose target is a frame name is sent with kit.fetch instead of a page load.
		win[ADD_LISTENER]('submit', (event) => {
			const form = event.target;
			const targetName = form && frameName(form.target);
			if (!targetName || form.tagName !== 'FORM' || form.method !== 'post' || event.defaultPrevented) {
				return;
			}
			event.preventDefault();
			kit.fetch(form.action, formData(form), targetName);
		});
	})();

	// Is it a page of this site (or, opened from disk, a file)?
	kit.isLocal = function (path) {
		try {
			const url = new URL(path, location.href);
			return IS_FILE ? url.protocol === 'file:' : url.origin === location.origin;
		} catch (error) {
			return false; // not a URL
		}
	};
	location.__dirname = location.href.split('/').slice(0, -1).join('/');
	// location.path = 'page.html' opens that page in an iframe (made on first use) as the main one.
	Object.defineProperty(location, 'path', {
		get: function () {
			return kit.path;
		},
		set: function (path) {
			if (!path) {
				return;
			}
			path = path.replace(location.__dirname, '').replace(/^\.?\//, '');
			// Anyone can link to this page with a hash of their choice, such as #javascript:...
			if (!kit.isLocal(path)) {
				return;
			}
			if (kit.path === (kit.path = path)) {
				return;
			}
			let view = doc.getElementById(path);
			if (!view) {
				view = doc[CREATE_ELEMENT]('iframe');
				view.id = path;
				view.src = path;
				doc.body.appendChild(view);
			}
			doc.querySelectorAll('.main').forEach((page) => {
				page.classList.remove('main');
			});
			view.classList.add('main', 'page');
			if (location.hash.slice(1) !== path) {
				location.hash = path;
			}
			kit.frame.refresh();
		}
	});

	kit.querystring = {
		parse: function (query) {
			return Object.fromEntries(new URLSearchParams(query));
		}
	};
	kit.fs = {
		// fs.createReadStream(url).pipe(res): "reads" a page by loading it in an iframe, and ends the
		// response with that iframe element.
		createReadStream(file) {
			file = (file || '').replace(location.__dirname + '/', '').split('#')[0];
			let piped = 0;
			return {
				_: {},
				on(event, callback) {
					this._[event] = callback;
					if (event == 'open') {
						setTimeout(callback, 0);
					}
					return this;
				},
				pipe(dest) {
					let frame;
					const stream = this;
					if (piped) {
						return dest;
					}
					piped = 1;
					function onLoad() {
						frame.onload = null;
						if (stream._.data) {
							stream._.data(frame);
						}
						if (stream._.end) {
							stream._.end();
						}
						dest.end(frame);
					}
					frame = doc[GET_BY_ID](file);
					if (frame) {
						setTimeout(onLoad, 0);
					} else {
						frame = doc[CREATE_ELEMENT]('iframe');
						frame.onload = onLoad;
						frame.id = frame.src = file;
						doc.body.appendChild(frame);
					}
					return dest;
				}
			};
		},
		// Placeholders, so that code written for Node can be loaded.
		readFileSync: function () {},
		readFile: function () {},
		writeFileSync: function () {},
		writeFile: function () {},
		createWriteStream: function () {},
		readdir: function () {}
	};

	win[ADD_LISTENER]('DOMContentLoaded', () => {
		const body = doc.body;
		body.classList.add('main', 'page');
		body.id = kit.path = location.href.replace(location.__dirname + '/', '').split('#')[0];
		(function () {
			// Open the page named in the new hash. A leading '.' or '/' is removed first.
			function change(event) {
				event = event || '';
				event = event.detail || event.data || event;
				const hash = (event.newURL || '').split('#')[1] || '';
				if (hash[0] == '.') {
					location.hash = hash.slice(1);
					return;
				}
				if (hash[0] == '/') {
					location.hash = hash.slice(1);
					return;
				}
				if (!event && !hash) {
					return;
				}
				location.path = hash;
				if (event) {
					kit.up({ newURL: event.newURL, oldURL: event.oldURL }, 'hashchange');
				}
			}
			win[ADD_LISTENER]('hashchange', change);
		})();
		kit.frame.refresh();
	});
	// Replace `iframe.onload` so that a handler runs once the framed page has announced 'ready',
	// or 99 ms after the native load event if it does not.
	let proto = HTMLIFrameElement.prototype;
	while (proto && !(nativeOnload = Object.getOwnPropertyDescriptor(proto, 'onload'))) {
		proto = Object.getPrototypeOf(proto);
	}
	nativeOnload = nativeOnload || {};
	Object.defineProperty(HTMLIFrameElement.prototype, 'onload', {
		set: function (handler) {
			const frame = this;
			if (frame.contentWindow) {
				kit.views.set(frame.contentWindow, frame);
			}
			if (!handler) {
				if (nativeOnload.set) {
					nativeOnload.set.call(frame, null);
				}
				return;
			}
			const onLoad = function (event) {
				if (frame.readyState) {
					return handler.call(frame, event);
				}
				let done = false;
				const runOnce = function () {
					if (done) {
						return;
					}
					done = true;
					handler.call(frame, event);
				};
				kit.ear(
					'ready',
					() => {
						frame.readyState = 1;
						runOnce();
					},
					frame
				);
				setTimeout(runOnce, 99);
			};
			if (nativeOnload.set) {
				nativeOnload.set.call(frame, onLoad);
			} else {
				frame.addEventListener('load', onLoad);
			}
		}
	});
	kit.up(location.href, 'ready');
})();
