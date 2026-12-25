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
	const alias = pair && (pair.pub || pair.epub) ? pair.pub : typeof args[0] === 'string' ? args[0] : null;
	const pass =
		pair && (pair.pub || pair.epub) ? pair : alias && typeof args[1] === 'string' ? args[1] : null;
	// The callback may stand anywhere after the credentials.
	let callback = args.filter((arg) => typeof arg === 'function')[0] || null;
	// Options are the last argument, if that is an object.
	let opt =
		args && args.length > 1 && typeof args[args.length - 1] === 'object' ? args[args.length - 1] : {};

	const gun = this;
	const context = gun._;
	const root = gun.back(-1);
	callback = callback || noop;
	opt = opt || {};
	if (opt.check !== false) {
		let err;
		if (!alias) {
			err = 'No user.';
		}
		if ((pass || '').length < 8) {
			err = 'Password too short!';
		}
		if (err) {
			callback({ err: Gun.log(err) });
			return gun;
		}
	}
	if (context.ing) {
		(callback || noop)({ err: Gun.log('User is already being created or authenticated!'), wait: true });
		return gun;
	}
	context.ing = true; // one create/auth at a time
	// The steps below run in order: a -> b -> ... -> i. `act` also holds their shared state.
	const act = {};
	// a: we know if the alias is taken; stretch the password.
	act.a = function (pubs) {
		act.pubs = pubs;
		if (pubs && !opt.already) {
			// Best effort only: peers cannot guarantee that an alias is unique.
			const ack = { err: Gun.log('User already created!') };
			context.ing = false;
			(callback || noop)(ack);
			gun.leave();
			return;
		}
		act.salt = String.random(64);
		// PBKDF2 is slow on purpose, against brute force.
		SEA.work(pass, act.salt, act.b);
	};
	// b: use the given pair, or generate one.
	act.b = function (proof) {
		act.proof = proof;
		if (pair) {
			act.c(pair);
		} else {
			SEA.pair(act.c);
		}
	};
	// c: log the user in, in memory, and start the public account data.
	act.c = function (pair) {
		act.pair = pair || {};
		const user = context.root.user;
		if (user) {
			user._.sea = pair;
			user.is = { pub: pair.pub, epub: pair.epub, alias };
		}
		// Everything except `pub` gets signed, automatically, by the firewall (./index).
		// TODO: the extra steps d and e are no longer needed.
		act.data = { pub: pair.pub };
		act.d();
	};
	act.d = function () {
		act.data.alias = alias;
		act.e();
	};
	act.e = function () {
		act.data.epub = act.pair.epub;
		const kpub = get(act.pair, 'kpub');
		const kpriv = get(act.pair, 'kpriv');
		if (kpub) {
			act.data.kpub = kpub;
		}
		const secretKeys = { priv: act.pair.priv, epriv: act.pair.epriv };
		if (kpriv) {
			secretKeys.kpriv = kpriv;
		}
		// The private keys are only stored encrypted with the stretched password.
		SEA.encrypt(secretKeys, act.proof, act.f, { raw: 1 });
	};
	// f: pack the encrypted keys and the salt into the `auth` property.
	act.f = function (auth) {
		act.data.auth = JSON.stringify({ ek: auth, s: act.salt });
		act.g(act.data.auth);
	};
	// g: save the account and add it to the alias list.
	act.g = function (auth) {
		let soul;
		act.data.auth = act.data.auth || auth;
		root
			.get((soul = '~' + act.pair.pub))
			.put(act.data)
			.on(act.h);
		const link = {};
		link[soul] = { '#': soul };
		root
			.get('~@' + alias)
			.put(link)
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
		context.ing = false;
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
	}
	if (SEA.window) {
		try {
			let session = {};
			session = SEA.window.sessionStorage;
			delete session.recall;
			delete session.pair;
		} catch (error) {}
	}
	callback = typeof opt === 'function' ? opt : callback;
	if (typeof callback === 'function') {
		callback({ ok: 0 });
	}
	return gun;
};
	
}());