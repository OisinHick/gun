;(function(){

const User = require('./user');
const SEA = User.SEA;
// user.recall({sessionStorage: true}, callback): browser only. Keeps the login in
// sessionStorage from now on and, if one is stored there, logs in with it.
// The key pair is stored unencrypted.
// TODO: bring back mhelander's expiry code; decide if expiry is core or a plugin.
User.prototype.recall = function (opt, callback) {
	const gun = this;
	const root = gun.back(-1);
	opt = opt || {};
	if (opt && opt.sessionStorage) {
		if (SEA.window) {
			try {
				let session = {};
				session = SEA.window.sessionStorage; // TODO: FIX BUG putting on `.is`!
				if (session) {
					root._.opt.remember = true;
					(gun.back('user')._.opt || opt).remember = true;
					if (session.recall || session.pair) {
						root.user().auth(JSON.parse(session.pair), callback);
					}
				}
			} catch (error) {}
		}
		return gun;
	}
	return gun;
};
	
}());