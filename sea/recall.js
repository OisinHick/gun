;(function(){

const User = require('./user');
const SEA = User.SEA;
// user.recall({sessionStorage: true}, callback): browser only. Keeps the login in
// sessionStorage from now on and, if one is stored there, logs in with it.
// The key pair is stored unencrypted, and does not expire. The callback is the one of
// user.auth(): it does not run when no login is stored.
User.prototype.recall = function (opt, callback) {
	const gun = this;
	const root = gun.back(-1);
	opt = opt || {};
	if (!opt.sessionStorage || !SEA.window) {
		return gun;
	}
	try {
		const session = SEA.window.sessionStorage;
		if (session) {
			root._.opt.remember = true;
			(gun.back('user')._.opt || opt).remember = true;
			if (session.pair) {
				root.user().auth(JSON.parse(session.pair), callback, { alias: session.alias });
			}
		}
	} catch (error) {}
	return gun;
};
	
}());