;(function(){

const Gun = require('./root');
// on("event", fn): raw listener on this chain's event emitter. on(fn, opt): persistent
// subscription, which is gun.get(fn, {on:1, not:1}), so it is called with (data, key, msg, listener)
// and undefined (not found) data is skipped. on(fn, true) is shorthand for {change: true}.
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
	let readOptions = callbackOrOptions;
	readOptions = readOptions === true ? { change: true } : readOptions || {};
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
	const onceId = String.random(7);
	gun.get(
		function (data, key, msg, listener) {
			const dataChain = this;
			let dataContext = dataChain._;
			const timers = dataContext.one || (dataContext.one = {});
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
			// A link: wait for the linked node. TODO: BUG? Will that always load?
			if (typeof current === 'string') {
				// Its data normally follows. When there is none, nothing else would call back.
				clearTimeout(timers[onceId]);
				timers[onceId] = setTimeout(fireOnce, wait);
				return;
			}
			clearTimeout((context.one || '')[onceId]); // "not found" timers are only set on this context
			// TODO: BUG? This does not handle chains with several items.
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
						// TODO: Quick fix. Counting acks might be more predictable.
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
				// TODO: What about chains with several items (maps)?
				if (context.soul || context.has) {
					listener.off();
				}
				callback.call(dataChain, current, dataContext.get);
				// TODO: Added as a safety net for the retry above. Probably not needed; try to remove it.
				clearTimeout(timers[onceId]);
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
		chain._.on('in', this._);
	});
	chain._.lex = gun._.lex; // TODO: find a better approach
	return chain;
}

// Not those of once(): they end by themselves, and `once(callback).off()` still calls back.
function stopListening(context) {
	Object.keys(context.any || '').forEach((id) => {
		if (context.any[id] && !context.any[id].once) {
			context.any[id].off();
		}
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
	if (context.link) {
		delete (context.root.$.get(context.link)._.echo || '')[context.id];
	}
	context.link = undefined;
	Object.keys(context.each || '').forEach((id) => stopListening(context.each[id]._));
	context.each = undefined;
	let field = parentContext.next;
	if (field && field[context.get] === context) {
		delete field[context.get];
		Gun.on.gone(parentContext, context);
	}
	// TODO: also delete the once() timers of this chain?
	field = parentContext.any;
	if (field) {
		delete parentContext.any;
		parentContext.any = {};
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
	field = context.map;
	if (field) {
		Object.keys(field).forEach((id, mapped) => {
			mapped = field[id];
			if (mapped.link) {
				parentContext.root.$.get(mapped.link).off();
			}
		});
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