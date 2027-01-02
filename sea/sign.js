;(function(){

const SEA = require('./root');
const shim = require('./shim');
const settings = require('./settings');
const sha256 = require('./sha256');
const get = shim.get;

// SEA.sign(data, pair, callback, opt): signs the SHA-256 of `data` with pair.priv (ECDSA).
// Returns 'SEA{"m":message,"s":signature}', or the {m, s} object with opt.raw.
// Data that already has a valid signature by this pair is returned without signing again
// (opt.check gives a different value to test for that).
// Without a private key, SEA.I (if defined) is asked for a pair.
SEA.sign =
	SEA.sign ||
	(async (data, pair, callback, opt) => {
		let signed;
		try {
			opt = opt && typeof opt === 'object' ? opt : {};
			let priv = get(pair, 'priv') || get(opt, 'priv');
			if (!priv) {
				if (!SEA.I) {
					throw 'No signing key.';
				}
				pair = await SEA.I(null, { what: data, how: 'sign', why: opt.why });
				priv = get(pair, 'priv');
			}
			if (data === undefined) {
				throw '`undefined` not allowed.';
			}
			const json = await settings.parse(data);
			let check = get(opt, 'check');
			if (check === undefined) {
				check = json;
			}
			if (
				SEA.verify &&
				(SEA.opt.check(check) || (get(check, 's') && get(check, 'm') !== undefined)) &&
				// With SEA.throw set it rejects if somebody else signed this: then sign it as well.
				(await SEA.verify(check, pair).catch(() => undefined)) !== undefined
			) {
				// Already signed by this pair.
				signed = await settings.parse(check);
				if (!opt.raw) {
					signed = 'SEA' + (await shim.stringify(signed));
				}
				if (callback) {
					try {
						callback(signed);
					} catch (error) {
						console.log(error);
					}
				}
				return signed;
			}
			const pub = get(pair, 'pub');
			const jwk = settings.jwk(pub, priv);
			const hash = await sha256(json);
			const signature = await (shim.ossl || shim.subtle)
				.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
				.then((key) =>
					(shim.ossl || shim.subtle).sign(
						{ name: 'ECDSA', hash: { name: 'SHA-256' } },
						key,
						new Uint8Array(hash)
					)
				);
			signed = { m: json, s: shim.Buffer.from(signature, 'binary').toString(opt.encode || 'base64') };
			if (!opt.raw) {
				signed = 'SEA' + (await shim.stringify(signed));
			}

			if (callback) {
				try {
					callback(signed);
				} catch (error) {
					console.log(error);
				}
			}
			return signed;
		} catch (error) {
			console.log(error);
			SEA.err = error;
			if (SEA.throw) {
				throw error;
			}
			if (callback) {
				callback();
			}
		}
	});

module.exports = SEA.sign;
	
}());