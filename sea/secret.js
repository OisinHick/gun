;(function(){

const SEA = require('./root');
const shim = require('./shim');
const settings = require('./settings');
// Arguments for subtle.importKey for an ECDH key; spread them, then add the
// `extractable` flag and usages. Similar to settings.jwk, which is for signing keys.
const keysToEcdhJwk = (pub, priv) => {
	const kind = settings.ecc(pub);
	if (!kind) {
		throw 'Invalid public key.';
	}
	const jwk = priv ? { d: priv } : {};
	return [
		'jwk',
		Object.assign(
			jwk,
			kind.raw
				? { x: kind.x, kty: 'OKP', crv: kind.id, ext: true }
				: { x: kind.x, y: kind.y, kty: 'EC', crv: kind.crv, ext: true }
		),
		kind.raw ? { name: kind.id } : { name: 'ECDH', namedCurve: kind.crv }
	];
};

// SEA.secret(key, pair, callback, opt): ECDH. Combines the other party's epub (`key` is
// that text or their pair) with my pair into a secret that only the two of us can derive.
// Returns it as base64url text, to be used as a key for SEA.encrypt / SEA.decrypt.
// With a kpub in `key`, SEA.secret.pq is used unless opt.pq is false.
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
			const kind = settings.ecc(pub);
			const myKind = settings.ecc(epub);
			if (!kind || !myKind) {
				throw 'Unsupported SEA curve or invalid public key.';
			}
			if (kind.id !== myKind.id) {
				throw 'Mixed curve secret: ' + kind.id + ' can not mix with ' + myKind.id + '.';
			}
			const ecdhSubtle = kind.raw ? settings.native : shim.ossl || shim.subtle;
			const pubKeyData = keysToEcdhJwk(pub);
			// Thanks to @sirpy !
			const props = Object.assign(
				{ public: await ecdhSubtle.importKey(...pubKeyData, true, []) },
				kind.raw ? { name: kind.id } : { name: 'ECDH', namedCurve: kind.crv }
			);
			const privKeyData = keysToEcdhJwk(epub, epriv);
			const secret = await ecdhSubtle
				.importKey(...privKeyData, false, ['deriveBits'])
				.then(async (privKey) => {
					let derivedBits = await ecdhSubtle.deriveBits(props, privKey, kind.bits || 256);
					if (kind.bits) {
						// Kinds other than P-256 give more bits: hash them to the 256 of the AES key.
						derivedBits = await ecdhSubtle.digest({ name: 'SHA-256' }, derivedBits);
					}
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

module.exports = SEA.secret;
	
}());