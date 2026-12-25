;(function(){

// gun.then(callback, opt): the value of gun.once() as a promise. Defining `then` also makes
// chains awaitable.
const Gun =
	'undefined' !== typeof GUN
		? GUN || { chain: {} }
		: require(('undefined' === typeof MODULE ? '.' : '') + './gun', 1);
Gun.chain.then = function (callback, opt) {
	const gun = this;
	const promise = new Promise((resolve) => {
		gun.once((data) => resolve(data), opt);
	});
	return callback ? promise.then(callback) : promise;
};
	
}());