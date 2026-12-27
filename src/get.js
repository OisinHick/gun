;(function(){

let isValid;
let EMPTY;
const Gun = require('./root');
const PARTS_WAIT = 50; // milliseconds that on() waits for more parts of an answer
// off() removes a chain from its parent. Put it back when it is used again.
// off() also removes the chains above and below it, so all of them up to the root are put back.
const reattach = (Gun.on.reattach = function (context) {
	if (context.left !== undefined) {
		context.left = undefined;
	}
	for (let ancestor = context; ancestor; ancestor = ancestor.back) {
		if (ancestor.leaving) {
			ancestor.leaving = false; // it is in use again: do not finish the off() that waits for once()
		}
	}
	for (let parent; context && (parent = context.back); context = parent) {
		if (!context.get || context.mapped) {
			continue;
		}
		const siblings = parent.next || (parent.next = Object.create(null));
		if (!siblings[context.get]) {
			siblings[context.get] = context;
			if (parent.gone) {
				delete parent.gone[context.get];
			}
		}
	}
});
// off() keeps a weak reference to the chain it removes. While the program still holds that chain in a
// variable, get() must return the same one: two chains for one key would each have a part of the data.
const WeakReference = typeof WeakRef === 'function' ? WeakRef : undefined;
Gun.on.gone = function (parent, context) {
	if (!WeakReference || !context.get) {
		return;
	}
	(parent.gone || (parent.gone = Object.create(null)))[context.get] = new WeakReference(context);
};
function revive(key, parentContext) {
	const gone = parentContext.gone;
	const reference = gone && gone[key]; // `gone` has no prototype
	if (!reference) {
		return;
	}
	delete parentContext.gone[key];
	const context = reference.deref();
	if (context) {
		reattach(context);
	}
	return context;
}
// get(string): return the cached child chain for key (root children are soul chains, children
// of soul or key chains are key "has" chains). get(fn, opt): internal read subscription used
// by on/once (adds the callback to context.any and sends a GET 'out'). get(fn, true): resolve the soul.
// Numbers become strings, link objects become their soul, plain objects go to get.next (LEX).
Gun.chain.get = function (key, callback, options) {
	let batchPerContext;
	let listenerId;
	let root;
	let readOptions;
	let context;
	let gun;
	let scratch;
	if (typeof key === 'string') {
		if (key.length == 0) {
			gun = this.chain();
			gun._.err = { err: Gun.log('0 length key!', key) };
			if (callback) {
				callback.call(gun, gun._.err);
			}
			return gun;
		}
		const parent = this;
		context = parent._;
		const children = context.next || EMPTY;
		gun = children[key];
		if (!gun) {
			gun = key && (revive(key, context) || cache(key, parent));
		}
		gun = gun && gun.$;
	} else if (typeof key === 'function') {
		if (callback === true) {
			soul(this, key, callback, options);
			return this;
		}
		gun = this;
		context = gun._;
		reattach(context);
		readOptions = callback || {};
		root = context.root;
		readOptions.at = context;
		readOptions.ok = key;
		// chain id -> the write batch it is already waiting for
		batchPerContext = {};
		// Core read callback. Resolves links to the linked node's cached data. Waits while a put
		// on this chain started before this listener is still running ("stun"), and batches
		// until the end of the current write ("hatch"). Then calls the callback in on() style
		// (data, key, msg, listener), v2020 style (msg, listener), or legacy style (msg with put = data).
		function any(msg, listener, isFinal, isLate) {
			let scratch;
			if (any.stun) {
				return;
			}
			scratch = root.pass;
			if (scratch && !scratch[listenerId]) {
				return;
			}
			const dataContext = msg.$._;
			const linkingContext = (msg.$$ || '')._;
			let data = (linkingContext || dataContext).put;
			const isNonCoreChain = !dataContext.has && !dataContext.soul;
			let stunCheck = {};
			if (isNonCoreChain || data === undefined) {
				// Non-core chains and uncached data: read the value from the message itself.
				const update = msg.put || '';
				data = update['='] !== undefined ? update['='] : update[':'];
				if (data === undefined) {
					data = msg.put;
				}
			}
			scratch = Gun.valid(data);
			const isLink = typeof scratch === 'string';
			// The chain whose cache the data comes from.
			let source = linkingContext || dataContext;
			if (isLink) {
				const linkedContext = root.$.get(scratch)._;
				scratch = linkedContext.put;
				if (scratch !== undefined) {
					source = linkedContext;
				}
				if (scratch !== undefined || readOptions.not) {
					data = scratch;
				}
			}
			// on() is not called for "not found". Such an answer can be late: the data was written while it
			// was passed on, and the listener has had that from the write itself.
			if (readOptions.not && (data === undefined || msg.put === undefined)) {
				return;
			}
			if (readOptions.stun === undefined) {
				scratch = root.stun;
				if (scratch && scratch.on) {
					context.$.back((ancestor) => {
						// Is this chain, or a parent, being written by a put that started before this listener?
						scratch.on('' + ancestor.id, (stunCheck = {}));
						if (stunCheck.run && stunCheck.run < any.id) {
							return stunCheck;
						}
					});
					// or the chain the data came from?
					if (!stunCheck.run) {
						scratch.on('' + dataContext.id, (stunCheck = {}));
					}
					// or the chain that linked to it?
					if (!stunCheck.run && linkingContext) {
						scratch.on('' + linkingContext.id, (stunCheck = {}));
					}
					if (any.id > stunCheck.run) {
						if (!stunCheck.stun || stunCheck.stun.end) {
							stunCheck.stun = scratch.on('stun');
							stunCheck.stun = stunCheck.stun && stunCheck.stun.last;
						}
						if (stunCheck.stun && !stunCheck.stun.end) {
							// Try again when that write ends.
							(stunCheck.stun.add || (stunCheck.stun.add = {}))[listenerId + dataContext.id] =
								function () {
									any(msg, listener, 1);
								};
							return;
						}
					}
				}
				// Not found: keep waiting for the end of the batch.
				if (data === undefined) {
					isFinal = 0;
				}
				scratch = root.hatch;
				if (scratch && !scratch.end && readOptions.hatch === undefined && !isFinal) {
					// Data arrives one field at a time, but developers want one callback per batch. So
					// queue this call, once per chain, for when the root finishes the batch (see fire()).
					if (batchPerContext[dataContext.$._.id] === scratch) {
						return;
					}
					batchPerContext[dataContext.$._.id] = scratch;
					scratch.push(() => {
						any(msg, listener, 1);
					});
					return;
				}
				batchPerContext = {};
			}
			// Counts the changes of the node that this is about; only on() needs it.
			let version = 0;
			let changedNode;
			if (readOptions.not && !isNonCoreChain) {
				// A node can come from the cache of a key chain that links to it.
				scratch = ((data || '')._ || '')['#'];
				if (scratch && (root.next || '')[scratch]) {
					source = root.next[scratch];
				}
				changedNode = source.soul ? source : (root.next || '')[(msg.put || '')['#']];
				version = (changedNode || '').tick || 0;
			}
			// Within one pass, call this listener only once per chain. But localStorage answers in the same
			// pass, after the call for what is in memory, and can have more fields.
			if (root.pass) {
				const passId = listenerId + dataContext.id;
				if (root.pass[passId] === version + 1) {
					return;
				}
				root.pass[passId] = version + 1;
			}
			if (changedNode) {
				// on() is called when the data changed, not for every message about it. Messages without
				// news are common: a read is answered from the cache and then by every peer, each in
				// several parts, and a write that began before on() ends after it. The node counts its
				// changes in `tick` (see map() in root).
				version = source.id + ':' + version;
				// One listener below a map() has many items. Any other has one value, which can reach
				// it through several chains (the key, and the node that it links to).
				const position = belowMap ? source.id : '';
				const told = any.told || (any.told = Object.create(null));
				if (told[position] === version) {
					return;
				}
				// The answer to a read can have many parts, marked with '%' until the last one. Wait a moment for
				// the rest of them, or a large node would call back once for every few fields. But not for
				// all: a very large node still shows up while it loads.
				const answer = ((msg._ || '').msg || '')['%'];
				if (answer && data && typeof data === 'object' && !isLate) {
					const late = any.late || (any.late = Object.create(null));
					if (!late[position]) {
						late[position] = setTimeout(() => {
							delete late[position];
							any(msg, listener, 1, 1);
						}, PARTS_WAIT);
					}
					return;
				}
				told[position] = version;
			}
			if (readOptions.on) {
				readOptions.ok.call(dataContext.$, data, dataContext.get, msg, listener || any);
				return;
			}
			if (readOptions.v2020) {
				readOptions.ok(msg, listener || any);
				return;
			}
			// Compatible with 2019: put is the data itself.
			msg = Object.assign(Object.create(null), msg);
			msg.put = data;
			readOptions.ok.call(readOptions.as, msg, listener || any);
		}
		const belowMap = !!context.$.back((ancestor) => ancestor.mapped || undefined);
		any.at = context;
		any.once = readOptions.once;
		any.lookup = readOptions.lookup || readOptions.run !== undefined; // for a soul, see put() and soul()
		(context.any || (context.any = {}))[(listenerId = String.random(7))] = any;
		any.off = function () {
			any.stun = 1;
			if (!context.any) {
				return;
			}
			delete context.any[listenerId];
		};
		any.rid = ridOf;
		// Compared with a put's run number to see which one started first.
		any.id = readOptions.run || ++root.once;
		// root.pass marks which listeners a request is for, so that existing listeners are not called again.
		// There is one flag for all levels of nested maps.
		scratch = root.pass;
		(root.pass = {})[listenerId] = 1;
		readOptions.out = readOptions.out || { get: {} };
		context.on('out', readOptions.out);
		root.pass = scratch;
		return gun;
	} else if (typeof key === 'number') {
		return this.get('' + key, callback, options);
	} else {
		const linkedSoul = isValid(key);
		if (typeof linkedSoul === 'string') {
			return this.get(linkedSoul, callback, options);
		}
		const { next } = this.get;
		if (next) {
			gun = next(this, key);
		}
	}
	if (!gun) {
		// Nothing above handled the key.
		gun = this.chain();
		gun._.err = { err: Gun.log('Invalid get request!', key) };
		if (callback) {
			callback.call(gun, gun._.err);
		}
		return gun;
	}
	if (callback && typeof callback === 'function') {
		gun.get(callback, options);
	}
	return gun;
};
// Create the child chain for `key` and remember it in the parent's `next`.
function cache(key, parent) {
	const parentContext = parent._;
	let children = parentContext.next;
	const gun = parent.chain();
	const childContext = gun._;
	if (!children) {
		children = parentContext.next = Object.create(null);
	}
	children[(childContext.get = key)] = childContext;
	if (parent === parentContext.root.$) {
		childContext.soul = key;
	} else if (parentContext.soul || parentContext.has) {
		childContext.has = key;
	}
	return childContext;
}
// Resolve a chain's soul and call callback(soul). Concurrent callers are queued on `jam`.
// Without opt.super, not-found replies are skipped until there have been more of them than
// configured peers.
function soul(gun, callback, options, context) {
	const chainContext = gun._;
	let notFoundCount = 0;
	const knownSoul = chainContext.soul || chainContext.link;
	if (knownSoul) {
		return callback(knownSoul, context, chainContext);
	}
	if (chainContext.jam) {
		return chainContext.jam.push([callback, context]);
	}
	chainContext.jam = [[callback, context]];
	gun.get(
		(msg, listener) => {
			const { opt } = chainContext.root;
			if (msg.put === undefined && !opt.super && ++notFoundCount <= Object.keys(opt.peers).length) {
				// Another peer may still have it. (A relay, `super`, does not wait for its peers.)
				return;
			}
			listener.rid(msg);
			let source = msg.$;
			source = (source && source._) || {};
			const waiting = chainContext.jam;
			delete chainContext.jam;
			for (const [waitingCallback, waitingContext] of waiting) {
				if (waitingCallback) {
					waitingCallback(
						source.link || source.soul || Gun.valid(msg.put) || ((msg.put || {})._ || {})['#'],
						waitingContext,
						msg,
						listener
					);
				}
			}
			Gun.on.finishOff(chainContext);
		},
		{ lookup: true, out: { get: { '.': true } } }
	);
	return gun;
}
// listener.rid(msg): unsubscribe from a chain. A mapped chain only remembers the chain it was
// asked about, and returns true if it was asked before.
function ridOf(source) {
	const context = this.at || this.on;
	if (!source || context.soul || context.has) {
		return this.off();
	}
	source = source.$ || source;
	source = source._ || source;
	source = source.id;
	if (!source) {
		return;
	}
	const seen = this.seen || (this.seen = {});
	const alreadySeen = seen[source];
	if (alreadySeen) {
		return true;
	}
	seen[source] = true;
}
EMPTY = Object.create(null);
isValid = Gun.valid;
	
}());