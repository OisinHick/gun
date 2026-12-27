;(function(){

let EMPTY;
const Gun = require('./root');
// back() / back(1): parent chain. back(-1), any other negative number, or back(Infinity): root. back(n): n levels up.
// back('a.b') or back([...]): walk up and return the first context with that property path.
// back(fn): walk up calling fn(ctx) until it returns something other than undefined.
Gun.chain.back = function (target, option) {
	let current;
	target = target || 1;
	if (target < 0 || target === Infinity) {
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
		}
		return context.back ? context.back.$.back(target, option) : undefined;
	}
	if (typeof target === 'function') {
		for (current = context; current; current = current.back) {
			const result = target(current, option);
			if (result !== undefined) {
				return result;
			}
		}
		return;
	}
	if (typeof target === 'number') {
		return (context.back || context).$.back(target - 1);
	}
	return this;
};
EMPTY = Object.create(null);
	
}());