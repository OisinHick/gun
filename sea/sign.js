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
			const kind = settings.ecc(pub) || {};
			const jwk = settings.jwk(pub, priv, kind);
			// P-256 signs the SHA-256 hash of the message, as it always did. The other kinds sign the
			// message itself, with the hash that belongs to them.
			const toSign = kind.alg
				? settings.enc(typeof json === 'string' ? json : await shim.stringify(json))
				: await sha256(json);
			if (kind.raw) {
				jwk.d = priv;
				delete jwk.key_ops;
			}
			const signSubtle = settings.sub(kind);
			const importParams = kind.imp || { name: 'ECDSA', namedCurve: 'P-256' };
			let signingKey;
			try {
				signingKey = await signSubtle.importKey('jwk', jwk, importParams, false, ['sign']);
			} catch (error) {
				if (!kind.raw) {
					throw error;
				}
				// Algorithms without a JWK form (ML-DSA) keep their private key as PKCS 8.
				signingKey = await signSubtle.importKey('pkcs8', settings.raw(priv), importParams, false, [
					'sign'
				]);
			}
			const signature = await signSubtle.sign(
				kind.ver || { name: 'ECDSA', hash: { name: 'SHA-256' } },
				signingKey,
				new Uint8Array(toSign)
			);
			signed = {
				m: json,
				s:
					(kind.alg ? kind.alg + '.' : '') +
					shim.Buffer.from(signature, 'binary').toString(opt.encode || 'base64')
			};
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