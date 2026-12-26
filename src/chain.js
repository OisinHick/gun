;(function(){

const scheduler = setTimeout; // error monitors may replace the global one later, without our .each and .turn
let setState;
let isValid;
let EMPTY;
let getState;
let objectHas;
let randomText;
// WARNING: GUN is very simple, but the JavaScript chaining API around GUN
// is complicated and was extremely hard to build. If you port GUN to another
// language, consider implementing an easier API to build.
const Gun = require('./root');
// Create a child chain context (id, root, back = parent) whose
// 'in'/'out' events go through Gun.on.in and Gun.on.out.
Gun.chain.chain = function (parentChain) {
	const gun = this;
	const parentContext = gun._;
	const chain = new (parentChain || gun).constructor(gun);
	const context = chain._;
	let root;
	context.root = root = parentContext.root;
	context.id = ++root.once;
	context.back = gun._;
	context.on = Gun.on;
	// 'in' listeners meant to see data first must be added before this one. To transform all
	// incoming data, listen on the root instead.
	context.on('in', Gun.on.in, context);
	// 'out' has no such global hook: add a listener on the chain before this one is called.
	context.on('out', Gun.on.out, context);
	return chain;
};

// Chain 'out' handler. Turns a GET at this chain's position into a soul/key lookup:
// answer from the cache when possible, else send it up the chain (to the root, which
// registers ack() via root.ask). Sets 'ask' flags so that link() knows what child chains
// are waiting for once a link resolves.
function output(msg) {
	let query;
	const context = this.as;
	const parentContext = context.back;
	const root = context.root;
	if (!msg.$) {
		msg.$ = context.$;
	}
	this.to.next(msg);
	if (context.err) {
		context.on('in', { put: (context.put = undefined), $: context.$ });
		return;
	}
	query = msg.get;
	if (query) {
		// TODO: could this cause bugs elsewhere?
		if (root.pass) {
			root.pass[context.id] = context;
		}
		if (context.lex) {
			const lexQuery = Object.assign(Object.create(null), msg.get, context.lex);
			query = msg.get = lexQuery;
		}
		if (query['#'] || context.soul) {
			query['#'] = query['#'] || context.soul;
			if (!msg['#']) {
				msg['#'] = randomText(9);
			}
			const soulContext = root.$.get(query['#'])._;
			query = query['.'];
			if (!query) {
				// the whole node
				// Was the full node already asked for? Either way, mark it as asked.
				let alreadyAsked = soulContext.ask;
				alreadyAsked =
					alreadyAsked &&
					(alreadyAsked = alreadyAsked['']) &&
					objectHas(soulContext.ask, '') &&
					alreadyAsked;
				(soulContext.ask || (soulContext.ask = Object.create(null)))[''] = soulContext;
				if (soulContext.put !== undefined) {
					// Send cached data down the chain, and do not ask for it twice.
					soulContext.on('in', soulContext);
					if (alreadyAsked) {
						return;
					}
				}
				msg.$ = soulContext.$;
			} else if (objectHas(soulContext.put, query)) {
				// One field that is cached. TODO: support LEX here
				let alreadyAsked = soulContext.ask;
				alreadyAsked =
					alreadyAsked &&
					(alreadyAsked = alreadyAsked[query]) &&
					objectHas(soulContext.ask, query) &&
					alreadyAsked;
				(soulContext.ask || (soulContext.ask = Object.create(null)))[query] = soulContext.$.get(query)._;
				soulContext.on('in', {
					get: query,
					put: {
						'#': soulContext.soul,
						'.': query,
						':': soulContext.put[query],
						'>': getState(root.graph[soulContext.soul], query)
					}
				});
				if (alreadyAsked) {
					return;
				}
			}
			root.ask(ack, msg);
			return root.on('in', msg);
		}
		if (query['.']) {
			if (context.get) {
				if (Object.plain(query['.'])) {
					// A LEX query: link() sends it once the soul of this node is known.
					const queries = context.lexAsk || (context.lexAsk = Object.create(null));
					queries[JSON.stringify(query)] = msg.$._;
				}
				msg = { get: { '.': context.get }, $: context.$ };
				// TODO: PERF: more elegant way?
				(parentContext.ask || (parentContext.ask = Object.create(null)))[context.get] = msg.$._;
				return parentContext.on('out', msg);
			}
			msg = { get: context.lex ? msg.get : {}, $: context.$ };
			return parentContext.on('out', msg);
		}
		(context.ask || (context.ask = Object.create(null)))[''] = context;
		if (context.get) {
			query['.'] = context.get;
			// TODO: PERF: more elegant way?
			(parentContext.ask || (parentContext.ask = Object.create(null)))[context.get] = msg.$._;
			return parentContext.on('out', msg);
		}
	}
	return parentContext.on('out', msg);
}
Gun.on.out = output;

// Chain 'in' handler: data arriving at a chain. Converts the legacy message format, avoids loops
// (msg.seen), switches the message to this chain when needed, handles unlinks, updates the
// chain caches if the state is not older than the root graph, calls listeners (context.any = get/on
// callbacks, context.echo = linked chains), passes it to the matching child chain, then calls link().
function input(msg, context) {
	let soul;
	let update;
	let gun;
	context = context || this.as;
	const root = context.root;
	gun = msg.$ || (msg.$ = context.$);
	const dataContext = (gun || '')._ || EMPTY;
	update = msg.put || '';
	soul = update['#'];
	let key = update['.'];
	const change = update['='] !== undefined ? update['='] : update[':'];
	let state = update['>'] || -Infinity;
	let childContext;
	let currentState;
	if (
		msg.put !== undefined &&
		(update['#'] === undefined ||
			update['.'] === undefined ||
			(update[':'] === undefined && update['='] === undefined) ||
			update['>'] === undefined)
	) {
		// Legacy format: put holds a value or a node instead of one field update. Convert and re-send.
		if (!isValid(update)) {
			soul = ((update || '')._ || '')['#'];
			if (!soul) {
				console.log('chain not yet supported for', update, '...', msg, context);
				return;
			}
			gun = context.root.$.get(soul);
			// Only the first keys are sent in this turn. The later ones are for the same listener
			// (root.pass, see get), or every listener of this chain would run again for each key.
			const pass = root.pass;
			return scheduler.each(Object.keys(update).sort(), (key) => {
				// TODO: PERF: Object.keys is slow. BUG? Re-entrant logic may depend on this being synchronous.
				if (key == '_' || (state = getState(update, key)) === undefined) {
					return;
				}
				const outerPass = root.pass;
				root.pass = pass || outerPass;
				context.on('in', {
					$: gun,
					put: { '#': soul, '.': key, '=': update[key], '>': state },
					VIA: msg
				});
				root.pass = outerPass;
			});
		}
		// TODO: This could be buggy: it approximates the update from cached data that may have changed.
		context.on('in', {
			$: dataContext.back.$,
			put: {
				'#': (soul = dataContext.back.soul),
				'.': (key = dataContext.has || dataContext.get),
				'=': update,
				'>': getState(dataContext.back.put, key)
			},
			via: msg
		});
		return;
	}
	// Stop messages that loop back to a chain they have visited.
	if ((msg.seen || '')[context.id]) {
		return;
	}
	(msg.seen || (msg.seen = function () {}))[context.id] = context;

	if (context !== dataContext) {
		// The message comes from another chain: pass on a copy with this chain as its context.
		// (Soul chains never have a different context.)
		update = Object.assign(Object.create(null), msg);
		update.get = context.get || update.get;
		if (!context.soul && !context.has) {
			// Unknown (non-core) chain type: keep a reference to where the message came from.
			update.$$$ = update.$$$ || context.$;
		} else if (dataContext.soul) {
			// A key chain that is linked to a soul chain: `$` is this chain, `$$` the linked one.
			update.$ = context.$;
			update.$$ = update.$$ || dataContext.$;
		}
		msg = update;
	}
	unlink(msg, context);

	if ((context.soul || msg.$$) && state >= (currentState = getState(root.graph[soul], key))) {
		// Cache for this peer's own chains. It may hold local edits that the root graph does not have.
		update = root.$.get(soul)._;
		update.put = setState(update.put, key, state, change, soul);
	}
	if (
		!dataContext.soul &&
		state >= (currentState === undefined ? getState(root.graph[soul], key) : currentState) &&
		(childContext = (root.$.get(soul)._.next || EMPTY)[key])
	) {
		// The same for the key chain of this field. TODO: PERF: avoid re-caching on echoes.
		childContext.put = change;
		update = isValid(change);
		if (typeof update === 'string') {
			childContext.put = root.$.get(update)._.put || change; // share the cache of the node it links to
		}
	}

	// Call listeners in order: this event, the chain's read callbacks, then linked chains.
	if (this.to) {
		this.to.next(msg);
	}
	// TODO: Only do this for chain types we recognize? Other listeners could then filter for themselves.
	// TODO: PERF: Object.keys is slow. BUG: re-entrant logic may depend on this being synchronous.
	if (context.any) {
		scheduler.each(
			Object.keys(context.any),
			(listener) => {
				listener = context.any[listener];
				if (listener) {
					listener(msg);
				}
			},
			0,
			99
		);
	}
	// TODO: PERF: Object.keys is slow. BUG: re-entrant logic may depend on this being synchronous.
	if (context.echo) {
		scheduler.each(
			Object.keys(context.echo),
			(linkedContext) => {
				linkedContext = context.echo[linkedContext];
				if (linkedContext) {
					linkedContext.on('in', msg);
				}
			},
			0,
			99
		);
	}

	if (((msg.$$ || '')._ || dataContext).soul) {
		// Data of a node: also pass it to the child chain of the changed key.
		// TODO: Should this match the check in link()? Are there cases with `$$` that should be skipped?
		childContext = context.next;
		if (childContext && (childContext = childContext[key])) {
			// TODO: use context.ask instead?
			update = Object.assign(Object.create(null), msg);
			update.$ = (msg.$$ || msg.$).get((update.get = key));
			delete update.$$;
			delete update.$$$;
			childContext.on('in', update);
		}
	}

	link(msg, context);
}
Gun.on.in = input;

// If the incoming value is a link {'#': soul}, subscribe this chain to the linked soul's
// chain (via 'echo') so updates on that node flow here, then request whatever child
// chains asked for (whole node or specific keys).
function link(msg, context) {
	context = context || this.as || msg.$._;
	// `$$` means we came from a link and are at the wrong level, unless called directly by map().
	if (msg.$$ && this !== Gun.on) {
		return;
	}
	// Never link to nothing, and never link a soul chain.
	if (!msg.put || context.soul) {
		return;
	}
	const put = msg.put || '';
	let linkedSoul = put['='] || put[':'];
	const root = context.root;
	const linkingContext = root.$.get(put['#']).get(put['.'])._;
	linkedSoul = isValid(linkedSoul);
	if (typeof linkedSoul !== 'string') {
		// map() links to simple data on purpose.
		if (this === Gun.on) {
			(linkingContext.echo || (linkingContext.echo = {}))[context.id] = context;
		}
		if (msg['@'] && context.has && context.ask && !(root.pass || '')[context.id]) {
			// a plain value has no children: answer the ones that wait
			Object.keys(context.ask).forEach((key) => {
				const child = context.ask[key];
				if (child && child !== context && child.has && child.put === undefined) {
					child.on('in', { get: key, put: undefined, $: child.$ });
				}
			});
		}
		return; // otherwise only links can be linked
	}
	if (
		(linkingContext.echo || (linkingContext.echo = {}))[context.id] && // already linked
		!(root.pass || '')[context.id]
	) {
		return;
	} // ...unless a new listener was added, which needs one pass through the existing links.
	// A circular graph would make that pass endless, so allow each link only once per pass.
	let passes = root.pass;
	if (passes) {
		if (passes[linkedSoul + context.id]) {
			return;
		}
		passes[linkedSoul + context.id] = 1;
	}

	// TODO: BUG? Confirm that echoing to itself no longer causes problems.
	(linkingContext.echo || (linkingContext.echo = {}))[context.id] = context;

	if (context.has) {
		context.link = linkedSoul;
	}
	const linkedContext = root.$.get((linkingContext.link = linkedSoul))._;
	(linkedContext.echo || (linkedContext.echo = {}))[linkingContext.id] = linkingContext;
	passes = context.ask || ''; // which data the child chains are waiting for
	if (passes[''] || context.lex) {
		// They need the whole node. TODO: LEX probably has edge case bugs here; needs more tests.
		linkedContext.on('out', { get: { '#': linkedSoul } });
	}
	Object.keys(context.lexAsk || '').forEach((id) => {
		context.lexAsk[id].on('out', { get: { '#': linkedSoul } }); // it adds its own filter
	});
	scheduler.each(
		Object.keys(passes),
		(key, childContext) => {
			// TODO: PERF: Object.keys is slow. BUG? Re-entrant logic may depend on this being synchronous.
			if (!key || !(childContext = passes[key])) {
				return;
			}
			childContext.on('out', { get: { '#': linkedSoul, '.': key } });
		},
		0,
		99
	);
}
Gun.on.link = link;

// When a value becomes undefined (not found) or changes to a different link, clear this
// chain's cache and echo subscription and tell child chains their data is gone (put: undefined).
function unlink(msg, context) {
	let linkedSoul;
	const put = msg.put || '';
	const change = put['='] !== undefined ? put['='] : put[':'];
	const root = context.root;
	let source;
	if (change === undefined) {
		// Not found, for example in a brand new database.
		// TODO: BUG! Clearing could happen late and empty a newer cache. Pass an id to check against?
		// TODO: BUG! What if this is a map? Clearing must be robust against synchronous and asynchronous
		// replies: map links while the parent is streamed, before the child value is set (see the
		// `map val get put` test). "No reply" and "force clear" need to be told apart.
		// A field may be missing, but nothing can clear a soul that has data.
		if (context.soul && context.put !== undefined) {
			return;
		}
		source = (msg.$$ || msg.$ || '')._ || '';
		// Another peer's "not found" must not clear data that we have.
		if (msg['@'] && (source.put !== undefined || context.put !== undefined)) {
			return;
		}
		linkedSoul = context.link || msg.linked;
		if (linkedSoul) {
			delete (root.$.get(linkedSoul)._.echo || '')[context.id];
		}
		if (context.has) {
			// TODO: Also empty links, maps, echoes, acks and asks?
			context.link = null;
		}
		// For example: Alice no longer has a car, so the color of Alice's car is gone too.
		context.put = undefined;
		// TODO: BUG! For maps, only the child concerned should be triggered, not all of them.
		scheduler.each(
			Object.keys(context.next || ''),
			(key, childContext) => {
				// Empty the child chains. TODO: PERF: Object.keys is slow.
				// TODO: BUG? This triggers deeper chains first; does put depend on that order?
				childContext = context.next[key];
				if (!childContext) {
					return;
				}
				if (linkedSoul) {
					delete (root.$.get(linkedSoul).get(key)._.echo || '')[childContext.id];
				}
				// TODO: BUG? Add a check against endless recursion?
				childContext.on(
					'in',
					msg['@']
						? { get: key, put: undefined, $: childContext.$, '@': msg['@'] }
						: { get: key, put: undefined, $: childContext.$ }
				);
			},
			0,
			99
		);
		return;
	}
	// A soul cannot unlink itself.
	if (context.soul) {
		return;
	}
	// The child chain unlinks, not the linked chain. TODO: BUG? Does this cancel maps?
	if (msg.$$) {
		return;
	}
	// Unlink whenever the link changed, but only once, and not when it is first set.
	linkedSoul = isValid(change);
	source = msg.$._ || '';
	if (linkedSoul === source.link || (context.has && !source.link)) {
		if (!(root.pass || '')[context.id] || typeof linkedSoul === 'string') {
			return;
		}
	}
	delete (source.echo || '')[context.id];
	unlink(
		{ get: context.get, put: undefined, $: msg.$, linked: (msg.linked = msg.linked || source.link) },
		context
	);
}
Gun.on.unlink = unlink;

// Reply handler for a GET sent from output(). A not-found is sent down the chain as
// 'in' with put: undefined (only for soul/key chains with no cached data). Data is marked
// 'miss' and merged through Gun.on.put (HAM).
function ack(msg) {
	const request = this.as;
	const context = request.$._;
	const query = request.get || '';
	const node = (msg.put || '')[query['#']] || '';
	if (!msg.put || (typeof query['.'] === 'string' && node[query['.']] === undefined)) {
		if (context.put !== undefined) {
			return;
		}
		// TODO: Only core chains handle "not found" for now, because other chain types caused bugs.
		if (!context.soul && !context.has) {
			return;
		}
		context.ack = (context.ack || 0) + 1;
		context.on('in', {
			get: context.get,
			put: (context.put = undefined),
			$: context.$,
			'@': msg['@']
		});
		return;
	}
	(msg._ || {}).miss = 1;
	Gun.on.put(msg);
}

EMPTY = Object.create(null);
randomText = String.random;
isValid = Gun.valid;
objectHas = Object.has;
const State = Gun.state;
getState = State.is;
setState = State.ify;
	
}());