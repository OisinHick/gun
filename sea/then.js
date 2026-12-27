;(function(){

// gun.then(callback, opt): the value of gun.once() as a promise. Defining `then` also makes
// chains awaitable. On gun.user() it first waits for a create() or auth() that is busy. It gives the
// data of the account, or undefined if that failed or if nobody has logged in.
const Gun = 'undefined' !== typeof GUN ? GUN || { chain: {} } : require('../gun');
Gun.chain.then = function (callback, opt) {
	const gun = this;
	const isUser = gun.back(-1)._.user === gun;
	const promise = new Promise((resolve) => {
		const read = function (failed) {
			const context = gun._;
			if (isUser && context.ing) {
				// create() and auth() point the user at another node, so do not listen on this one yet.
				(context.waiting = context.waiting || []).push(read);
				return;
			}
			if (isUser && (failed || !context.get)) {
				resolve();
				return;
			}
			gun.once((data) => resolve(data), opt);
		};
		read();
	});
	return callback ? promise.then(callback) : promise;
};
	
}());