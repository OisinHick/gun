// lib/monotype.js — save and restore the text selection (cursor) while the HTML around it
// changes, for rich-text editors whose content is synced through GUN.
//
// Browser-only, loaded with a <script> tag (examples/docs.html, examples/party.html,
// test/normalize/normalize.html). Needs jQuery as `$`. Defines the global `monotype`.
//
//   const saved = monotype(root);   // remember the selection inside `root`
//   ...replace the HTML of root...
//   saved.restore();                // select the same text again
//
// The selection is stored as character counts from the start of `root`, plus "hints": the empty
// nodes passed on the way back to the nearest text, which tell apart places with an equal count.
//
// Fields of the returned state object:
//   root  jQuery element that counts are relative to     R  the browser Range
//   s, e  start / end character count                    d  direction: 1 forward, -1 backward
//   t     selected text                                  L  length of the text in root
//   H     original range (H.R) and start / end hints     T  9 characters before / after
// and the methods range, restore, and from monotype.late: get, remove, insert, wrap, select.

var monotype =
	monotype ||
	(function (monotype) {
		monotype.win = typeof window !== 'undefined' ? window : undefined; // requiring it in Node does no harm
		// With no arguments, a new empty Range. Otherwise the current selection's Range, with a
		// `direction` property added (1 forward, -1 backward).
		monotype.range = function (rangeIndex) {
			const doc = monotype.win.document;
			if (!arguments.length) {
				return doc.createRange();
			}
			const selection = monotype.win.getSelection();
			let range;
			if (selection.rangeCount) {
				range = selection.getRangeAt(rangeIndex || 0);
			} else {
				range = doc.createRange();
				range.setStart(doc.body, 0);
			}
			const anchor = selection.anchorNode;
			let end = selection.focusNode || range.startContainer;
			if (anchor === end) {
				range.direction = selection.anchorOffset <= selection.focusOffset ? 1 : -1;
			} else if (anchor && $.contains(anchor, end)) {
				const siblings = $(anchor).contents();
				if (siblings.index(end) < 0) {
					end = $(end).parentsUntil(anchor).last()[0];
				}
				// Compare immediate descendants to see which comes first.
				range.direction = selection.anchorOffset <= siblings.index(end) ? 1 : -1;
			} else {
				// Checking against startContainer fails going backward.
				range.direction = anchor === range.endContainer ? -1 : 1;
			}
			return range;
		};
		// Select a Range, or restore a monotype state object. Backward selections are rebuilt with
		// selection.extend(), because a Range itself has no direction.
		monotype.restore = function (range) {
			if (range.R && range.restore) {
				range.restore();
				return;
			}
			const selection = monotype.win.getSelection();
			selection.removeAllRanges();
			if (range.direction < 0) {
				const { startContainer, startOffset } = range;
				range.setStart(range.endContainer, range.endOffset);
				selection.addRange(range);
				selection.extend(startContainer, startOffset);
			} else {
				selection.addRange(range);
			}
		};
		// Is this a text node?
		monotype.text = function (node) {
			return !!node && node.nodeType === 3;
		};
		// The previous (or, with `forward`, the next) deepest node in document order, staying inside
		// `root`; null at the end.
		monotype.prev = function (node, root, forward) {
			while (node && node !== root) {
				const sibling = forward ? node.nextSibling : node.previousSibling;
				if (sibling) {
					return monotype.deep(sibling, forward ? -1 : Infinity).container;
				}
				node = node.parentNode;
			}
			return null;
		};
		monotype.next = function (node, root) {
			return monotype.prev(node, root, 1);
		};
		// Go down from a (node, offset) position to the leaf it points at: {container, offset}.
		// Infinity means the end of the node, and -1 its start.
		monotype.deep = function (node, offset) {
			const children = $(node).contents();
			if (children.length) {
				const index = Math.min(Math.max(offset, 0), children.length - 1);
				const child = children[index];
				return monotype.deep(child, monotype.text(child) ? 0 : offset);
			}
			const { length } = $(node).text();
			return { container: node, offset: length && offset !== -1 ? Math.min(offset, length) : 0 };
		};
		// Number of text characters between the start of `root` and a (node, offset) position.
		monotype.count = function (node, offset, root) {
			const position = monotype.deep(node, offset);
			let current = position.container;
			let total = position.offset || 0;
			while ((current = monotype.prev(current, root))) {
				total += $(current).text().length;
			}
			return total;
		};
		// List the nodes from a position back to the nearest text: {t: text, n: 'TEXT' or tag name}.
		monotype.hint = function (node, offset, root) {
			const position = monotype.deep(node, offset);
			let current = position.container;
			const hints = [];
			let text;
			while (current) {
				hints.push({
					t: (text = $(current).text()),
					n: text ? 'TEXT' : current.nodeName
				});
				current = text ? null : monotype.prev(current, root);
			}
			if (hints.length == 1 && hints[0].t) {
				return [];
			}
			text = $(node).contents();
			if (text.length && offset == text.length) {
				hints.push(1); // Indicate that the selection is after the last element.
			}
			return hints;
		};
		// The opposite of count(): find the node and offset for a character count inside `root`.
		// Returns {$: jQuery node, i: offset}.
		monotype.reach = function (target, root, progress) {
			progress = progress || {};
			progress.i = progress.i || progress.offset || 0;
			progress.$ = progress.$
				? progress.$.jquery
					? progress.$
					: $(progress.$)
				: progress.container
					? $(progress.container)
					: $(root);
			let node = monotype.deep(progress.$[0], -1).container;
			while (node) {
				const length = $(node).text().length;
				if (target <= progress.i + length) {
					progress.$ = $(node);
					progress.i = target - progress.i;
					node = null;
				} else {
					progress.i += length;
				}
				node = monotype.next(node, root);
			}
			return progress;
		};
		return monotype;
		// monotype(root, {win}): capture the current selection. `root` is an element, a jQuery set or
		// an earlier state; the default is the body. `win` is for use with an iframe.
	})((element, options) => {
		const mono = monotype;
		mono.win = (options && options.win) || window;
		const state = { root: $((element && element.root) || element || mono.win.document.body) };
		state.R = mono.range(0);
		state.H = {};
		state.H.R = $.extend({}, state.R);
		state.d = state.R.direction || 1;
		state.t = state.R.toString();
		state.H.s = mono.hint(state.R.startContainer, state.R.startOffset, state.root[0]);
		state.s = mono.count(state.R.startContainer, state.R.startOffset, state.root[0]);
		let text = mono.deep(state.R.startContainer, state.R.startOffset);
		if (!text.offset && !state.H.s.length) {
			state.s += 0.1;
		} // At the beginning of a text, not at the end of a text.
		state.H.e = mono.hint(state.R.endContainer, state.R.endOffset, state.root[0]);
		if (state.R.collapsed) {
			state.e = state.s;
		} else {
			state.e = mono.count(state.R.endContainer, state.R.endOffset, state.root[0]);
			text = mono.deep(state.R.endContainer, state.R.endOffset);
			if (!text.offset && !state.H.e.length) {
				state.e += 0.1;
			} // Same as above.
		}
		text = state.root.text();
		state.L = text.length;
		state.T = {
			s: text.slice(state.s - 9, state.s),
			e: text.slice(state.e, state.e + 9),
			t: function () {
				return state.T.s + state.T.e;
			}
		};
		// Build a Range for the saved selection in the current DOM.
		state.range = function () {
			state.H = state.H || {};
			const range = mono.range();
			// Use the hints to step from the counted position over empty nodes to the original one.
			const applyHint = function (position, hints) {
				if (!hints || !hints.length) {
					return position;
				}
				let node = position.$[0];
				const skipped = [];
				let steps = 0;
				let parent;
				while ((node = mono.next(node, state.root[0])) && ++steps < hints.length) {
					parent = $(node).text();
					if (parent) {
						node = null;
					} else {
						skipped.push(node);
					}
				}
				node = $(skipped[skipped.length - 1] || position.$);
				parent = node.parent();
				if (
					hints[hints.length - 1] === 1 ||
					(steps && skipped.length === steps && skipped.length < hints.length - 1)
				) {
					return {
						i: parent.contents().length,
						$: parent
					};
				}
				if (skipped.length < hints.length - 1) {
					let following = parent.contents().slice((node = parent.contents().index(node)));
					const endIndex =
						following.map(function (offset) {
							return $(this).text() ? node + offset + 1 : null;
						})[0] || parent.contents().length;
					following = following.slice(0, endIndex - node);
					node = following.last()[0];
					if (position.$[0] === node) {
						return position;
					}
					return {
						$: parent,
						i: parent.contents().index(node)
					};
				}
				return {
					i: 0,
					$: node
				};
			};
			const start = applyHint(mono.reach(state.s, state.root[0]), state.H.s);
			const end = applyHint(mono.reach(state.e, state.root[0]), state.H.e);
			range.setStart(start.$[0], parseInt(start.i));
			range.setEnd(end.$[0], parseInt(end.i));
			return range;
		};
		// Select the saved range again, rebuilding it only if the DOM change moved it.
		state.restore = function () {
			if (
				state.R.startOffset !== state.H.R.startOffset ||
				state.R.endOffset !== state.H.R.endOffset ||
				state.R.startContainer !== state.H.R.startContainer ||
				state.R.endContainer !== state.H.R.endContainer
			) {
				state.R = state.range();
			}
			state.R.direction = state.d;
			mono.restore(state.R);
			return state;
		};
		return monotype.late(state, options);
	});
// Add the editing methods to a state object. Each of them changes the document at the
// selection, restores the selection and returns a newly captured state.
monotype.late = function (state, options) {
	let mono = state;
	const isHtml = function (text) {
		return text[0] === '<' && $(text).length;
	};
	const toNodes = function (content) {
		return content.jquery
			? content
			: isHtml(content)
				? $('<div>' + content + '</div>').contents()
				: $(document.createTextNode(content));
	};
	// The leaf node at the start, or if `atEnd` is above 0 at the end, of the selection. Without
	// an argument, both containers.
	mono.get = function (atEnd) {
		if (atEnd === undefined) {
			return $([mono.R.startContainer, mono.R.endContainer]);
		}
		return monotype.deep(
			(atEnd = atEnd && atEnd > 0) ? mono.R.endContainer : mono.R.startContainer,
			atEnd ? mono.R.endOffset : mono.R.startOffset
		).container;
	};
	// Delete the selected content.
	mono.remove = function (unused, range) {
		range = mono.R || mono.range();
		range.deleteContents();
		monotype.restore(range);
		mono = monotype(mono, options);
		return mono;
	};
	// Replace the selection with HTML, text or a jQuery set, and select its last node.
	mono.insert = function (content, range) {
		content = toNodes(content);
		range = mono.R || mono.range();
		range.deleteContents();
		$(content.get().reverse()).each(function () {
			range.insertNode(this);
		});
		range.selectNodeContents(content.last()[0]);
		monotype.restore(range);
		mono = monotype(mono, options);
		return mono;
	};
	// Wrap the selected content in an element given as HTML.
	mono.wrap = function (wrapper, range) {
		let wrapped;
		wrapper = toNodes(wrapper);
		wrapper = wrapper[0];
		range = mono.R || mono.range();
		if (monotype.text(range.startContainer) || monotype.text(range.endContainer)) {
			const contents = range.cloneContents();
			range.deleteContents();
			wrapped = $(wrapper);
			wrapped.html(contents);
			wrapped = wrapped[0];
			range.insertNode(wrapped);
		} else {
			range.surroundContents(wrapper);
		}
		range.selectNodeContents(wrapped || wrapper);
		monotype.restore(range);
		mono = monotype(mono, options);
		return mono;
	};
	// Select from startNode/startOffset to endNode/endOffset. endNode may be left out, as in
	// select(node, 2, 5). Negative offsets count from the end.
	mono.select = function (startNode, startOffset, endNode, endOffset) {
		const range = mono.R || mono.range();
		const thirdArg = endNode;
		startNode = $(startNode);
		if ($.isNumeric(endNode)) {
			endNode = endOffset || startNode;
			endOffset = thirdArg;
		} else {
			endNode = endNode || startNode;
		}
		endNode = $(endNode);
		endOffset = $.isNumeric(endOffset) ? endOffset : $.isNumeric(startOffset) ? startOffset : Infinity;
		startOffset = startOffset || 0;
		if (startOffset < 0) {
			const length = startNode.contents().length || startNode.text().length;
			startOffset = length + startOffset;
		}
		if (endOffset < 0) {
			const length = endNode.contents().length || endNode.text().length;
			endOffset = length + endOffset;
		}
		if (endOffset === Infinity) {
			range.selectNodeContents(startNode[0]);
		} else {
			range.setStart(startNode[0], startOffset);
			range.setEnd(endNode[0], endOffset);
		}
		monotype.restore(range);
		mono = monotype(mono, options);
		return mono;
	};
	return mono;
};
