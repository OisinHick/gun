;(function(){

const Gun = require('./root');
// on("event", fn): raw listener on this chain's event emitter. on(fn, opt): persistent
// subscription, which is gun.get(fn, {on:1, not:1}), so it is called with (data, key, msg, listener)
// and undefined (not found) data is skipped. The option
// `change` (or true) of older versions has no effect.
Gun.chain.on = function (tag, callbackOrOptions, listenerContext, options) {
	const gun = this;
	const context = gun._;
	if (typeof tag === 'string') {
		if (!callbackOrOptions) {
			return context.on(tag);
		}
		const handle = context.on(tag, callbackOrOptions, listenerContext || context, options);
		if (listenerContext && listenerContext.$) {
			(listenerContext.subs || (listenerContext.subs = [])).push(handle);
		}
		return gun;
	}
	const readOptions = callbackOrOptions === true ? { change: true } : callbackOrOptions || {};
	readOptions.not = 1;
	readOptions.on = 1;
	gun.get(tag, readOptions);
	return gun;
};
// Rules for once():
// 1. If cached, be fast, but never read during a write.
// 2. Do not trigger other listeners. Do get called, even if nothing is found.
// 3. One callback may be passed to many once() chains and each must resolve. To cancel them all
//    early, check a flag of your own at the top of the callback.
// once(callback): wait opt.wait ms (default 99) after the latest data, following links, then call
// callback(data, key) one time and unsubscribe (soul/key chains). Without a callback it returns a chain.
Gun.chain.once = function (callback, options) {
	let current;
	options = options || {};
	if (!callback) {
		return chainableOnce(this, options);
	}
	const wait = options.wait === 0 ? 0 : options.wait || 99;
	const gun = this;
	const context = gun._;
	const root = context.root;
	const listenerId = String.random(7);
	gun.get(
		function (data, key, msg, listener) {
			const dataChain = this;
			let dataContext = dataChain._;
			const timers = dataContext.one || (dataContext.one = {});
			// The items of map(fn) that are plain values all come from one chain.
			const onceId = dataContext.has || dataContext.soul ? listenerId : listenerId + msg.get;
			if (listener.stun) {
				return;
			}
			if (timers[onceId] === '') {
				return;
			}
			current = Gun.valid(data);
			if (current === true) {
				fireOnce();
				return;
			}
			// A link: wait for the linked node.
			if (typeof current === 'string') {
				// Its data normally follows. When there is none, nothing else would call back.
				clearTimeout(timers[onceId]);
				timers[onceId] = setTimeout(fireOnce, wait);
				return;
			}
			clearTimeout((context.one || '')[listenerId]); // "not found" timers are only set on this context
			clearTimeout(timers[onceId]);
			timers[onceId] = setTimeout(fireOnce, wait);
			function fireOnce(isRetry) {
				// Non-core chain types.
				if (!dataContext.has && !dataContext.soul) {
					dataContext = { put: data, get: key };
				}
				current = dataContext.put;
				if (current === undefined) {
					current = ((msg.$$ || '')._ || '').put;
				}
				if (current === undefined) {
					current = dataContext.left; // off() was called meanwhile
				}
				if (typeof Gun.valid(current) === 'string') {
					current = root.$.get(current)._.put;
					if (current === undefined && !isRetry) {
						// The linked node has not arrived. Give it one more chance.
						timers[onceId] = setTimeout(() => {
							fireOnce(1);
						}, wait);
						return;
					}
				}
				if (listener.stun) {
					return;
				}
				if (timers[onceId] === '') {
					return;
				}
				timers[onceId] = '';
				// Below a map() it stays, for the other items; `timers` keeps it to one call for each.
				if (context.soul || context.has) {
					listener.off();
					Gun.on.finishOff(context);
				}
				callback.call(dataChain, current, dataContext.get);
			}
		},
		{ on: 1, once: 1 }
	);
	return gun;
};
function chainableOnce(gun, options, chain) {
	Gun.log.once(
		'valonce',
		'Chainable val is experimental, its behavior and API may change moving forward. Please play with it and report bugs and ideas on how to improve it.'
	);
	chain = gun.chain();
	chain._.nix = gun.once(function () {
		// When it was loaded just now, a key has only the link. Pass on the node that it leads to, or
		// map() would take the key itself for an item.
		const soul = Gun.valid(this._.put);
		const linked = typeof soul === 'string' && gun._.root.$.get(soul)._;
		chain._.on('in', linked && linked.put !== undefined ? linked : this._);
	});
	chain._.lex = gun._.lex;
	return chain;
}

// Not the lookups of a put, or it would be lost.
// Not those of once() on one value: they end by themselves, and `once(callback).off()` still calls
// back. Below a map() they go on, for new items.
function stopListening(context) {
	const endsItself = context.soul || context.has;
	Object.keys(context.any || '').forEach((id) => {
		if (context.any[id] && !context.any[id].lookup && !(endsItself && context.any[id].once)) {
			context.any[id].off();
		}
	});
}
// Is a once() or a put here or below still waiting for data that has to come from a disk or a peer?
function isLoading(context) {
	const listeners = Object.keys(context.any || '').map((id) => context.any[id] || '');
	if (listeners.some((any) => any.lookup)) {
		return true;
	}
	const waits = listeners.some((any) => any.once);
	if (waits && (context.soul || context.has)) {
		const soul = Gun.valid(context.put);
		const data = typeof soul === 'string' ? context.root.$.get(soul)._.put : context.put;
		if (data === undefined) {
			return true;
		}
	}
	return Object.keys(context.next || '').some((key) => isLoading(context.next[key]));
}
// once() or a put has its data: do what off() left for later on this chain or one above it.
Gun.on.finishOff = function (context) {
	let topmost;
	for (; context; context = context.back) {
		if (context.leaving) {
			topmost = context;
		}
	}
	if (topmost) {
		topmost.leaving = false;
		topmost.$.off();
	}
};
// The listeners of a map() chain and of all chains below it.
function stopBelow(context) {
	stopListening(context);
	[context.each, context.next].forEach((chains) => {
		Object.keys(chains || '').forEach((id) => stopBelow(chains[id]._ || chains[id]));
	});
}
// Unsubscribe aggressively: remove this chain from its parent, clear listeners, asks and cached
// data (including root.graph for a soul chain), off() linked and child chains, emit 'off'.
Gun.chain.off = function () {
	const gun = this;
	const context = gun._;
	const parentContext = context.back;
	if (!parentContext) {
		return;
	}
	context.ack = 0; // so that it can subscribe again
	stopListening(context);
	if (isLoading(context)) {
		// Without its place in the chain, the answer would not find it. finishOff() comes back here.
		context.leaving = true;
		stopBelow(context);
		return gun;
	}
	if (context.link) {
		delete (context.root.$.get(context.link)._.echo || '')[context.id];
	}
	context.link = undefined;
	delete (context.echo || '')[context.id]; // or link() takes it for linked already when it is used again
	Object.keys(context.each || '').forEach((id) => stopBelow(context.each[id]._));
	context.each = undefined;
	let field = parentContext.next;
	if (field && field[context.get] === context) {
		delete field[context.get];
		Gun.on.gone(parentContext, context);
	}
	field = parentContext.ask;
	if (field && typeof field !== 'function') {
		delete field[context.get];
	}
	field = parentContext.put;
	if (field) {
		delete field[context.get];
		delete ((field._ || '')['>'] || '')[context.get];
	}
	// Its own cache too: while that has a value, "not found" is not passed on, and a put that asks
	// this chain for its soul would wait forever. A once() that is still waiting gets `left`.
	context.left = context.put;
	context.put = undefined;
	field = context.soul;
	if (field) {
		delete parentContext.root.graph[field];
	}
	field = context.next;
	if (field) {
		Object.keys(field).forEach((key, child) => {
			child = field[key];
			child.$.off();
		});
	}
	context.on('off', {});
	return gun;
};
	
}());