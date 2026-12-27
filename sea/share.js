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
				get: function (target, property) {
					return get(user, 'is') && get(get(get(user, '_'), 'sea'), property);
				}
			}
		);
	} catch (error) {
		// No Proxy on this platform: undefined, rather than the bare keys.
	}
	return proxy;
};
// Deprecated: logs in, writes null to every property of the account, then logs out. Calls back
// {ok: 0} or {err}. The public key and the link in the alias list cannot be removed.
User.prototype.delete = async function (alias, pass, callback) {
	console.log('user.delete() IS DEPRECATED AND WILL BE MOVED TO A MODULE!!!');
	const gun = this;
	const user = gun.back('user');
	callback = callback || noop;
	user.auth(alias, pass, (ack) => {
		if (ack.err) {
			return callback(ack);
		}
		user.once((data) => {
			const keys = Object.keys(data || {}).filter((key) => key !== '_' && key !== 'pub');
			let waiting = keys.length;
			let err;
			// The writes are signed, so stay logged in until all of them are done.
			const done = function () {
				user.leave();
				callback(err ? { err } : { ok: 0 });
			};
			if (!waiting) {
				return done();
			}
			keys.forEach((key) => {
				user.get(key).put(null, (ack) => {
					// `lack` means that no peer or storage answered, not that it failed.
					err = err || (!ack.lack && ack.err);
					if (!--waiting) {
						done();
					}
				});
			});
		});
	});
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
	const user = this.back(-1).user();
	const path = pathInUser(this);
	const theirPub = await otherUser.get('pub').then();
	if (!user.is || !path || !theirPub) {
		throw { err: 'Trust needs a logged in user, a path and a user to trust.' };
	}
	user.get('trust').get(path).put(theirPub);
};
// The random secret of a path, stored encrypted for ourselves in our `grant` table. Creates
// one when there is none.
async function secretOfPath(user, pair, path) {
	// user.secret() used to keep it in the `trust` table, where user.grant() did not find it.
	for (const table of ['grant', 'trust']) {
		const stored = await user.get(table).get(pair.pub).get(path).then();
		const secret = stored && (await SEA.decrypt(stored, pair));
		if (secret) {
			return secret;
		}
	}
	const secret = SEA.random(16).toString('base64');
	user
		.get('grant')
		.get(pair.pub)
		.get(path)
		.put(await SEA.encrypt(secret, pair));
	return secret;
}
// Experimental: lets `recipient` (a user chain) decrypt what user.secret() saves at this path.
// Stores the secret of the path at our grant/<their pub>/<path>, encrypted with
// SEA.secret(their epub, our pair).
User.prototype.grant = function (recipient, callback) {
	console.log('`.grant` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
	const gun = this;
	const user = gun.back(-1).user();
	const pair = user._.sea;
	const path = pathInUser(gun);
	(async function () {
		if (!pair) {
			throw 'No user logged in.';
		}
		const secret = await secretOfPath(user, pair, path);
		const pub = await recipient.get('pub').then();
		const epub = await recipient.get('epub').then();
		const encrypted = await SEA.encrypt(secret, await SEA.secret(epub, pair));
		user.get('grant').get(pub).get(path).put(encrypted, callback);
	})().catch((error) => {
		(callback || noop)({ err: Gun.log('' + error) });
	});
	return gun;
};
// Experimental: saves `data` at this path, encrypted with the path's own secret.
User.prototype.secret = function (data, callback) {
	console.log('`.secret` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
	const gun = this;
	const user = gun.back(-1).user();
	const pair = user._.sea;
	const path = pathInUser(gun);
	(async function () {
		if (!pair) {
			throw 'No user logged in.';
		}
		gun.put(await SEA.encrypt(data, await secretOfPath(user, pair, path)), callback);
	})().catch((error) => {
		(callback || noop)({ err: Gun.log('' + error) });
	});
	return gun;
};

module.exports = User;
	
}());