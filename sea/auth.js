;(function(){

const User = require('./user');
const SEA = User.SEA;
const Gun = User.GUN;
const get = require('./shim').get;
const noop = function () {};
// user.auth(alias, password, callback, opt) or user.auth(pair, callback, opt)
// Logs in. A pair with private keys is used directly; an incomplete pair needs the password
// too. Calls back the user's context, or {err}. Also emits 'auth' on the root.
// opt.change: new password. opt.retries: how often to look up the alias again (default 9).
// Returns the chain.
User.prototype.auth = function (...args) {
	let pair =
		get(args[0], 'pub') || get(args[0], 'epub')
			? args[0]
			: get(args[1], 'pub') || get(args[1], 'epub')
				? args[1]
				: null;
	let alias = !pair && typeof args[0] === 'string' ? args[0] : null;
	const pass =
		(alias || (pair && !(get(pair, 'priv') && get(pair, 'epriv')))) && typeof args[1] === 'string'
			? args[1]
			: null;
	// The callback may stand anywhere after the credentials.
	const callback = args.find((arg) => typeof arg === 'function') || noop;
	// Options are the last argument, if that is an object.
	let opt = args.length > 1 && typeof args[args.length - 1] === 'object' ? args[args.length - 1] : {};
	opt = opt && typeof opt === 'object' ? opt : {};
	let retries = 9;
	if (typeof opt.retries === 'number' && isFinite(opt.retries)) {
		retries = Math.max(0, Math.floor(opt.retries));
	}

	const gun = this;
	const context = gun._;
	const root = gun.back(-1);

	if (context.ing) {
		callback({ err: Gun.log('User is already being created or authenticated!'), wait: true });
		return gun;
	}
	context.ing = true;

	// Steps: a/b find an account with this alias, c-e decrypt its keys, f/g finish the login,
	// h handles an incomplete pair, z-w change the password. `act` holds their shared state.
	// An alias can belong to several accounts, so when one fails, b tries the next.
	const act = {};
	// a: received an alias list (links to accounts) or an account.
	act.a = function (data) {
		if (!data) {
			return act.b();
		}
		if (!get(data, 'pub')) {
			// The accounts of an alias. Those with a P-256 key are tried last: such an account may have
			// been replaced by one of the others (see ./rot).
			const links = [];
			const oldLinks = [];
			Object.keys(data).forEach((key) => {
				if (key == '_') {
					return;
				}
				const link = data[key];
				const linkPub = SEA.opt.pub(link && link['#']);
				(linkPub && SEA.opt.old && SEA.opt.old(linkPub) ? oldLinks : links).push(link);
			});
			return act.b(links.concat(oldLinks));
		}
		if (act.name) {
			return act.f(data);
		}
		act.c(get((act.data = data), 'auth'));
	};
	// b: queue more candidates and load the next; when none is left, retry or give up.
	act.b = function (list) {
		const candidate = (act.list = (act.list || []).concat(list || [])).shift();
		if (candidate === undefined) {
			if (act.name) {
				return act.err(
					'Your user account is not published for dApps to access, please consider syncing it online, or allowing local access by adding your device as a peer.'
				);
			}
			if (alias && retries--) {
				root.get('~@' + alias).once(act.a);
				return;
			}
			return act.err('Wrong user or password.');
		}
		root.get(candidate).once(act.a);
	};
	// c: got the account's `auth` ({ek: encrypted keys, s: salt}); stretch the password.
	act.c = function (auth) {
		if (auth === undefined) {
			return act.b();
		}
		// Usually stored as JSON text.
		if (typeof auth === 'string') {
			return act.c(parseObject(auth));
		}
		const actSalt = get((act.auth = auth), 's');
		// With SEA.throw set, SEA's functions reject and do not call back: go on without a value.
		SEA.work(pass, actSalt, act.d, act.enc).catch(() => act.d());
	};
	act.d = function (proof) {
		const decrypted = SEA.decrypt(get(act.auth, 'ek'), proof, undefined, act.enc);
		// it rejects if SEA.throw is set
		decrypted.catch(noop).then(act.e);
	};
	// e: `half` is the decrypted private half of the pair, undefined if the password is wrong.
	act.e = function (half) {
		if (half === undefined) {
			if (!act.enc) {
				// Try again with the old utf8 format.
				act.enc = { encode: 'utf8' };
				return act.c(act.auth);
			}
			act.enc = null;
			return act.b();
		}
		// The record may be unsigned (old accounts) or come from a store that anyone could write to,
		// so the decrypted key must be the private half of the account's public key.
		ownsKey(get(act.data, 'pub'), get(half, 'priv')).then((owns) => {
			if (!owns) {
				act.enc = null;
				return act.b();
			}
			act.half = half;
			act.f(act.data);
		});
	};
	// f: assemble the full pair from the given pair, the account and the decrypted half.
	act.f = function (pair) {
		const half = act.half || {};
		const data = act.data || {};
		const fullPair = {
			pub: get(pair, 'pub') || get(data, 'pub'),
			epub: get(pair, 'epub') || get(data, 'epub'),
			priv: get(pair, 'priv') || get(half, 'priv'),
			epriv: get(pair, 'epriv') || get(half, 'epriv')
		};
		const kpub = get(pair, 'kpub') || get(data, 'kpub');
		const kpriv = get(pair, 'kpriv') || get(half, 'kpriv');
		if (kpub) {
			fullPair.kpub = kpub;
		}
		if (kpriv) {
			fullPair.kpriv = kpriv;
		}
		const p256 = get(pair, 'p256') || get(half, 'p256');
		if (p256 && p256.length) {
			fullPair.p256 = p256;
		}
		act.g(fullPair);
	};
	// g: logged in; point the user chain at the account and tell everyone.
	act.g = function (pair) {
		if (!pair || !get(pair, 'pub') || !get(pair, 'epub')) {
			return act.b();
		}
		act.pair = pair;
		const user = root._.user;
		let userContext = user._;
		const userOptions = userContext.opt;
		userContext = user._ = root.get('~' + pair.pub)._;
		userContext.opt = userOptions;
		// The credentials are kept in memory only, on the root's user.
		user.is = { pub: pair.pub, epub: pair.epub, alias: alias || get(opt, 'alias') || pair.pub };
		if (get(pair, 'kpub')) {
			user.is.kpub = get(pair, 'kpub');
		}
		userContext.sea = act.pair;
		User.finish(context);
		const isOldKind = Boolean(SEA.opt.old && SEA.opt.old(pair.pub));
		if (!pass && isOldKind) {
			Gun.log(
				'Warning: P-256 account authenticated without password; cannot auto-migrate to P-384/.rot.'
			);
		}
		// Accounts in the old format are saved again, by "changing" to the same password.
		try {
			if (pass && get(parseObject(get(context.root.graph['~' + pair.pub], 'auth')), ':') == undefined) {
				opt.shuffle = opt.change = pass;
			}
		} catch (error) {
			// The record cannot be read: leave it as it is.
		}
		// A P-256 account moves to a new key when its owner logs in with the password (see ./rot).
		// SEA.opt.auto tells the app and the listeners itself, with the new account.
		if (pass && alias && !get(opt, 'change') && isOldKind && SEA.opt.auto) {
			return SEA.opt.auto(gun, root, alias, pass, pair, act.data, opt, callback);
		}
		if (get(opt, 'change')) {
			act.z();
		} else {
			callback(userContext);
		}
		// Go on copying what the replaced P-256 accounts hold, if that was not finished.
		if (!get(opt, 'change') && pair.p256 && pair.p256.length && SEA.opt.move) {
			pair.p256.forEach((oldPair) => {
				SEA.opt.move(root, oldPair, pair);
			});
		}
		if (SEA.window && (gun.back('user')._.opt || opt).remember) {
			try {
				const session = SEA.window.sessionStorage;
				session.recall = true;
				session.alias = user.is.alias;
				session.pair = JSON.stringify(pair); // auth using pair is more reliable than alias/pass
			} catch (error) {
				// The browser denies access to sessionStorage: logged in, but not remembered.
			}
		}
		try {
			if (root._.tag.auth) {
				root._.on('auth', userContext);
			} else {
				// No listener yet: give the app a moment to register one.
				setTimeout(() => {
					root._.on('auth', userContext);
				}, 1);
			}
		} catch (error) {
			Gun.log("Your 'auth' callback crashed with:", error);
		}
	};
	// h: loaded the account of a pair without private keys; decrypt them with the password.
	act.h = function (data) {
		const auth = get(data, 'auth');
		if (!data || !auth || !pass) {
			return act.b();
		}
		alias = get(data, 'alias') || '~' + pair.pub;
		pair = null;
		act.data = data;
		act.c(auth);
	};
	// z, y, x, w: encrypt the private keys with the new password and save them.
	act.z = function () {
		act.salt = SEA.random(48).toString('base64'); // 64 characters
		SEA.work(get(opt, 'change'), act.salt, act.y).catch(() => act.y());
	};
	act.y = function (proof) {
		const secretKeys = { priv: act.pair.priv, epriv: act.pair.epriv };
		if (get(act.pair, 'kpriv')) {
			secretKeys.kpriv = get(act.pair, 'kpriv');
		}
		if (get(act.pair, 'p256')) {
			secretKeys.p256 = get(act.pair, 'p256');
		}
		SEA.encrypt(secretKeys, proof, act.x, { raw: 1 }).catch(() => act.x());
	};
	act.x = function (auth) {
		// Without this check the keys on the account would be overwritten with nothing.
		if (!auth) {
			return act.err('Password could not be changed!');
		}
		act.w(JSON.stringify({ ek: auth, s: act.salt }));
	};
	act.w = function (auth) {
		if (get(opt, 'shuffle') && act.data) {
			// Old account: write every property again. To be removed in the future.
			console.log('migrate core account from UTF8 & shuffle');
			const migrated = Object.create(null);
			Object.keys(act.data).forEach((key) => {
				migrated[key] = act.data[key];
			});
			delete migrated._;
			migrated.auth = auth;
			root.get('~' + act.pair.pub).put(migrated);
		}
		root
			.get('~' + act.pair.pub)
			.get('auth')
			.put(auth, callback);
	};
	act.err = function (reason) {
		User.finish(context, true);
		callback({ err: Gun.log(reason || 'User cannot be found!') });
	};
	// Login by name or soul only, with the name coming from SEA.name.
	act.plugin = function (name) {
		if (!(act.name = name)) {
			return act.err();
		}
		const candidates = [name];
		if (name[0] !== '~') {
			candidates[1] = '~' + name;
			candidates[2] = '~@' + name;
		}
		act.b(candidates);
	};
	if (pair) {
		if (get(pair, 'priv') && get(pair, 'epriv')) {
			act.g(pair);
		} else {
			root.get('~' + pair.pub).once(act.h);
		}
	} else if (alias) {
		root.get('~@' + alias).once(act.a);
	} else {
		SEA.name(act.plugin);
	}
	return gun;
};
// True if `priv` is the private signing key of `pub`: a signature made with it must verify.
async function ownsKey(pub, priv) {
	if (typeof pub !== 'string' || typeof priv !== 'string') {
		return false;
	}
	try {
		const challenge = SEA.random(16).toString('base64');
		const signed = await SEA.sign(challenge, { pub, priv });
		return signed !== undefined && (await SEA.verify(signed, pub)) === challenge;
	} catch (error) {
		// With SEA.throw set, a signature that does not match is an exception.
		return false;
	}
}
// Parses JSON text; {} if invalid. Non-strings are returned as they are.
function parseObject(value) {
	if (typeof value !== 'string') {
		return value;
	}
	try {
		value = JSON.parse(value);
	} catch (error) {
		value = {};
	}
	return value;
}
	
}());