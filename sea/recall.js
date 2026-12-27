;(function(){

const User = require('./user');
const SEA = User.SEA;
const Gun = User.GUN;
const noop = function () {};
// user.recall({sessionStorage: true}, callback): browser only. Keeps the login in
// sessionStorage from now on and, if one is stored there, logs in with it.
// The key pair is stored unencrypted, until user.leave() or until the tab is closed. The callback
// is the one of user.auth(): it does not run when no login is stored.
User.prototype.recall = function (opt, callback) {
	const gun = this;
	const root = gun.back(-1);
	opt = opt || {};
	if (!opt.sessionStorage || !SEA.window) {
		return gun;
	}
	let session;
	try {
		session = SEA.window.sessionStorage;
	} catch (error) {
		// The browser denies access: there is no login to recall.
	}
	if (!session) {
		return gun;
	}
	root._.opt.remember = true;
	(gun.back('user')._.opt || opt).remember = true;
	if (!session.pair) {
		return gun;
	}
	let pair;
	try {
		pair = JSON.parse(session.pair);
	} catch (error) {
		(callback || noop)({ err: Gun.log('The stored login cannot be read.') });
		return gun;
	}
	root.user().auth(pair, callback, { alias: session.alias });
	return gun;
};
	
}());