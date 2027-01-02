;(function(){

const User = require('./user');
const SEA = User.SEA;
const Gun = User.GUN;
const get = require('./shim').get;
const noop = function () {};

// user.create(alias, password, callback, opt) or user.create(pair, callback, opt)
// Creates an account: makes (or takes) a key pair, encrypts the private keys with the
// stretched password, stores them at '~pub' and links '~@alias' to it.
// Calls back {ok: 0, pub} or {err}. Without a callback the new user is logged in.
// opt.check === false skips the alias/password checks; opt.already allows an alias that
// exists. Returns the chain.
User.prototype.create = function (...args) {
	const pair =
		args[0] && typeof args[0] === 'object' && (args[0].pub || args[0].epub)
			? args[0]
			: args[1] && typeof args[1] === 'object' && (args[1].pub || args[1].epub)
				? args[1]
				: null;
	const alias = pair ? pair.pub : typeof args[0] === 'string' ? args[0] : null;
	const pass = pair || (alias && typeof args[1] === 'string' ? args[1] : null);
	// The callback may stand anywhere after the credentials.
	const callback = args.find((arg) => typeof arg === 'function') || noop;
	// Options are the last argument, if that is an object.
	let opt = args.length > 1 && typeof args[args.length - 1] === 'object' ? args[args.length - 1] : {};

	const gun = this;
	const context = gun._;
	const root = gun.back(-1);
	opt = opt || {};
	if (opt.check !== false) {
		let err;
		if (!alias) {
			err = 'No user.';
		}
		if ((pass || '').length < 8) {
			err = 'Password too short!';
		}
		if (pair && !get(pair, 'priv')) {
			err = 'No signing key.'; // the account could not be saved
		}
		if (err) {
			callback({ err: Gun.log(err) });
			return gun;
		}
	}
	if (context.ing) {
		callback({ err: Gun.log('User is already being created or authenticated!'), wait: true });
		return gun;
	}
	context.ing = true; // one create/auth at a time
	// The steps below run in order: a -> b -> c -> f -> g -> h and i. `act` also holds their shared state.
	const act = {};
	// a: we know if the alias is taken; stretch the password.
	act.a = function (pubs) {
		act.pubs = pubs;
		if (pubs && !opt.already) {
			// Best effort only: peers cannot guarantee that an alias is unique.
			// An account that was deleted has auth: null, and no longer holds the alias.
			const souls = Object.keys(pubs).filter((soul) => soul !== '_');
			let waiting = souls.length;
			let taken;
			souls.forEach((soul) => {
				root
					.get(soul)
					.get('auth')
					.once((auth) => {
						taken = taken || auth !== null;
						if (--waiting) {
							return;
						}
						if (taken) {
							act.err('User already created!');
						} else {
							opt.already = true;
							act.a(pubs);
						}
					});
			});
			return;
		}
		act.salt = SEA.random(48).toString('base64'); // 64 characters
		// PBKDF2 is slow on purpose, against brute force.
		// With SEA.throw set, SEA's functions reject and do not call back. That is an error here too.
		SEA.work(pass, act.salt, act.b).catch((error) => act.err('' + error));
	};
	// b: use the given pair, or generate one.
	act.b = function (proof) {
		act.proof = proof;
		if (pair) {
			act.c(pair);
		} else {
			SEA.pair(act.c).catch((error) => act.err('' + error));
		}
	};
	// c: log the user in, in memory, and encrypt the private keys.
	act.c = function (pair) {
		if (!pair || !act.proof) {
			return act.err('User could not be created!');
		}
		act.pair = pair;
		const user = context.root.user;
		if (user) {
			user._.sea = pair;
			user.is = { pub: pair.pub, epub: pair.epub, alias };
		}
		// Everything except `pub` gets signed, automatically, by the firewall (./index).
		act.data = { pub: pair.pub, alias, epub: pair.epub };
		const kpub = get(pair, 'kpub');
		const kpriv = get(pair, 'kpriv');
		if (kpub) {
			act.data.kpub = kpub;
		}
		const secretKeys = { priv: pair.priv, epriv: pair.epriv };
		if (kpriv) {
			secretKeys.kpriv = kpriv;
		}
		// opt.p256: the P-256 pairs that this account replaces (see ./rot). They are kept with the
		// private keys, each once and in a fixed order.
		if (opt.p256 && opt.p256.length) {
			const seen = Object.create(null);
			secretKeys.p256 = act.pair.p256 = opt.p256
				.filter((old) => {
					if (!old || !old.pub || seen[old.pub]) {
						return false;
					}
					return (seen[old.pub] = true);
				})
				.sort((a, b) => (a.pub < b.pub ? -1 : a.pub > b.pub ? 1 : 0));
		}
		// The private keys are only stored encrypted with the stretched password.
		SEA.encrypt(secretKeys, act.proof, act.f, { raw: 1 }).catch((error) => act.err('' + error));
	};
	// f: pack the encrypted keys and the salt into the `auth` property.
	act.f = function (auth) {
		if (!auth) {
			return act.err('User could not be created!');
		}
		act.data.auth = JSON.stringify({ ek: auth, s: act.salt });
		act.g();
	};
	// g: save the account and add it to the alias list.
	act.g = function () {
		const soul = '~' + act.pair.pub;
		root.get(soul).put(act.data).on(act.h);
		root
			.get('~@' + alias)
			.put({ [soul]: { '#': soul } })
			.get(soul)
			.on(act.i);
	};
	// h and i: the account and the alias link were written; finish once both are done.
	act.h = function (data, key, msg, eve) {
		eve.off();
		act.h.ok = 1;
		act.i();
	};
	act.i = function (data, key, msg, eve) {
		if (eve) {
			act.i.ok = 1;
			eve.off();
		}
		if (!act.h.ok || !act.i.ok) {
			return;
		}
		User.finish(context);
		// Point the user chain at the account, as auth() does. Otherwise its writes go to another node.
		const user = context.root.user;
		if (user) {
			const userOptions = user._.opt;
			user._ = root.get('~' + act.pair.pub)._;
			user._.opt = userOptions;
			user._.sea = act.pair;
		}
		// ok is 0 because we did not wait for storage to acknowledge.
		callback({ ok: 0, pub: act.pair.pub });
		// No callback was passed: log in.
		if (noop === callback) {
			if (pair) {
				gun.auth(pair);
			} else {
				gun.auth(alias, pass);
			}
		}
	};
	act.err = function (reason) {
		User.finish(context, true);
		callback({ err: Gun.log(reason) });
		gun.leave();
	};
	root.get('~@' + alias).once(act.a);
	return gun;
};
// Logs out: forgets the keys in memory and in sessionStorage, then calls back {ok: 0}.
// `opt` is unused; the callback may also be the first argument.
User.prototype.leave = function (opt, callback) {
	const gun = this;
	const user = gun.back(-1)._.user;
	if (user) {
		delete user.is;
		delete user._.is;
		delete user._.sea;
		delete user._.old;
	}
	if (SEA.window) {
		try {
			const session = SEA.window.sessionStorage;
			delete session.recall;
			delete session.pair;
			delete session.alias;
		} catch (error) {
			// The browser denies access to sessionStorage, so nothing was stored either.
		}
	}
	callback = typeof opt === 'function' ? opt : callback;
	if (typeof callback === 'function') {
		callback({ ok: 0 });
	}
	return gun;
};
	
}());