;(function(){

const User = require('./user');
const SEA = User.SEA;
const Gun = User.GUN;
const get = require('./shim').get;
const noop = function () {};
// The logged-in user's key pair, behind a proxy that reads each key on access, so that
// logging or copying the object does not expose the private keys.
User.prototype.pair = function () {
	const user = this;
	let proxy;
	try {
		proxy = new Proxy(
			{ DANGER: '\u2620' },
			{
				get: function (target, property, receiver) {
					let sea;
					if (!get(user, 'is') || !(sea = get(get(user, '_'), 'sea'))) {
						return;
					}
					return get(sea, property);
				}
			}
		);
	} catch (error) {}
	return proxy;
};
// Deprecated: logs in, writes null to every property of the account, then logs out.
User.prototype.delete = async function (alias, pass, callback) {
	console.log('user.delete() IS DEPRECATED AND WILL BE MOVED TO A MODULE!!!');
	const gun = this;
	const user = gun.back('user');
	try {
		user.auth(alias, pass, (ack) => {
			user.map().once(function () {
				this.put(null);
			});
			user.leave();
			(callback || noop)({ ok: 0 });
		});
	} catch (error) {
		Gun.log('User.delete failed! Error:', error);
	}
	return gun;
};
// Deprecated: check `user.is` instead. Resolves to the user's context if someone is logged in,
// otherwise rejects with {err: 'No session!'}.
User.prototype.alive = async function () {
	console.log('user.alive() IS DEPRECATED!!!');
	const user = this.back(-1)._.user;
	if (user && user.is) {
		return user._;
	}
	const err = 'No session!';
	Gun.log(err);
	throw { err };
};
// The keys from `chain` up to its user, joined.
function pathInUser(chain) {
	let path = '';
	chain.back((context) => {
		if (context.is) {
			return;
		}
		path += context.get || '';
	});
	return path;
}
// Unfinished: user.get('name').trust(otherUser) only records the other user's public key in our
// `trust` table, under the path of this chain. Nothing reads that table yet.
// Idea: look up the value on this chain and the trust table for its path, read the path
// for every trusted key, then mix the results.
User.prototype.trust = async function (otherUser) {
	console.log('`.trust` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
	// TODO: BUG: the SEA read listener needs to be async, so core needs to be async too.
	const user = this.back(-1).user();
	const path = pathInUser(this);
	const theirPub = await otherUser.get('pub').then();
	if (!user.is || !path || !theirPub) {
		throw { err: 'Trust needs a logged in user, a path and a user to trust.' };
	}
	user.get('trust').get(path).put(theirPub);
};
// Experimental: lets `recipient` (a user chain) decrypt the value at this path. The path has
// one random secret, stored encrypted for us and, here, for the recipient.
User.prototype.grant = function (recipient, callback) {
	console.log('`.grant` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
	const gun = this;
	const user = gun.back(-1).user();
	const pair = user._.sea;
	const path = pathInUser(gun);
	(async function () {
		let encrypted;
		let secret = await user.get('grant').get(pair.pub).get(path).then();
		secret = await SEA.decrypt(secret, pair);
		if (!secret) {
			secret = SEA.random(16).toString();
			encrypted = await SEA.encrypt(secret, pair);
			user.get('grant').get(pair.pub).get(path).put(encrypted);
		}
		let pub = recipient.get('pub').then();
		let epub = recipient.get('epub').then();
		pub = await pub;
		epub = await epub;
		const sharedSecret = await SEA.secret(epub, pair);
		encrypted = await SEA.encrypt(secret, sharedSecret);
		user.get('grant').get(pub).get(path).put(encrypted, callback);
	})();
	return gun;
};
// Experimental: saves `data` at this path, encrypted with the path's own secret.
User.prototype.secret = function (data, callback) {
	console.log('`.secret` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
	const gun = this;
	const user = gun.back(-1).user();
	const pair = user.pair();
	let path = '';
	gun.back((context) => {
		if (context.is) {
			return;
		}
		path += context.get || '';
	});
	(async function () {
		let encrypted;
		let secret = await user.get('trust').get(pair.pub).get(path).then();
		secret = await SEA.decrypt(secret, pair);
		if (!secret) {
			secret = SEA.random(16).toString();
			encrypted = await SEA.encrypt(secret, pair);
			user.get('trust').get(pair.pub).get(path).put(encrypted);
		}
		encrypted = await SEA.encrypt(data, secret);
		gun.put(encrypted, callback);
	})();
	return gun;
};

module.exports = User;
	
}());