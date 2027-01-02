;(function(){

const SEA = require('./root');
const shim = require('./shim');
const settings = require('./settings');

// Placeholder that only calls back without a value. user.auth() uses it to ask for a name
// when it gets no credentials; an extension may define SEA.name first.
SEA.name =
	SEA.name ||
	(async (callback) => {
		if (callback) {
			callback();
		}
	});

// SEA.pair(callback, opt): creates a new key pair
//   { pub, priv }    ECDSA P-256, to sign and verify
//   { epub, epriv }  ECDH P-256, to encrypt and derive shared secrets
//   { kpub, kpriv }  ML-KEM-768 (post-quantum), only where supported and unless opt.pq is false
// Public keys are 'x.y': two base64url numbers joined by a dot, which base64url never
// contains and which is safe in URLs and file names (RFC 3986).
// SEA.pair(opt) without a callback also works.
SEA.pair =
	SEA.pair ||
	(async (callback, opt) => {
		let ecdhKeys;
		try {
			if (callback && typeof callback === 'object' && !opt) {
				opt = callback;
				callback = undefined;
			}
			opt = opt || {};

			// opt.curve: 'P-256' (the kind from before 2027), another curve, or an algorithm of the
			// platform such as 'Ed25519' or 'ML-DSA-65'.
			const curve = opt.curve || settings.curve;
			const tag = curve === 'P-256' ? '' : curve + '.';
			const isCurve = /^P-\d+$/.test(curve);
			// The keys for encryption are of the same family.
			const ecdhCurve = { Ed25519: 'X25519', Ed448: 'X448' }[curve] || (isCurve ? curve : settings.curve);
			const ecdhIsCurve = /^P-\d+$/.test(ecdhCurve);
			const signSubtle = isCurve ? shim.subtle : settings.native;
			const base64url = (bytes) =>
				shim.Buffer.from(new Uint8Array(bytes))
					.toString('base64')
					.replace(/\+/g, '-')
					.replace(/\//g, '_')
					.replace(/=+$/, '');
			// Keys for signing and verifying. The CryptoKey objects stay in this scope.
			const signingKeys = await signSubtle
				.generateKey(isCurve ? { name: 'ECDSA', namedCurve: curve } : { name: curve }, true, [
					'sign',
					'verify'
				])
				.then(async (keys) => {
					const key = {};
					try {
						const priv = await signSubtle.exportKey('jwk', keys.privateKey);
						const pub = await signSubtle.exportKey('jwk', keys.publicKey);
						if (!priv.d || !pub.x) {
							throw new Error('No JWK for this algorithm.');
						}
						key.priv = priv.d;
						key.pub = tag + pub.x + (pub.y ? '.' + pub.y : '');
					} catch (error) {
						// Algorithms without a JWK form (ML-DSA): the raw public key, and PKCS 8.
						key.priv = base64url(await signSubtle.exportKey('pkcs8', keys.privateKey));
						key.pub = tag + base64url(await signSubtle.exportKey('raw-public', keys.publicKey));
					}
					return key;
				});

			// ECDH keys for encryption. Outside browsers, a platform without ECDH still gets a
			// pair, just without epub/epriv.
			try {
				const makeEcdh = async (name, nameIsCurve) => {
					const ecdhSubtle = nameIsCurve ? shim.ossl || shim.subtle : settings.native;
					const keys = await ecdhSubtle.generateKey(
						nameIsCurve ? { name: 'ECDH', namedCurve: name } : { name },
						true,
						['deriveKey']
					);
					const key = {};
					key.epriv = (await ecdhSubtle.exportKey('jwk', keys.privateKey)).d;
					const pub = await ecdhSubtle.exportKey('jwk', keys.publicKey);
					key.epub =
						(nameIsCurve && name === 'P-256' ? '' : name + '.') + pub.x + (pub.y ? '.' + pub.y : '');
					return key;
				};
				try {
					ecdhKeys = await makeEcdh(ecdhCurve, ecdhIsCurve);
				} catch (error) {
					if (ecdhIsCurve) {
						throw error;
					}
					// Some platforms have Ed25519 without X25519 (older Safari and Android).
					ecdhKeys = await makeEcdh(settings.curve, true);
				}
			} catch (error) {
				if (SEA.window) {
					throw error;
				}
				if (error == 'Error: ECDH is not a supported algorithm') {
					console.log('Ignoring ECDH...');
				} else {
					throw error;
				}
			}
			ecdhKeys = ecdhKeys || {};

			const pair = {
				pub: signingKeys.pub,
				priv: signingKeys.priv,
				epub: ecdhKeys.epub,
				epriv: ecdhKeys.epriv
			};
			if (opt.pq !== false && SEA.pair.pq) {
				await SEA.pair.pq(pair);
			}
			if (callback) {
				try {
					callback(pair);
				} catch (error) {
					console.log(error);
				}
			}
			return pair;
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
// Adds ML-KEM-768 keys (base64url DER) to `pair`, using ./pq, Node's crypto or
// WebCrypto, whichever is available. Leaves the pair unchanged if none is or on error.
SEA.pair.pq = async function (pair) {
	try {
		let pqKeys;
		if (SEA.pq && SEA.pq.keygen && SEA.pq.supported && SEA.pq.supported()) {
			pqKeys = await SEA.pq.keygen();
		} else if (
			shim.crypto &&
			typeof shim.crypto.encapsulate === 'function' &&
			typeof shim.crypto.generateKeyPairSync === 'function'
		) {
			const nodeKeys = shim.crypto.generateKeyPairSync('ml-kem-768');
			pqKeys = {
				kpub: nodeKeys.publicKey
					.export({ type: 'spki', format: 'der' })
					.toString('base64')
					.replace(/\+/g, '-')
					.replace(/\//g, '_')
					.replace(/=+$/, ''),
				kpriv: nodeKeys.privateKey
					.export({ type: 'pkcs8', format: 'der' })
					.toString('base64')
					.replace(/\+/g, '-')
					.replace(/\//g, '_')
					.replace(/=+$/, '')
			};
		} else if (shim.subtle && typeof shim.subtle.encapsulateBits === 'function') {
			const webKeys = await shim.subtle.generateKey({ name: 'ML-KEM-768' }, true, [
				'encapsulateBits',
				'decapsulateBits'
			]);
			const toBase64Url = function (arrayBuffer) {
				const bytes = new Uint8Array(arrayBuffer);
				let binary = '';
				for (let i = 0; i < bytes.length; i++) {
					binary += String.fromCharCode(bytes[i]);
				}
				return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
			};
			pqKeys = {
				kpub: toBase64Url(await shim.subtle.exportKey('spki', webKeys.publicKey)),
				kpriv: toBase64Url(await shim.subtle.exportKey('pkcs8', webKeys.privateKey))
			};
		}
		if (pqKeys && pqKeys.kpub && pqKeys.kpriv) {
			pair.kpub = pqKeys.kpub;
			pair.kpriv = pqKeys.kpriv;
		}
	} catch (error) {
		// Not supported here. The pair works without these keys.
	}
};

module.exports = SEA.pair;
	
}());