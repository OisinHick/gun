;(function(){

const SEA = require('./root');
const shim = require('./shim');
require('./settings');

// Placeholder that only calls back without a value. user.auth() uses it to ask for a name
// when it gets no credentials; an extension may define SEA.name first.
SEA.name =
	SEA.name ||
	(async (callback, opt) => {
		try {
			if (callback) {
				try {
					callback();
				} catch (error) {
					console.log(error);
				}
			}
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

			const ecdhSubtle = shim.ossl || shim.subtle;
			// ECDSA keys for signing and verifying. The CryptoKey objects stay in this scope.
			const signingKeys = await shim.subtle
				.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
				.then(async (keys) => {
					const key = {};
					key.priv = (await shim.subtle.exportKey('jwk', keys.privateKey)).d;
					const pub = await shim.subtle.exportKey('jwk', keys.publicKey);
					key.pub = pub.x + '.' + pub.y;
					return key;
				});

			// ECDH keys for encryption. Outside browsers, a platform without ECDH still gets a
			// pair, just without epub/epriv.
			try {
				ecdhKeys = await ecdhSubtle
					.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey'])
					.then(async (keys) => {
						const key = {};
						key.epriv = (await ecdhSubtle.exportKey('jwk', keys.privateKey)).d;
						const pub = await ecdhSubtle.exportKey('jwk', keys.publicKey);
						key.epub = pub.x + '.' + pub.y;
						return key;
					});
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
// Adds ML-KEM-768 keys (base64url DER) to `pair`, using lib/pq.js, Node's crypto or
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
	} catch (error) {}
};

module.exports = SEA.pair;
	
}());