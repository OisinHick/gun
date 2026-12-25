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
		// With no arguments, a new empty Range. Otherwise the current selection's Range, with a
		// `direction` property added (1 forward, -1 backward).
		monotype.range = function (rangeIndex) {
			let range;
			rangeIndex = rangeIndex || 0;
			const win = monotype.win || window;
			const doc = win.document;
			if (!arguments.length) {
				return doc.createRange();
			}
			// `range` is always undefined here, so this branch always runs.
			if (!(win.Range && range instanceof Range)) {
				const selection = win.getSelection ? win.getSelection() : {};
				if (selection.rangeCount) {
					range = selection.getRangeAt(rangeIndex);
				} else if (doc.createRange) {
					range = doc.createRange();
					range.setStart(doc.body, 0);
				} else if (doc.selection) {
					// <IE9
					range = doc.selection.createRange();
					range = range.getBookmark();
				}
				selection.end = selection.extentNode || selection.focusNode || range.startContainer;
				if (selection.anchorNode === selection.end) {
					range.direction =
						selection.anchorOffset <= (selection.extentOffset || selection.focusOffset || 0) ? 1 : -1;
				} else if ($.contains(selection.anchorNode || {}, selection.end || {})) {
					selection.end = $(selection.anchorNode).contents().filter(selection.end).length
						? selection.end
						: $(selection.end).parentsUntil(selection.anchorNode).last()[0];
					// Compare immediate descendants to see which comes first.
					range.direction =
						selection.anchorOffset < $(selection.anchorNode).contents().index(selection.end) ? 1 : -1;
				} else {
					// Checking against startContainer fails going backward.
					range.direction = selection.anchorNode === range.endContainer ? -1 : 1;
				}
			}
			return range;
		};
		// Select a Range, or restore a monotype state object. Backward selections are rebuilt with
		// selection.extend(), because a Range itself has no direction.
		monotype.restore = function (range) {
			const win = monotype.win;
			const doc = win.document;
			if (range.R && range.restore) {
				range.restore();
				return;
			}
			if (win.getSelection) {
				const selection = win.getSelection();
				selection.removeAllRanges();
				if (selection.extend && range.direction < 0) {
					range.esC = range.startContainer;
					range.esO = range.startOffset;
					range.setStart(range.endContainer, range.endOffset);
				}
				selection.addRange(range);
				if (range.esC) {
					selection.extend(range.esC, range.esO);
				}
			} else if (doc.body.createTextRange) {
				// <IE9
				const ieRange = doc.body.createTextRange();
				ieRange.moveToBookmark(range);
				ieRange.select();
			}
		};
		// Is this a text node?
		monotype.text = function (node) {
			return !node ? false : node.nodeType == 3 || node.nodeType == Node.TEXT_NODE;
		};
		// The previous (or, with `forward`, the next) deepest node in document order, staying inside
		// `root`; null at the end.
		monotype.prev = function (node, root, forward) {
			return !node
				? null
				: node === root
					? null
					: node[(forward ? 'next' : 'previous') + 'Sibling']
						? monotype.deep(node[(forward ? 'next' : 'previous') + 'Sibling'], forward ? -1 : Infinity)
								.container
						: monotype.prev($(node).parent()[0], root, forward);
		};
		monotype.next = function (node, root) {
			return monotype.prev(node, root, 1);
		};
		// Go down from a (node, offset) position to the leaf it points at: {container, offset}.
		// Infinity means the end of the node. `children` and `index` are only local slots.
		monotype.deep = function (node, offset, children, index) {
			index = offset === Infinity ? $(node).contents().length - 1 : offset;
			index = index === -1 ? 0 : index;
			children = $(node).contents();
			return children.length
				? monotype.deep(
						(children = children[index < children.length ? index : children.length - 1]),
						monotype.text(children) ? 0 : offset
					)
				: {
						container: node,
						offset:
							$(node).text() && offset !== -1 ? (offset === Infinity ? $(node).text().length : offset) : 0
					};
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
		// monotype(element, {win}): capture the current selection. `win` is for use with an iframe.
	})((element, options) => {
		let state = {};
		const mono = monotype;
		options = options || {};
		mono.win = options.win || window;
		state =
			(element || state).jquery || mono.text(element)
				? { root: $(element || mono.win.document.body) }
				: state;
		state.root = $(state.root || mono.win.document.body);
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
		state.e = (function (node, offset, count, position) {
			if (state.R.collapsed || (offset === state.R.startOffset && node === state.R.startContainer)) {
				return state.s;
			}
			count = mono.count(node, offset, state.root[0]);
			position = mono.deep(node, offset);
			if (!position.offset && !state.H.e.length) {
				count += 0.1;
			} // Same as above.
			return count;
		})(state.R.endContainer, state.R.endOffset);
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
			let start = mono.reach(state.s, state.root[0]);
			start.$.text();
			let end = mono.reach(state.e, state.root[0]);
			end.$.text();
			const range = mono.range();
			// Use the hints to step from the counted position over empty nodes to the original one.
			const applyHint = function (position, hints) {
				let node; // TODO: BUG! Backtracking in non-Chrome and non-IE9+ browsers. IE9 doesn't like end selections.
				if (!hints || !hints.length) {
					return position;
				}
				node = position.$[0];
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
					// tests pass with this condition, yet failed without
					return {
						i: parent.contents().length,
						$: parent
					};
				}
				if (skipped.length < hints.length - 1) {
					// despite above's addition, this still gets activated.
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
			start = applyHint(start, state.H.s);
			end = applyHint(end, state.H.e);
			range.setStart(start.$[0], parseInt(start.i));
			range.setEnd(end.$[0], parseInt(end.i));
			return range;
		};
		// Select the saved range again, rebuilding it only if the DOM change moved it.
		state.restore = function (range) {
			if (
				state.R.startOffset !== state.H.R.startOffset ||
				state.R.endOffset !== state.H.R.endOffset ||
				state.R.startContainer !== state.H.R.startContainer ||
				state.R.endContainer !== state.H.R.endContainer
			) {
				state.R = range = state.range();
			} else {
				range = state.R;
			}
			range.direction = state.d;
			mono.restore(range);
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
		endOffset = $.isNumeric(endOffset) ? endOffset : $.isNumeric(startOffset) ? startOffset : Infinity;
		startOffset = startOffset || 0;
		if (startOffset < 0) {
			const length = startNode.contents().length || startNode.text().length;
			startOffset = length + startOffset;
		}
		if (endOffset < 0) {
			const length = startNode.contents().length || startNode.text().length;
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
