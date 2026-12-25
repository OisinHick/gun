// gun/lib/pq.js — post-quantum hybrid encryption plugin for SEA.
//
// NOT a data structure / priority queue: "pq" = post-quantum. It adds
// ML-KEM-768 key encapsulation (optionally combined with SEA's existing
// ECDH P-256 secret) to SEA.encrypt / SEA.decrypt / SEA.secret. The AES-256-
// GCM key is SHA-256(JSON [curve, ecdhSecret, mlkemShared, kct, epub,
// salt]); the curve name, KEM ciphertext and sender epub are also bound as
// AES-GCM additional data so they cannot be swapped.
//
// Loading: opt-in. Used by examples/basic/stream.html; nothing else in the repo
// loads it. In Node it requires '../sea'. If SEA is missing it does nothing; if SEA.pq already
// exists it just re-exports it (safe to load twice).
//
// How SEA reaches this code (the hooks are checked inside sea.js /
// sea/*.js; they only fire once this file has attached them):
//   SEA.pair  -> SEA.pq.keygen() adds kpub/kpriv to new pairs when
//                SEA.pq.supported() (sea/pair.js)
//   SEA.encrypt(data, pair) -> SEA.encrypt.pq when pair has `kpub`, or a
//                cached {c, kct, k} from SEA.secret.pq, and opt.pq !== false
//   SEA.decrypt(data, pair) -> SEA.decrypt.pq when the payload has a `c`
//   SEA.secret(key, pair)   -> SEA.secret.pq when key has `kpub` and
//                opt.pq !== false
// Exports: module.exports = SEA.pq = pq with
//   pq.supported()  backend available?   pq.use(provider|null) custom KEM
//   pq.keygen()     -> {kpub, kpriv} (base64url DER: spki / pkcs8)
//   pq.encapsulate(recipient, senderPair) / pq.decapsulate(kct, pair, epub, c)
//   pq.encrypt / pq.decrypt (SEA-style: optional callback, opt.raw, opt.skipParse)
// It also fills SEA.seal / SEA.open with encrypt/decrypt if not already set.
//
// Ciphertext format: 'SEA' + JSON {c, kct, ct, iv, s} (base64url fields;
// `c` is 'ML-KEM-768' or 'ML-KEM-768+ECDH-P256'). opt.raw returns the object.
//
// Backend order (getBackend): pq.use() provider, then Node `crypto`
// (crypto.encapsulate/decapsulate, recent Node only), then WebCrypto
// subtle.encapsulateBits. None available -> keygen/encapsulate throw.
//
// Known gap: sea/verify.js routes payloads with `c` to SEA.pq.verify, but
// this file never defines pq.verify (no PQ signatures here), so those
// payloads fall through to "Unsupported SEA curve".
// Errors in pq.encrypt/decrypt follow SEA convention: logged, stored in
// SEA.err, rethrown only if SEA.throw, else callback() / return undefined.
(function () {
	let customProvider;
	let hasOwn;
	let encoder;
	let nodeCrypto;
	let SEA;
	try {
		SEA =
			(typeof window !== 'undefined' && (window.SEA || (window.Gun && window.Gun.SEA))) || require('../sea');
	} catch (error) {}
	if (!SEA) {
		return;
	}
	if (SEA.pq) {
		try {
			module.exports = SEA.pq;
		} catch (error) {}
		return;
	}

	nodeCrypto = null;
	if (typeof require === 'function' && typeof window === 'undefined') {
		try {
			nodeCrypto = require('crypto');
		} catch (error) {}
	}

	const subtle =
		(nodeCrypto && nodeCrypto.webcrypto && nodeCrypto.webcrypto.subtle) ||
		(typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) ||
		(SEA.window && SEA.window.crypto && SEA.window.crypto.subtle);

	encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : new (require('util').TextEncoder)();
	const decoder =
		typeof TextDecoder !== 'undefined'
			? new TextDecoder('utf-8')
			: new (require('util').TextDecoder)('utf-8');
	hasOwn = Object.prototype.hasOwnProperty;
	customProvider = null;
	// Own property or undefined, so that data from peers cannot reach inherited properties.
	function own(object, key) {
		let value;
		return object &&
			typeof object === 'object' &&
			(value = object[key]) !== undefined &&
			hasOwn.call(object, key)
			? value
			: undefined;
	}

	// Any view, ArrayBuffer or array-like as a Uint8Array.
	function toBytes(source) {
		if (source instanceof Uint8Array) {
			return source;
		}
		if (ArrayBuffer.isView(source)) {
			return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
		}
		if (source instanceof ArrayBuffer) {
			return new Uint8Array(source);
		}
		return new Uint8Array(source);
	}

	// Bytes to base64url text without padding.
	function toBase64Url(bytes) {
		bytes = toBytes(bytes);
		if (typeof Buffer !== 'undefined') {
			return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
				.toString('base64')
				.replace(/\+/g, '-')
				.replace(/\//g, '_')
				.replace(/=+$/, '');
		}
		let binary = '';
		for (let i = 0; i < bytes.length; i++) {
			binary += String.fromCharCode(bytes[i]);
		}
		return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}

	// Reverses toBase64Url. Throws on empty or malformed input.
	function fromBase64Url(text) {
		if (typeof text !== 'string' || !text || !/^[A-Za-z0-9_-]+$/.test(text)) {
			throw new Error('Invalid base64url input');
		}
		let base64 = text.replace(/-/g, '+').replace(/_/g, '/');
		while (base64.length % 4) {
			base64 += '=';
		}
		if (typeof Buffer !== 'undefined') {
			return new Uint8Array(Buffer.from(base64, 'base64'));
		}
		const binary = atob(base64);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	}

	// Secure random bytes from Node's crypto or WebCrypto.
	function randomBytes(length) {
		if (nodeCrypto && nodeCrypto.randomBytes) {
			return new Uint8Array(nodeCrypto.randomBytes(length));
		}
		const bytes = new Uint8Array(length);
		const webCrypto =
			(typeof globalThis !== 'undefined' && globalThis.crypto) || (SEA.window && SEA.window.crypto);
		webCrypto.getRandomValues(bytes);
		return bytes;
	}

	// Picks the ML-KEM-768 implementation on every call (not cached), so a
	// later pq.use() takes effect immediately. Each backend exposes the same
	// three async functions with base64url-string keys/ciphertexts and a
	// Uint8Array shared secret `ss`. Returns null if there is no implementation.
	function getBackend() {
		if (customProvider) {
			return customProvider;
		}
		if (
			nodeCrypto &&
			typeof nodeCrypto.encapsulate === 'function' &&
			typeof nodeCrypto.decapsulate === 'function'
		) {
			return {
				name: 'node-crypto',
				keygen: async function () {
					const keyPair = nodeCrypto.generateKeyPairSync('ml-kem-768');
					return {
						kpub: toBase64Url(keyPair.publicKey.export({ type: 'spki', format: 'der' })),
						kpriv: toBase64Url(keyPair.privateKey.export({ type: 'pkcs8', format: 'der' }))
					};
				},
				encapsulate: async function (kpub) {
					const pubKey = nodeCrypto.createPublicKey({
						key: Buffer.from(fromBase64Url(kpub)),
						format: 'der',
						type: 'spki'
					});
					const result = nodeCrypto.encapsulate(pubKey);
					return { kct: toBase64Url(result.ciphertext), ss: toBytes(result.sharedKey) };
				},
				decapsulate: async function (kct, kpriv) {
					const privKey = nodeCrypto.createPrivateKey({
						key: Buffer.from(fromBase64Url(kpriv)),
						format: 'der',
						type: 'pkcs8'
					});
					const sharedSecret = nodeCrypto.decapsulate(privKey, Buffer.from(fromBase64Url(kct)));
					return toBytes(sharedSecret);
				}
			};
		}
		if (
			subtle &&
			typeof subtle.encapsulateBits === 'function' &&
			typeof subtle.decapsulateBits === 'function'
		) {
			return {
				name: 'webcrypto',
				keygen: async function () {
					const keyPair = await subtle.generateKey({ name: 'ML-KEM-768' }, true, [
						'encapsulateBits',
						'decapsulateBits'
					]);
					return {
						kpub: toBase64Url(await subtle.exportKey('spki', keyPair.publicKey)),
						kpriv: toBase64Url(await subtle.exportKey('pkcs8', keyPair.privateKey))
					};
				},
				encapsulate: async function (kpub) {
					const pubKey = await subtle.importKey('spki', fromBase64Url(kpub), { name: 'ML-KEM-768' }, false, [
						'encapsulateBits'
					]);
					const result = await subtle.encapsulateBits({ name: 'ML-KEM-768' }, pubKey);
					return { kct: toBase64Url(result.ciphertext), ss: toBytes(result.sharedKey) };
				},
				decapsulate: async function (kct, kpriv) {
					const privKey = await subtle.importKey(
						'pkcs8',
						fromBase64Url(kpriv),
						{ name: 'ML-KEM-768' },
						false,
						['decapsulateBits']
					);
					const sharedSecret = await subtle.decapsulateBits(
						{ name: 'ML-KEM-768' },
						privKey,
						fromBase64Url(kct)
					);
					return toBytes(sharedSecret);
				}
			};
		}
		return null;
	}

	// Data that AES-GCM authenticates along with the message (not secret).
	function aadBytes(curve, kct, epub) {
		return encoder.encode(JSON.stringify([curve, kct, epub || '']));
	}

	// The AES-256-GCM key: SHA-256 over both shared secrets and the message's public parameters.
	async function deriveAesKey(ecdhSecret, mlkemShared, saltBytes, curve, kct, epub) {
		const keyInfo = JSON.stringify([
			curve,
			ecdhSecret || '',
			toBase64Url(mlkemShared),
			kct,
			epub || '',
			toBase64Url(saltBytes)
		]);
		const plainText = await subtle.digest({ name: 'SHA-256' }, encoder.encode(keyInfo));
		return await subtle.importKey('raw', plainText, { name: 'AES-GCM', length: 256 }, false, [
			'encrypt',
			'decrypt'
		]);
	}

	const pq = {};
	pq.supported = function () {
		return !!getBackend();
	};

	// Registers a custom ML-KEM-768 implementation; pq.use(null) goes back to the built-in ones.
	pq.use = function (provider) {
		if (!provider) {
			customProvider = null;
			return pq;
		}
		if (
			typeof provider.keygen !== 'function' ||
			typeof provider.encapsulate !== 'function' ||
			typeof provider.decapsulate !== 'function'
		) {
			throw new Error('SEA.pq.use expects { keygen, encapsulate, decapsulate }');
		}
		customProvider = provider;
		return pq;
	};

	pq.keygen = async function () {
		const backend = getBackend();
		if (!backend) {
			throw new Error('ML-KEM-768 not supported in this runtime; register a fallback via SEA.pq.use()');
		}
		return await backend.keygen();
	};

	// Sender side. `recipient` is a kpub string or an object with kpub (and
	// epub). Hybrid mode (ECDH via SEA.secret) only when the recipient has
	// epub AND the sender pair has epriv+epub; otherwise pure ML-KEM.
	pq.encapsulate = async function (recipient, senderPair) {
		const backend = getBackend();
		if (!backend) {
			throw new Error('ML-KEM-768 not supported');
		}
		const kpub = typeof recipient === 'string' ? recipient : own(recipient, 'kpub');
		if (!kpub) {
			throw new Error('Recipient ML-KEM public key (kpub) required');
		}
		const result = await backend.encapsulate(kpub);
		let ecdhSecret = '';
		let epub = '';
		let curve = 'ML-KEM-768';
		const recipientEpub = own(recipient, 'epub');
		const senderEpriv = own(senderPair, 'epriv');
		const ownEpub = own(senderPair, 'epub');
		if (recipientEpub && senderEpriv && ownEpub) {
			ecdhSecret = await SEA.secret(recipientEpub, senderPair);
			if (!ecdhSecret) {
				throw new Error('ECDH shared secret derivation failed');
			}
			epub = ownEpub;
			curve = 'ML-KEM-768+ECDH-P256';
		}
		return { c: curve, kct: result.kct, ss: toBytes(result.ss), ecdh: ecdhSecret, epub };
	};

	// Recipient side. recipientPair may be a SEA.secret.pq result whose
	// hidden `I()` returns the original pair (holding kpriv/epriv).
	pq.decapsulate = async function (kct, recipientPair, senderEpub, curve) {
		const backend = getBackend();
		if (!backend) {
			throw new Error('ML-KEM-768 not supported');
		}
		const getPair = own(recipientPair, 'I');
		const myPair = typeof getPair === 'function' ? getPair() : recipientPair;
		const kpriv = own(myPair, 'kpriv');
		if (!kpriv) {
			throw new Error('Recipient ML-KEM private key (kpriv) required');
		}
		const sharedSecret = await backend.decapsulate(kct, kpriv);
		let ecdhSecret = '';
		if (curve === 'ML-KEM-768+ECDH-P256') {
			if (!senderEpub || !own(myPair, 'epriv') || !own(myPair, 'epub')) {
				throw new Error('Sender epub and recipient epriv/epub required for hybrid ML-KEM+ECDH decryption');
			}
			ecdhSecret = await SEA.secret(senderEpub, myPair);
			if (!ecdhSecret) {
				throw new Error('ECDH shared secret derivation failed');
			}
		} else if (curve !== 'ML-KEM-768') {
			throw new Error('Unsupported PQ curve: ' + curve);
		}
		return { ss: toBytes(sharedSecret), ecdh: ecdhSecret };
	};

	// Encrypts `data` for `pair` (a recipient, or a secret from SEA.secret.pq).
	// Returns 'SEA{...}' text, or the object with opt.raw. pq.encrypt(data, pair, opt) also works.
	pq.encrypt = async function (data, pair, callback, opt) {
		try {
			if (callback && typeof callback === 'object' && !opt) {
				opt = callback;
				callback = undefined;
			}
			opt = opt || {};
			if (data === undefined) {
				throw '`undefined` not allowed.';
			}
			const text = typeof data === 'string' ? data : JSON.stringify(data);
			// Two inputs: a cached secret from SEA.secret.pq ({c, kct, k}) reuses
			// its KEM result; anything else is treated as a recipient and gets a
			// fresh encapsulation. Salt (9 bytes) and IV (12 bytes) are fresh per
			// message, so the derived AES key differs every time.
			const cachedCurve = own(pair, 'c');
			const cachedKct = own(pair, 'kct');
			const cachedSecret = own(pair, 'k');
			const encapsulated =
				cachedCurve && cachedKct && cachedSecret
					? {
							c: cachedCurve,
							kct: cachedKct,
							ss: fromBase64Url(cachedSecret),
							ecdh: own(pair, 'ecdh') || '',
							epub: own(pair, 'epub') || ''
						}
					: await pq.encapsulate(pair, own(pair, 'epriv') ? pair : undefined);
			const salt = randomBytes(9);
			const iv = randomBytes(12);
			const aesKey = await deriveAesKey(
				encapsulated.ecdh,
				encapsulated.ss,
				salt,
				encapsulated.c,
				encapsulated.kct,
				encapsulated.epub
			);
			const boundData = aadBytes(encapsulated.c, encapsulated.kct, encapsulated.epub);
			const cipherBytes = await subtle.encrypt(
				{ name: 'AES-GCM', iv, additionalData: boundData, tagLength: 128 },
				aesKey,
				encoder.encode(text)
			);
			let encrypted = {
				c: encapsulated.c,
				kct: encapsulated.kct,
				ct: toBase64Url(cipherBytes),
				iv: toBase64Url(iv),
				s: toBase64Url(salt)
			};
			if (!opt.raw) {
				encrypted = 'SEA' + JSON.stringify(encrypted);
			}
			if (callback) {
				try {
					callback(encrypted);
				} catch (error) {
					console.log(error);
				}
			}
			return encrypted;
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
	};

	// Reverses pq.encrypt, using our own `pair` or a secret from SEA.secret.pq. Returns the parsed
	// value, or the text if it is not JSON or opt.skipParse is set.
	pq.decrypt = async function (data, pair, callback, opt) {
		try {
			if (callback && typeof callback === 'object' && !opt) {
				opt = callback;
				callback = undefined;
			}
			opt = opt || {};
			let json = data;
			if (typeof data === 'string') {
				if (data.slice(0, 4) === 'SEA{') {
					data = data.slice(3);
				}
				json = JSON.parse(data);
			}
			const curve = own(json, 'c');
			const kct = own(json, 'kct');
			const ivText = own(json, 'iv');
			const saltText = own(json, 's');
			const cipherText = own(json, 'ct');
			if (!curve || !kct || !ivText || !saltText || !cipherText) {
				throw 'Could not decrypt';
			}
			// Hybrid payloads need the sender's epub for ECDH. With a
			// SEA.secret.pq result (has I()) it is the hidden `peer` (the other
			// party), falling back to its `epub`; with a plain pair its own epub
			// is used, i.e. this path assumes it was self-encrypted.
			let epub = '';
			if (curve === 'ML-KEM-768+ECDH-P256') {
				if (typeof own(pair, 'I') === 'function') {
					epub = own(pair, 'peer') || own(pair, 'epub') || '';
				} else if (own(pair, 'epub')) {
					epub = own(pair, 'epub'); // self-encrypted
				} else {
					throw 'Could not decrypt';
				}
			}
			const decapsulated = await pq.decapsulate(kct, pair, epub, curve);
			const salt = fromBase64Url(saltText);
			const iv = fromBase64Url(ivText);
			const cipherBytes = fromBase64Url(cipherText);
			const aesKey = await deriveAesKey(decapsulated.ecdh, decapsulated.ss, salt, curve, kct, epub);
			const boundData = aadBytes(curve, kct, epub);
			const plainBytes = await subtle.decrypt(
				{ name: 'AES-GCM', iv, additionalData: boundData, tagLength: 128 },
				aesKey,
				cipherBytes
			);
			const plainText = decoder.decode(plainBytes);
			let decrypted = plainText;
			if (!opt.skipParse) {
				try {
					decrypted = JSON.parse(plainText);
				} catch (error) {
					decrypted = plainText;
				}
			}
			if (callback) {
				try {
					callback(decrypted);
				} catch (error) {
					console.log(error);
				}
			}
			return decrypted;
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
	};

	SEA.encrypt.pq = async function (data, pair, callback, opt) {
		return await pq.encrypt(data, pair, callback, opt);
	};
	SEA.decrypt.pq = async function (json, pair, callback, opt) {
		return await pq.decrypt(json, pair, callback, opt);
	};
	// Returns a reusable shared secret {c, kct, k (base64url ss), epub?}.
	// Non-enumerable extras (not serialized by JSON): `peer` (the other
	// party's epub), `ecdh`, and `I()` returning the caller's own pair —
	// pq.encrypt/pq.decrypt read these when handed this object as `pair`.
	SEA.secret.pq = async function (key, pair, callback, opt) {
		const encapsulated = await pq.encapsulate(key, pair);
		const secret = { c: encapsulated.c, kct: encapsulated.kct, k: toBase64Url(encapsulated.ss) };
		if (encapsulated.epub) {
			secret.epub = encapsulated.epub;
		}
		if (own(key, 'epub')) {
			Object.defineProperty(secret, 'peer', { value: own(key, 'epub'), enumerable: false });
		}
		if (encapsulated.ecdh) {
			Object.defineProperty(secret, 'ecdh', { value: encapsulated.ecdh, enumerable: false });
		}
		if (pair) {
			Object.defineProperty(secret, 'I', {
				value: function () {
					return pair;
				},
				enumerable: false
			});
		}
		if (callback) {
			try {
				callback(secret);
			} catch (error) {
				console.log(error);
			}
		}
		return secret;
	};

	SEA.pq = pq;
	SEA.seal = SEA.seal || pq.encrypt;
	SEA.open = SEA.open || pq.decrypt;
	try {
		module.exports = pq;
	} catch (error) {}
})();
