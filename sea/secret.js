;(function(){

let keysToEcdhJwk;
const SEA = require('./root');
const shim = require('./shim');
require('./settings');
// SEA.secret(key, pair, callback, opt): ECDH. Combines the other party's epub (`key` is
// that text or their pair) with my pair into a secret that only the two of us can derive.
// Returns it as base64url text, to be used as a key for SEA.encrypt / SEA.decrypt.
// With lib/pq.js and a kpub in `key`, SEA.secret.pq is used unless opt.pq is false.
SEA.secret =
	SEA.secret ||
	(async (key, pair, callback, opt) => {
		try {
			opt = opt || {};
			if (!pair || !pair.epriv || !pair.epub) {
				if (!SEA.I) {
					throw 'No secret mix.';
				}
				pair = await SEA.I(null, { what: key, how: 'secret', why: opt.why });
			}
			if (
				SEA.secret.pq &&
				key &&
				typeof key === 'object' &&
				shim.get(key, 'kpub') &&
				shim.get(opt, 'pq') !== false
			) {
				return await SEA.secret.pq(key, pair, callback, opt);
			}
			const pub = key.epub || key;
			const epub = pair.epub;
			const epriv = pair.epriv;
			const ecdhSubtle = shim.ossl || shim.subtle;
			const pubKeyData = keysToEcdhJwk(pub);
			// Thanks to @sirpy !
			const props = Object.assign(
				{ public: await ecdhSubtle.importKey(...pubKeyData, true, []) },
				{ name: 'ECDH', namedCurve: 'P-256' }
			);
			const privKeyData = keysToEcdhJwk(epub, epriv);
			const derived = await ecdhSubtle
				.importKey(...privKeyData, false, ['deriveBits'])
				.then(async (privKey) => {
					const derivedBits = await ecdhSubtle.deriveBits(props, privKey, 256);
					const rawBits = new Uint8Array(derivedBits);
					const derivedKey = await ecdhSubtle.importKey(
						'raw',
						rawBits,
						{ name: 'AES-GCM', length: 256 },
						true,
						['encrypt', 'decrypt']
					);
					return ecdhSubtle.exportKey('jwk', derivedKey).then(({ k: aesKey }) => aesKey);
				});
			const secret = derived;
			if (callback) {
				try {
					callback(secret);
				} catch (error) {
					console.log(error);
				}
			}
			return secret;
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

// Arguments for subtle.importKey for an ECDH key; spread them, then add the
// `extractable` flag and usages. Similar to settings.jwk, which is for ECDSA.
keysToEcdhJwk = (pub, priv) => {
	if (typeof pub !== 'string') {
		throw 'Invalid public key.';
	}
	var [x, y] = pub.split('.');
	const jwk = priv ? { d: priv } : {};
	return [
		'jwk',
		Object.assign(jwk, { x, y, kty: 'EC', crv: 'P-256', ext: true }),
		{ name: 'ECDH', namedCurve: 'P-256' }
	];
};

module.exports = SEA.secret;
	
}());