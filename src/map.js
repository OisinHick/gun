;(function(){

let noop;
const Gun = require('./root');
const previousNext = Gun.chain.get.next;
// get({...}) with a LEX query: {'#': soul} gets that soul; otherwise return a child chain
// that only receives 'in' events whose key matches the query (String.match).
Gun.chain.get.next = function (gun, lex) {
	if (!Object.plain(lex)) {
		return (previousNext || noop)(gun, lex);
	}
	if (
		gun === gun._.root.$ &&
		Object.keys(lex).every((key) => lex[key] === null || lex[key] === undefined)
	) {
		return; // no soul to look for: get() reports it
	}
	let target = lex['#'];
	target = (target || '')['='] || target;
	if (target) {
		return gun.get(target);
	}
	target = gun.chain()._;
	target.lex = lex;
	gun.on('in', function (msg) {
		const key = fieldOf(msg, gun._);
		const pattern = lex['.'] || lex['#'] || lex;
		if (key !== undefined && (String.match.open(pattern) || String.match(key, pattern))) {
			target.on('in', msg);
		}
		this.to.next(msg);
	});
	return target.$;
};
// map(): child chain (cached in context.each) that links to every child node of this node, optionally
// filtered by a LEX. map(fn): experimental transform: fn's return value replaces each item
// (undefined skips it).
Gun.chain.map = function (callbackOrLex) {
	let chain;
	const gun = this;
	const context = gun._;
	let lex;
	if (Object.plain(callbackOrLex)) {
		lex = callbackOrLex['.'] ? callbackOrLex : { '.': callbackOrLex };
		callbackOrLex = undefined;
	}
	if (!callbackOrLex) {
		// One cached chain per filter.
		const chains = context.each || (context.each = Object.create(null));
		const filterId = lex ? JSON.stringify(lex) : '';
		chain = chains[filterId];
		if (chain) {
			return chain;
		}
		chains[filterId] = chain = gun.chain();
		chain._.lex = lex || chain._.lex || context.lex;
		chain._.mapped = true;
		chain._.nix = gun.back('nix');
		gun.on('in', linkMatchingChild, chain._);
		return chain;
	}
	Gun.log.once(
		'mapfn',
		'Map functions are experimental, their behavior and API may change moving forward. Please play with it and report bugs and ideas on how to improve it.'
	);
	chain = gun.chain();
	const chainContext = chain._;
	const items = new Map(); // the last message of each item, for listeners that are added later
	chainContext.on = function (tag, message) {
		const result = Gun.on.apply(this, arguments);
		if (tag === 'out' && message && message.get) {
			replay(chainContext, items);
		}
		return result;
	};
	gun.map().on(function (data, key, msg, eve) {
		const mapped = (callbackOrLex || noop).call(this, data, key, msg, eve);
		let message = msg;
		if (mapped === undefined) {
			items.delete(key);
			return;
		}
		if (Gun.is(mapped)) {
			message = mapped._;
		} else if (data !== mapped) {
			const update = Object.assign(Object.create(null), msg.put);
			update['='] = mapped;
			message = { get: key, put: update };
		}
		items.set(key, message);
		chainContext.on('in', message);
	});
	return chain;
};
// Give the items that map(fn) has already to the listener that asks for them now. Only that one gets
// them: get() has put it in root.pass, which allows one call for each chain, so each item needs its own.
function replay(context, items) {
	const { root } = context;
	const { pass } = root;
	items.forEach(({ $, $$, get, put }) => {
		if (put === undefined) {
			return; // a chain that map(fn) returned, without data yet
		}
		root.pass = Object.assign({}, pass);
		context.on('in', $$ ? { $, $$, get, put } : { $, get, put });
	});
	root.pass = pass;
}
// The field a message is about. A message from a linked node has the key of the link in `get`.
function fieldOf(msg, context) {
	const field = (msg.put || '')['.'];
	const source = msg.$._;
	if (!source.has) {
		return msg.get || field;
	}
	if (msg.$$ && context.mapped) {
		return field; // a field of an item
	}
	// Several chains can stand for one link, so compare the key and what it links to.
	while (
		context &&
		context !== source &&
		!(context.get === source.has && (!context.link || context.link === source.link))
	) {
		context = context.back;
	}
	if (!context) {
		return msg.get || field; // from a chain that is not above this one, such as an item of a map
	}
	return msg.$$ ? field : undefined; // without $$ it is the link itself, or a plain value
}
function linkMatchingChild(msg) {
	this.to.next(msg);
	const mapContext = this.as;
	const gun = msg.$;
	const dataContext = gun._;
	const put = msg.put;
	// Only map over nodes. If the data is not a node there is nothing to map. (This relies on link()
	// filtering out the chains above.)
	if (!dataContext.soul && !msg.$$) {
		return;
	}
	const filter = mapContext.lex;
	const pattern = filter && (filter['.'] || filter['#'] || filter);
	if (filter && !String.match.open(pattern) && !String.match(fieldOf(msg, mapContext.back), pattern)) {
		return;
	}
	Gun.on.link(msg, mapContext);
}
noop = function () {};
	
}());