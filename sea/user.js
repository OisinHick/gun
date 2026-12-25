;(function(){

let Gun;
const SEA = require('./sea');
if (SEA.window) {
	Gun = SEA.window.GUN || { chain: {} };
} else {
	Gun = require((undefined + '' === typeof MODULE ? '.' : '') + './gun', 1);
}
SEA.GUN = Gun;

// The object returned by gun.user(): a chain with create, auth, leave, recall, etc.
function User(root) {
	this._ = { $: this };
}
// Inherit every chain method (same as Object.create(Gun.chain)).
User.prototype = (function () {
	function Surrogate() {}
	Surrogate.prototype = Gun.chain;
	return new Surrogate();
})();
User.prototype.constructor = User;

// gun.user() returns the user of this instance (only one can be logged in at a time);
// gun.user(pub) returns a plain chain on the graph of the user with that public key.
Gun.chain.user = function (pub) {
	const gun = this;
	let root = gun.back(-1);
	if (pub) {
		pub = SEA.opt.pub((pub._ || '')['#']) || pub;
		return root.get('~' + pub);
	}
	let user = root.back('user');
	if (user) {
		return user;
	}
	root = root._;
	let context = root;
	const uuid = context.opt.uuid || stateId;
	user = context.user = gun.chain(new User());
	context = user._;
	context.opt = {};
	// New souls created by a logged-in user go into that user's graph: '~pub/id'.
	context.opt.uuid = function (callback) {
		let id = uuid();
		let pub = root.user;
		if (!pub || !(pub = pub.is) || !(pub = pub.pub)) {
			return id;
		}
		id = '~' + pub + '/' + id;
		if (callback && callback.call) {
			callback(null, id);
		}
		return id;
	};
	return user;
};
// Default id: the current state (timestamp) in base 36.
function stateId() {
	return Gun.state().toString(36).replace('.', '');
}
Gun.User = User;
User.GUN = Gun;
User.SEA = Gun.SEA = SEA;
module.exports = User;
	
}());