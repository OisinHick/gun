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
	let target = lex['#'];
	target = (target || '')['='] || target;
	if (target) {
		return gun.get(target);
	}
	target = gun.chain()._;
	target.lex = lex;
	gun.on('in', function (msg) {
		if (String.match(msg.get || (msg.put || '')['.'], lex['.'] || lex['#'] || lex)) {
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
		chain._.nix = gun.back('nix');
		gun.on('in', linkMatchingChild, chain._);
		return chain;
	}
	Gun.log.once(
		'mapfn',
		'Map functions are experimental, their behavior and API may change moving forward. Please play with it and report bugs and ideas on how to improve it.'
	);
	chain = gun.chain();
	gun.map().on(function (data, key, msg, eve) {
		const mapped = (callbackOrLex || noop).call(this, data, key, msg, eve);
		if (mapped === undefined) {
			return;
		}
		if (data === mapped) {
			return chain._.on('in', msg);
		}
		if (Gun.is(mapped)) {
			return chain._.on('in', mapped._);
		}
		const update = Object.assign(Object.create(null), msg.put);
		update['='] = mapped;
		chain._.on('in', { get: key, put: update });
	});
	return chain;
};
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
	if (filter && !String.match(msg.get || (put || '')['.'], filter['.'] || filter['#'] || filter)) {
		return;
	}
	Gun.on.link(msg, mapContext);
}
noop = function () {};
	
}());