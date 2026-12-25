;(function(){

let EMPTY;
const Gun = require('./root');
// back() / back(1): parent chain. back(-1) or back(Infinity): root. back(n): n levels up.
// back('a.b') or back([...]): walk up and return the first context with that property path.
// back(fn): walk up calling fn(ctx) until it returns something other than undefined.
Gun.chain.back = function (target, option) {
	let current;
	target = target || 1;
	if (target === -1 || Infinity === target) {
		return this._.root.$;
	} else if (target === 1) {
		return (this._.back || this._).$;
	}
	const gun = this;
	const context = gun._;
	if (typeof target === 'string') {
		target = target.split('.');
	}
	if (target instanceof Array) {
		let index = 0;
		const pathLength = target.length;
		current = context;
		for (index; index < pathLength; index++) {
			current = (current || EMPTY)[target[index]];
		}
		if (current !== undefined) {
			return option ? gun : current;
		} else if ((current = context.back)) {
			return current.$.back(target, option);
		}
		return;
	}
	if (typeof target === 'function') {
		let result;
		current = { back: context };
		while ((current = current.back) && (result = target(current, option)) === undefined) {}
		return result;
	}
	if (typeof target === 'number') {
		return (context.back || context).$.back(target - 1);
	}
	return this;
};
EMPTY = Object.create(null);
	
}());