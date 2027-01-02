/*
 * sea.js — SEA: Security, Encryption, Authorization for GUN.
 *
 * Load it after gun.js with a <script> tag, or `require('gun/sea')` in Node.
 * It sets `window.SEA` / `module.exports`, adds `gun.user()` to the chain and installs
 * the firewall that checks signatures on every write to a user graph.
 *
 * Main functions (all async, all with an optional callback):
 *   SEA.pair, SEA.work, SEA.sign, SEA.verify, SEA.encrypt, SEA.decrypt, SEA.secret, SEA.certify
 * They share one error convention: the error is logged and kept in `SEA.err`, then rethrown
 * if `SEA.throw` is set; otherwise the callback is called without a value and the promise
 * resolves to undefined.
 *
 * This file is a bundle of small modules and is the source of truth: lib/unbuild.js
 * (`npm run unbuildSea`) splits it into sea/*.js, so never edit those by hand. The split
 * relies on the two marker comments below and on the exact USE(...)(USE, './name') wrappers.
 */
(function () {
	// The CommonJS `module` of this bundle; undefined in browsers.
	let MODULE;

	/* UNBUILD */
	// Tiny module loader:
	//   USE(factory)(USE, './name')  runs the factory and registers its exports as "name"
	//   USE('./name')                returns the exports of a registered module
	// Files outside this bundle are loaded with a plain `require('name')`, and never through a
	// variable: bundlers (webpack, esbuild, Rollup) only follow a require whose name they can read.
	// lib/unbuild.js turns './gun' and './lib/…' into '../gun' and '../lib/…' for sea/*.js.
	function USE(moduleOrFactory) {
		return moduleOrFactory.slice
			? USE[moduleName(moduleOrFactory)]
			: function (mod, modulePath) {
					moduleOrFactory((mod = { exports: {} }));
					USE[moduleName(modulePath)] = mod.exports;
				};
		// './lib/name.js' -> 'name'
		function moduleName(modulePath) {
			return modulePath.split('/').slice(-1).toString().replace('.js', '');
		}
	}
	if (typeof module !== 'undefined') {
		MODULE = module;
	}
	/* UNBUILD */

	USE((module) => {
		// Creates the shared SEA object that every other module adds to.
		// Mandatory reading: https://gun.eco/explainers/data/security.html
		// Built as a polyfill/shim: most functions keep an existing SEA.* implementation.
		// This is an early alpha.

		// `self` covers web workers. Works in browsers, workers and Node; other environments
		// such as React Native still need checking.
		if (typeof self !== 'undefined') {
			module.window = self;
		}
		if (typeof window !== 'undefined') {
			module.window = window;
		}

		const scope = module.window || module;
		const SEA = scope.SEA || {};

		if ((SEA.window = module.window)) {
			SEA.window.SEA = SEA;
		}

		try {
			if (undefined + '' !== typeof MODULE) {
				MODULE.exports = SEA;
			}
		} catch (error) {
			// `exports` cannot be written here; window.SEA is set.
		}
		module.exports = SEA;
	})(USE, './root');

	USE((module) => {
		// Redirects plain-HTTP pages to HTTPS, because browsers only offer WebCrypto in a secure
		// context. localhost, 127.x.x.x, blob:, file: and opaque origins are left alone.
		const SEA = USE('./root');
		try {
			if (SEA.window) {
				if (
					!SEA.window.isSecureContext &&
					location.protocol.indexOf('s') < 0 &&
					location.host.indexOf('localhost') < 0 &&
					!/^127\.\d+\.\d+\.\d+$/.test(location.hostname) &&
					location.protocol.indexOf('blob:') < 0 &&
					location.protocol.indexOf('file:') < 0 &&
					location.origin != 'null'
				) {
					console.warn('HTTPS needed for WebCrypto in SEA, redirecting...');
					location.protocol = 'https:';
				}
			}
		} catch (error) {
			// No `location`, as in React Native: nothing to redirect.
		}
	})(USE, './https');

	USE((module) => {
		// Provides global btoa/atob (and Buffer, if missing) where the platform has none.
		if (undefined + '' === typeof btoa) {
			if (undefined + '' === typeof Buffer) {
				try {
					global.Buffer = require('buffer').Buffer;
				} catch (error) {
					console.log('Please `npm install buffer` or add it to your package.json !');
				}
			}
			global.btoa = function (data) {
				return Buffer.from(data, 'binary').toString('base64');
			};
			global.atob = function (data) {
				return Buffer.from(data, 'base64').toString('binary');
			};
		}
	})(USE, './base64');

	USE((module) => {
		USE('./base64');
		// An Array of byte values whose .toString(encoding, start, end) accepts
		// 'utf8' (default, one character per byte), 'hex' or 'base64'.
		function SeaArray() {}
		Object.assign(SeaArray, { from: Array.from });
		SeaArray.prototype = Object.create(Array.prototype);
		SeaArray.prototype.toString = function (encoding, start, end) {
			encoding = encoding || 'utf8';
			start = start || 0;
			const length = this.length;
			if (encoding === 'hex') {
				const buf = new Uint8Array(this);
				return [...Array(((end && end + 1) || length) - start).keys()]
					.map((i) => ('0' + buf[i + start].toString(16)).slice(-2))
					.join('');
			}
			if (encoding === 'utf8') {
				return Array.from({ length: (end || length) - start }, (_, i) =>
					String.fromCharCode(this[i + start])
				).join('');
			}
			if (encoding === 'base64') {
				// btoa() calls this.toString() itself, i.e. the 'utf8' branch above.
				return btoa(this);
			}
		};
		module.exports = SeaArray;
	})(USE, './array');

	USE((module) => {
		USE('./base64');
		// The Buffer used inside SEA. Mostly compatible with Node's 'safe-buffer'; used to
		// convert between binary and 'hex' | 'utf8' | 'base64'.
		// See documentation and validation for safe implementation in:
		// https://github.com/feross/safe-buffer#update
		const SeaArray = USE('./array');
		function SafeBuffer(...props) {
			console.warn('new SafeBuffer() is deprecated, please use SafeBuffer.from()');
			return SafeBuffer.from(...props);
		}
		SafeBuffer.prototype = Object.create(Array.prototype);
		Object.assign(SafeBuffer, {
			// from(data, encoding): a string is decoded with 'utf8' (default), 'binary', 'hex' or
			// 'base64'; array-likes and ArrayBuffers are copied. Empty input returns undefined.
			from() {
				if (!Object.keys(arguments).length || arguments[0] == null) {
					throw new TypeError(
						'First argument must be a string, Buffer, ArrayBuffer, Array, or array-like object.'
					);
				}
				const input = arguments[0];
				let buffer;
				if (typeof input === 'string') {
					const encoding = arguments[1] || 'utf8';
					if (encoding === 'hex') {
						const bytes = (input.match(/[\da-fA-F]{2}/g) || []).map((byte) => parseInt(byte, 16));
						if (!bytes.length) {
							throw new TypeError("Invalid first argument for type 'hex'.");
						}
						buffer = SeaArray.from(bytes);
					} else if (encoding === 'utf8' || encoding === 'binary') {
						// One element per UTF-16 code unit. Sharing this branch with 'binary' makes
						// regular strings behave like Node's Buffer when passed on to btoa (Mark).
						const length = input.length;
						const words = new Uint16Array(length);
						Array.from({ length }, (_, i) => (words[i] = input.charCodeAt(i)));
						buffer = SeaArray.from(words);
					} else if (encoding === 'base64') {
						const decoded = atob(input);
						const length = decoded.length;
						const bytes = new Uint8Array(length);
						Array.from({ length }, (_, i) => (bytes[i] = decoded.charCodeAt(i)));
						buffer = SeaArray.from(bytes);
					} else {
						console.info('SafeBuffer.from unknown encoding: ' + encoding);
					}
					return buffer;
				}
				// Not a string: ArrayBuffer (byteLength) or array-like (length).
				const length = input.byteLength ? input.byteLength : input.length;
				if (length) {
					let bytes;
					if (input instanceof ArrayBuffer) {
						bytes = new Uint8Array(input);
					}
					return SeaArray.from(bytes || input);
				}
			},
			// Like safe-buffer's alloc, without encoding support.
			alloc(length, fill = 0) {
				return SeaArray.from(new Uint8Array(Array.from({ length }, () => fill)));
			},
			// Exists for Buffer compatibility; prefer alloc().
			allocUnsafe(length) {
				return SeaArray.from(new Uint8Array(Array.from({ length })));
			},
			// Joins an array of array-likes into one buffer.
			concat(arrays) {
				if (!Array.isArray(arrays)) {
					throw new TypeError('First argument must be Array containing ArrayBuffer or Uint8Array instances.');
				}
				return SeaArray.from(arrays.reduce((joined, item) => joined.concat(Array.from(item)), []));
			}
		});
		SafeBuffer.prototype.from = SafeBuffer.from;
		SafeBuffer.prototype.toString = SeaArray.prototype.toString;

		module.exports = SafeBuffer;
	})(USE, './buffer');

	USE((module) => {
		// One interface over the platform's crypto, for browsers and Node:
		//   Buffer, crypto, subtle, ossl (Node only), random(length), TextEncoder, TextDecoder,
		//   has, get(object, key), parse(text), stringify(value)
		let crypto;
		const SEA = USE('./root');
		const api = { Buffer: USE('./buffer') };
		const hasOwn = (api.has = Object.prototype.hasOwnProperty);
		const empty = {};
		// Reads an own property only, so data from peers cannot reach inherited (or polluted)
		// prototype properties. Returns undefined if it is missing.
		api.get = function (object, key) {
			let value;
			return object && (value = object[key]) !== undefined && hasOwn.call(object, key) ? value : undefined;
		};

		// Fallbacks with the callback(err, result) signature of lib/yson.js, which installs
		// non-blocking versions. These run synchronously.
		JSON.parseAsync =
			JSON.parseAsync ||
			function (text, callback, reviver) {
				let parsed;
				try {
					parsed = JSON.parse(text, reviver);
				} catch (error) {
					callback(error);
					return;
				}
				// Outside the try, or an error thrown by the callback would run it a second time.
				callback(undefined, parsed);
			};
		JSON.stringifyAsync =
			JSON.stringifyAsync ||
			function (value, callback, replacer, space) {
				let text;
				try {
					text = JSON.stringify(value, replacer, space);
				} catch (error) {
					callback(error);
					return;
				}
				callback(undefined, text);
			};

		// Promise versions of the two functions above.
		api.parse = function (text, reviver) {
			return new Promise((resolve, reject) => {
				JSON.parseAsync(
					text,
					(err, parsed) => {
						if (err) {
							reject(err);
						} else {
							resolve(parsed);
						}
					},
					reviver
				);
			});
		};
		api.stringify = function (value, replacer, space) {
			return new Promise((resolve, reject) => {
				JSON.stringifyAsync(
					value,
					(err, text) => {
						if (err) {
							reject(err);
						} else {
							resolve(text);
						}
					},
					replacer,
					space
				);
			});
		};

		if (SEA.window) {
			api.crypto = SEA.window.crypto || SEA.window.msCrypto;
			api.subtle = (api.crypto || empty).subtle || (api.crypto || empty).webkitSubtle;
			api.TextEncoder = SEA.window.TextEncoder;
			api.TextDecoder = SEA.window.TextDecoder;
			api.random = (length) =>
				api.Buffer.from(api.crypto.getRandomValues(new Uint8Array(api.Buffer.alloc(length))));
		}
		if (!api.TextDecoder && typeof TextDecoder !== 'undefined') {
			api.TextDecoder = TextDecoder;
			api.TextEncoder = TextEncoder;
		}
		if (!api.TextDecoder) {
			const { TextEncoder, TextDecoder } = require('./lib/text-encoding');
			api.TextDecoder = TextDecoder;
			api.TextEncoder = TextEncoder;
		}
		if (!api.crypto) {
			try {
				crypto = require('crypto');
				// A bundle for browsers has an empty object here (see "browser" in package.json).
				if (typeof crypto.randomBytes !== 'function') {
					crypto = undefined;
					throw new Error('No Node crypto.');
				}
				Object.assign(api, { crypto, random: (length) => api.Buffer.from(crypto.randomBytes(length)) });
				// The WebCrypto built into Node (15 and later) knows all the curves. The package is only for
				// older versions.
				const builtIn =
					(crypto || empty).webcrypto || (typeof globalThis !== 'undefined' && globalThis.crypto) || empty;
				if (builtIn.subtle) {
					api.ossl = api.subtle = builtIn.subtle;
				} else {
					const { Crypto: WebCrypto } = require('@peculiar/webcrypto');
					api.ossl = api.subtle = new WebCrypto({ directory: 'ossl' }).subtle;
				}
			} catch (error) {
				// The package is optional: fall back to the WebCrypto built into Node or globalThis.
				const webcrypto =
					(crypto || empty).webcrypto || (typeof globalThis !== 'undefined' && globalThis.crypto) || empty;
				api.crypto = api.crypto || (webcrypto.subtle && webcrypto);
				api.ossl = api.subtle = webcrypto.subtle;
				if (!api.random && webcrypto.getRandomValues) {
					api.random = (length) =>
						api.Buffer.from(webcrypto.getRandomValues(new Uint8Array(api.Buffer.alloc(length))));
				}
				if (!api.subtle) {
					console.log('Please `npm install @peculiar/webcrypto` or add it to your package.json !');
				}
			}
		}

		module.exports = api;
	})(USE, './shim');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		// Algorithm parameters and small helpers, also published as SEA.opt.
		const settings = {};
		settings.pbkdf2 = { hash: { name: 'SHA-256' }, iter: 100000, ks: 64 };
		settings.ecdsa = {
			pair: { name: 'ECDSA', namedCurve: 'P-256' },
			sign: { name: 'ECDSA', hash: { name: 'SHA-256' } }
		};
		settings.ecdh = { name: 'ECDH', namedCurve: 'P-256' };

		// A public key says what kind it is. 'x.y' alone is P-256, the only kind before 2027. Any other
		// ECDSA curve is 'P-<bits>.x.y', and its signatures are 'ES<hash>.<signature>'. A key of an
		// algorithm with one raw public value (Ed25519, ML-DSA-65, ...) is '<Name>.<key>', and its
		// signatures are '<Name>.<signature>'. No algorithm is listed here: what the platform's WebCrypto
		// supports, works.
		settings.curve = 'P-384'; // for new pairs; SEA.pair({curve: 'P-256'}) gives the old kind
		// Algorithms without a curve need the platform's own WebCrypto (the package only knows curves).
		settings.native = (typeof globalThis !== 'undefined' && (globalThis.crypto || '').subtle) || shim.subtle;
		const BASE64URL = /^[A-Za-z0-9_-]+$/;
		// The bytes of a base64url text.
		settings.raw = function (text) {
			if (typeof Uint8Array.fromBase64 === 'function') {
				return Uint8Array.fromBase64(text, { alphabet: 'base64url' });
			}
			let base64 = text.replace(/-/g, '+').replace(/_/g, '/');
			if (base64.length & 3) {
				base64 += '===='.slice(base64.length & 3);
			}
			return new Uint8Array(shim.Buffer.from(base64, 'base64'));
		};
		// What a public key is, or undefined when it is not one:
		//   {id, crv, x, y, imp}                      P-256
		//   {id, crv, x, y, imp, alg, ver, hash, bits} another curve
		//   {id, x, raw, imp, alg, ver, bits}          a raw key
		// `imp` and `ver` are the WebCrypto parameters to import the key and to verify with it.
		// Only the first 48 characters are read before the length is known to be in bounds.
		settings.ecc = function (pub) {
			if (typeof pub !== 'string' || (settings.len && pub.length > settings.len)) {
				return;
			}
			const firstDot = pub.slice(0, 48).indexOf('.');
			if (firstDot < 1) {
				return;
			}
			const tag = pub.slice(0, firstDot);
			const curve = firstDot <= 32 && /^P-(\d+)$/.exec(tag);
			if (curve && tag !== 'P-256') {
				if (pub.length > 512) {
					return;
				}
				const secondDot = pub.indexOf('.', firstDot + 1);
				if (secondDot <= firstDot || pub.indexOf('.', secondDot + 1) >= 0) {
					return;
				}
				const x = pub.slice(firstDot + 1, secondDot);
				const y = pub.slice(secondDot + 1);
				const bits = +curve[1];
				if (!BASE64URL.test(x) || !BASE64URL.test(y)) {
					return;
				}
				const hash = bits <= 256 ? 'SHA-256' : bits <= 384 ? 'SHA-384' : 'SHA-512';
				return {
					id: tag,
					crv: tag,
					x,
					y,
					hash,
					bits: Math.ceil(bits / 8) * 8,
					imp: { name: 'ECDSA', namedCurve: tag },
					alg: 'ES' + hash.slice(4),
					ver: { name: 'ECDSA', hash: { name: hash } }
				};
			}
			if (!curve && firstDot <= 32 && /^[A-Z][A-Za-z0-9-]{1,31}$/.test(tag)) {
				// A raw key. The halves of a P-256 key are always longer than such a name.
				if (pub.indexOf('.', firstDot + 1) >= 0) {
					return;
				}
				const body = pub.slice(firstDot + 1);
				if (!body || !BASE64URL.test(body)) {
					return;
				}
				let raw;
				try {
					raw = settings.raw(body);
				} catch (error) {
					return;
				}
				if (!raw || !raw.length) {
					return;
				}
				return {
					id: tag,
					alg: tag,
					x: body,
					bits: raw.length * 8,
					raw,
					imp: { name: tag },
					ver: { name: tag }
				};
			}
			if (
				!curve &&
				firstDot >= 33 &&
				pub.length <= 128 &&
				pub.length > firstDot + 1 &&
				pub.indexOf('.', firstDot + 1) < 0
			) {
				return {
					id: 'P-256',
					crv: 'P-256',
					x: tag,
					y: pub.slice(firstDot + 1),
					imp: { name: 'ECDSA', namedCurve: 'P-256' }
				};
			}
		};
		// The WebCrypto to use for a key.
		settings.sub = function (kind) {
			return kind && kind.raw ? settings.native : shim.ossl || shim.subtle;
		};
		// Imports a public key to verify with. Rejects when the platform does not support its kind.
		settings.vkey = async function (pub, kind) {
			kind = kind || settings.ecc(pub);
			if (!kind) {
				return;
			}
			const subtle = settings.sub(kind);
			if (!kind.raw) {
				return await subtle.importKey('jwk', settings.jwk(pub, null, kind), kind.imp, false, ['verify']);
			}
			try {
				return await subtle.importKey('raw', kind.raw, kind.imp, false, ['verify']);
			} catch (error) {
				return await subtle.importKey('raw-public', kind.raw, kind.imp, false, ['verify']); // ML-DSA
			}
		};
		let textEncoder;
		settings.enc = function (text) {
			return (textEncoder || (textEncoder = new shim.TextEncoder())).encode(text);
		};

		// Builds the WebCrypto JWK for a signing key. With `priv` the key can sign, without it it can
		// verify. `kind` is what settings.ecc gave for `pub`, if the caller has it. Returns {} if `pub`
		// is not a public key.
		settings.jwk = function (pub, priv, kind) {
			kind = kind || settings.ecc(pub);
			if (!kind) {
				return {};
			}
			const jwk = kind.raw
				? { kty: 'OKP', crv: kind.id, x: kind.x, ext: true }
				: { kty: 'EC', crv: kind.crv, x: kind.x, y: kind.y, ext: true };
			jwk.key_ops = priv ? ['sign'] : ['verify'];
			if (priv) {
				jwk.d = priv;
			}
			return jwk;
		};

		// Wraps raw AES-256 key bytes as a JWK (base64url without padding).
		settings.keyToJwk = function (keyBytes) {
			const keyB64 = keyBytes.toString('base64');
			const keyB64Url = keyB64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
			return { kty: 'oct', k: keyB64Url, ext: false, alg: 'A256GCM' };
		};

		// Not used by this code or by upstream's; kept because programs may set its fields.
		settings.recall = {
			validity: 12 * 60 * 60,
			hook: function (props) {
				return props;
			}
		};

		// True if `text` is SEA's serialized form: 'SEA' followed by a JSON object.
		settings.check = function (text) {
			return typeof text === 'string' && text.slice(0, 4) === 'SEA{';
		};
		// Parses JSON with or without the 'SEA' prefix. Non-strings and text that is not valid
		// JSON are returned as they are (minus the prefix), and so is a number that SEA would write differently.
		settings.parse = async function parse(data) {
			try {
				const isString = typeof data === 'string';
				if (isString && data.slice(0, 4) === 'SEA{') {
					data = data.slice(3);
				}
				const parsed = isString ? await shim.parse(data) : data;
				// SEA writes the number 400 as '400', never as '4e2' or '400.0'. So such text was text from the
				// start, and as a number it would change: a long id would even lose digits (issue 804).
				if (isString && typeof parsed === 'number' && JSON.stringify(parsed) !== data) {
					return data;
				}
				return parsed;
			} catch (error) {
				return data; // plain text
			}
		};

		SEA.opt = settings;
		module.exports = settings;
	})(USE, './settings');

	USE((module) => {
		// Hashes a string (or the JSON of any other value); SHA-256 by default. Returns a Buffer.
		const shim = USE('./shim');
		module.exports = async function (data, algorithm) {
			const text = typeof data === 'string' ? data : await shim.stringify(data);
			const hash = await shim.subtle.digest(
				{ name: algorithm || 'SHA-256' },
				new shim.TextEncoder().encode(text)
			);
			return shim.Buffer.from(hash);
		};
	})(USE, './sha256');

	USE((module) => {
		// SHA-1 of the given bytes. Only used for SEA.keyid, whose PGPv4 format requires it.
		const shim = USE('./shim');
		const subtle = shim.subtle;
		const ossl = shim.ossl ? shim.ossl : subtle;
		const sha1hash = (bytes) => ossl.digest({ name: 'SHA-1' }, new Uint8Array(bytes));
		module.exports = sha1hash;
	})(USE, './sha1');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		const settings = USE('./settings');
		const sha256 = USE('./sha256');

		// SEA.work(data, salt | pair, callback, opt): stretches `data` (e.g. a password) with
		// PBKDF2 and returns the derived key as text. With a pair, its epub is the salt; without
		// a salt a random one is used and is not returned.
		// If opt.name starts with 'SHA' the result is a plain hash of the data instead.
		// Options: name, iterations, salt, hash, length (bits), encode ('base64' by default).
		SEA.work =
			SEA.work ||
			(async (data, pair, callback, opt) => {
				try {
					// Using epub as the salt is not recommended: a salt should be random.
					let salt = (pair || {}).epub || pair;
					opt = opt || {};
					if (salt instanceof Function) {
						callback = salt;
						salt = undefined;
					}
					data = typeof data === 'string' ? data : await shim.stringify(data);
					if ((opt.name || '').toLowerCase().slice(0, 3) === 'sha') {
						const hashed = shim.Buffer.from(await sha256(data, opt.name), 'binary').toString(
							opt.encode || 'base64'
						);
						if (callback) {
							try {
								callback(hashed);
							} catch (error) {
								console.log(error);
							}
						}
						return hashed;
					}
					salt = salt || shim.random(9);
					const key = await (shim.ossl || shim.subtle).importKey(
						'raw',
						new shim.TextEncoder().encode(data),
						{ name: opt.name || 'PBKDF2' },
						false,
						['deriveBits']
					);
					const derivedBits = await (shim.ossl || shim.subtle).deriveBits(
						{
							name: opt.name || 'PBKDF2',
							iterations: opt.iterations || settings.pbkdf2.iter,
							salt: new shim.TextEncoder().encode(opt.salt || salt),
							hash: opt.hash || settings.pbkdf2.hash
						},
						key,
						opt.length || settings.pbkdf2.ks * 8
					);
					data = shim.random(data.length); // drop our reference, it may be a passphrase
					const proof = shim.Buffer.from(derivedBits, 'binary').toString(opt.encode || 'base64');
					if (callback) {
						try {
							callback(proof);
						} catch (error) {
							console.log(error);
						}
					}
					return proof;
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

		module.exports = SEA.work;
	})(USE, './work');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		const settings = USE('./settings');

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
	})(USE, './pair');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		const settings = USE('./settings');
		const sha256 = USE('./sha256');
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
	})(USE, './sign');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		const settings = USE('./settings');
		const sha256 = USE('./sha256');
		const hasOwn = shim.has;
		const get = shim.get;

		// SEA.verify(data, pair | pub, callback, opt): returns the signed message if the signature
		// matches the public key, otherwise undefined.
		// - pair === false skips the check and returns the message as it is.
		// - Messages with a curve name `c` go to SEA.pq.verify, if there is one.
		// - opt.pq or SEA.opt.pq demands a post-quantum signature.
		// - A failed check is retried through SEA.opt.fall_verify for old formats, unless
		//   SEA.opt.fallback is falsy.
		SEA.verify =
			SEA.verify ||
			(async (data, pair, callback, opt) => {
				try {
					const json = await settings.parse(data);
					if (pair === false) {
						const raw =
							json && typeof json === 'object' && json.m !== undefined && hasOwn.call(json, 'm')
								? await settings.parse(json.m)
								: undefined;
						if (callback) {
							try {
								callback(raw);
							} catch (error) {
								console.log(error);
							}
						}
						return raw;
					}
					opt = opt && typeof opt === 'object' ? opt : {};
					const needPQ = !!(get(opt, 'pq') || (SEA.opt.pq && hasOwn.call(SEA.opt, 'pq')));
					if (json && typeof json === 'object' && get(json, 'c')) {
						if (SEA.pq && SEA.pq.verify) {
							return await SEA.pq.verify(json, pair, callback, opt);
						}
						throw 'Unsupported SEA curve: ' + get(json, 'c');
					}
					if (needPQ) {
						throw 'Post-quantum signature required.';
					}
					// Only needs the public key, so SEA.I is never asked.
					const pub = typeof pair === 'string' ? pair : get(pair, 'pub');
					if (
						!json ||
						typeof json !== 'object' ||
						json.m === undefined ||
						typeof json.s !== 'string' ||
						!hasOwn.call(json, 'm') ||
						!hasOwn.call(json, 's')
					) {
						if (SEA.opt.fallback && hasOwn.call(SEA.opt, 'fallback')) {
							return await SEA.opt.fall_verify(data, pair, callback, opt);
						}
						if (callback) {
							try {
								callback();
							} catch (error) {
								console.log(error);
							}
						}
						return;
					}
					const kind = settings.ecc(pub);
					if (!kind) {
						throw 'Unsupported SEA curve or invalid public key.';
					}
					// The signature must name the algorithm of the key.
					if (kind.alg && json.s.slice(0, kind.alg.length + 1) !== kind.alg + '.') {
						throw 'Signature algorithm does not match key.';
					}
					const key = SEA.opt.slow_leak ? await SEA.opt.slow_leak(pub, kind) : await settings.vkey(pub, kind);
					if (!key) {
						throw 'Invalid public key.';
					}
					let isValid = false;
					try {
						const signedBytes = kind.alg
							? settings.enc(typeof json.m === 'string' ? json.m : await shim.stringify(json.m))
							: await sha256(json.m);
						const buffer = shim.Buffer.from(
							kind.alg ? json.s.slice(kind.alg.length + 1) : json.s,
							opt.encode || 'base64'
						);
						const signature = new Uint8Array(buffer);
						isValid = await settings
							.sub(kind)
							.verify(
								kind.ver || { name: 'ECDSA', hash: { name: 'SHA-256' } },
								key,
								signature,
								new Uint8Array(signedBytes)
							);
						if (!isValid) {
							throw 'Signature did not match.';
						}
					} catch (error) {
						if (kind.alg) {
							throw error; // only P-256 has an older format to try
						}
						if (SEA.opt.fallback && hasOwn.call(SEA.opt, 'fallback')) {
							return await SEA.opt.fall_verify(data, pair, callback, opt);
						}
					}
					const message = isValid ? await settings.parse(json.m) : undefined;

					if (callback) {
						try {
							callback(message);
						} catch (error) {
							console.log(error);
						}
					}
					return message;
				} catch (error) {
					console.log(error); // e.g. signed by a different owner
					SEA.err = error;
					if (SEA.throw) {
						throw error;
					}
					if (callback) {
						callback();
					}
				}
			});

		module.exports = SEA.verify;

		// Caches imported public keys, because importing one for every check leaks memory in the
		// native (ossl) crypto. Holds promises for up to 64 keys; the oldest makes room for a new one.
		const knownKeys = new Map();
		SEA.opt.slow_leak = (pub, kind) => {
			if (typeof pub !== 'string') {
				return;
			}
			const hit = knownKeys.get(pub);
			if (hit) {
				return hit;
			}
			kind = kind || settings.ecc(pub);
			if (!kind) {
				return;
			}
			if (knownKeys.size >= 64) {
				knownKeys.delete(knownKeys.keys().next().value);
			}
			const pending = Promise.resolve().then(() => settings.vkey(pub, kind));
			knownKeys.set(pub, pending);
			pending.catch(() => {
				if (knownKeys.get(pub) === pending) {
					knownKeys.delete(pub);
				}
			});
			return pending;
		};

		const seaOpt = SEA.opt;
		// Verifies data written by old SEA versions, 'SEA{"m": message, "s": signature}'. The signature
		// is tried as base64 (or opt.encode), then as utf8. Throws if nothing matches.
		// Also leaves soul, key, value and state of the last message in SEA.opt.fall_*, which
		// SEA.opt.unpack reads when it is called without a node.
		SEA.opt.fall_verify = async function (data, pair, callback, opt) {
			const original = data || '';
			data = SEA.opt.unpack(data) || data;
			// Values in a user's graph need the prefix 'SEA' to be read as old data.
			if (data !== original && !SEA.opt.check(data)) {
				throw 'Signature did not match.';
			}
			const json = await settings.parse(data);
			const pub = typeof pair === 'string' ? pair : get(pair, 'pub');
			if (
				!json ||
				typeof json !== 'object' ||
				json.m === undefined ||
				typeof json.s !== 'string' ||
				!hasOwn.call(json, 'm') ||
				!hasOwn.call(json, 's')
			) {
				throw 'Signature did not match.';
			}
			const key = await SEA.opt.slow_leak(pub);
			if (!key) {
				throw 'Invalid public key.';
			}
			const parsed = await settings.parse(json.m);
			// Old versions hashed the parsed message, converted to text. That text is "[object Object]"
			// for every object, and old accounts published a signature of it with their `auth` record
			// ({ek: encrypted keys, s: salt}). So it proves nothing, and is never accepted. The login
			// checks such a record in another way: the keys in it must belong to the account.
			// Early in 2019 the message was a list, [soul, key, value, state]. That is still read.
			if (parsed + '' === '[object Object]') {
				throw 'Signature did not match.';
			}
			const hash = shim.Buffer.from(
				await shim.subtle.digest({ name: 'SHA-256' }, new shim.TextEncoder().encode(parsed))
			);
			let isValid;
			try {
				const buffer = shim.Buffer.from(json.s, opt.encode || 'base64');
				const signature = new Uint8Array(buffer);
				isValid = await (shim.ossl || shim.subtle).verify(
					{ name: 'ECDSA', hash: { name: 'SHA-256' } },
					key,
					signature,
					new Uint8Array(hash)
				);
				if (!isValid) {
					throw 'Signature did not match.';
				}
			} catch (error) {
				try {
					const buffer = shim.Buffer.from(json.s, 'utf8'); // signatures were once stored as utf8
					const signature = new Uint8Array(buffer);
					isValid = await (shim.ossl || shim.subtle).verify(
						{ name: 'ECDSA', hash: { name: 'SHA-256' } },
						key,
						signature,
						new Uint8Array(hash)
					);
				} catch (error) {
					isValid = false; // cannot be read as a signature
				}
				if (!isValid) {
					throw 'Signature did not match.';
				}
			}
			const message = await settings.parse(json.m);
			seaOpt.fall_soul = original['#'];
			seaOpt.fall_key = original['.'];
			seaOpt.fall_val = data;
			seaOpt.fall_state = original['>'];
			if (callback) {
				try {
					callback(message);
				} catch (error) {
					console.log(error);
				}
			}
			return message;
		};
		SEA.opt.fallback = 2;
	})(USE, './verify');

	USE((module) => {
		const shim = USE('./shim');
		const settings = USE('./settings');
		const sha256 = USE('./sha256');

		// Derives the AES-GCM key for one message: SHA-256 of the key text followed by the salt.
		const importAesKey = async (key, salt) => {
			const combo = key + (salt || shim.random(8)).toString('utf8');
			const hash = shim.Buffer.from(await sha256(combo), 'binary');

			const jwkKey = settings.keyToJwk(hash);
			return await shim.subtle.importKey('jwk', jwkKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
		};
		module.exports = importAesKey;
	})(USE, './aeskey');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		USE('./settings');
		const aeskey = USE('./aeskey');

		// The key is used as text. A pair without epriv would become "[object Object]", which is a key
		// that everybody knows.
		function isKey(key) {
			return !!key && key + '' !== '[object Object]';
		}

		// SEA.encrypt(data, pair | passphrase, callback, opt): AES-GCM encryption with pair.epriv
		// or the given text as the key, and a fresh salt and iv per message.
		// Returns 'SEA{"ct":cipher text,"iv":...,"s":salt}', or the object with opt.raw.
		// If `pair` has post-quantum keys, SEA.encrypt.pq is used instead
		// (unless opt.pq is false).
		SEA.encrypt =
			SEA.encrypt ||
			(async (data, pair, callback, opt) => {
				try {
					opt = opt || {};
					let key = (pair || opt).epriv || pair;
					if (data === undefined) {
						throw '`undefined` not allowed.';
					}
					if (
						SEA.encrypt.pq &&
						pair &&
						typeof pair === 'object' &&
						(shim.get(pair, 'kpub') ||
							(shim.get(pair, 'c') && shim.get(pair, 'kct') && shim.get(pair, 'k'))) &&
						shim.get(opt, 'pq') !== false
					) {
						return await SEA.encrypt.pq(data, pair, callback, opt);
					}
					if (!isKey(key)) {
						if (!SEA.I) {
							throw 'No encryption key.';
						}
						pair = await SEA.I(null, { what: data, how: 'encrypt', why: opt.why });
						key = pair.epriv || pair;
						if (!isKey(key)) {
							throw 'No encryption key.';
						}
					}
					const text = typeof data === 'string' ? data : await shim.stringify(data);
					// Lengths divisible by 3 need no base64 padding.
					const random = { s: shim.random(9), iv: shim.random(15) };
					const cipherBytes = await aeskey(key, random.s).then((aesKey) =>
						shim.subtle.encrypt(
							{
								name: opt.name || 'AES-GCM',
								iv: new Uint8Array(random.iv)
							},
							aesKey,
							new shim.TextEncoder().encode(text)
						)
					);
					let encrypted = {
						ct: shim.Buffer.from(cipherBytes, 'binary').toString(opt.encode || 'base64'),
						iv: random.iv.toString(opt.encode || 'base64'),
						s: random.s.toString(opt.encode || 'base64')
					};
					if (!opt.raw) {
						encrypted = 'SEA' + (await shim.stringify(encrypted));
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
			});

		module.exports = SEA.encrypt;
	})(USE, './encrypt');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		const settings = USE('./settings');
		const aeskey = USE('./aeskey');

		// SEA.decrypt(data, pair | passphrase, callback, opt): reverses SEA.encrypt and returns
		// the value, or the raw text with opt.skipParse. If it fails and SEA.opt.fallback is set,
		// it is tried once more with the fields read as utf8, for old data.
		SEA.decrypt =
			SEA.decrypt ||
			(async (data, pair, callback, opt) => {
				let plainBytes;
				try {
					opt = opt || {};
					let key = (pair || opt).epriv || pair;
					if (!key) {
						if (!SEA.I) {
							throw 'No decryption key.';
						}
						pair = await SEA.I(null, { what: data, how: 'decrypt', why: opt.why });
						key = pair.epriv || pair;
					}
					const json = await settings.parse(data);
					if (!json || typeof json !== 'object') {
						throw 'Could not decrypt';
					}
					if (shim.get(json, 'c')) {
						if (SEA.decrypt.pq) {
							return await SEA.decrypt.pq(json, pair, callback, opt);
						}
						throw 'Unsupported SEA curve: ' + shim.get(json, 'c');
					}
					try {
						const saltBytes = shim.Buffer.from(json.s, opt.encode || 'base64');
						const ivBytes = shim.Buffer.from(json.iv, opt.encode || 'base64');
						const cipherBytes = shim.Buffer.from(json.ct, opt.encode || 'base64');
						plainBytes = await aeskey(key, saltBytes).then((aesKey) =>
							shim.subtle.decrypt(
								{
									name: opt.name || 'AES-GCM',
									iv: new Uint8Array(ivBytes),
									tagLength: 128
								},
								aesKey,
								new Uint8Array(cipherBytes)
							)
						);
					} catch (error) {
						if (opt.encode === 'utf8') {
							throw 'Could not decrypt';
						}
						if (SEA.opt.fallback) {
							// A copy: the caller may use the same options for the next message.
							return await SEA.decrypt(data, pair, callback, Object.assign({}, opt, { encode: 'utf8' }));
						}
						throw 'Could not decrypt';
					}
					const plainText = new shim.TextDecoder('utf8').decode(plainBytes);
					const decrypted = opt.skipParse ? plainText : await settings.parse(plainText);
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
			});

		module.exports = SEA.decrypt;
	})(USE, './decrypt');

	USE((module) => {
		const SEA = USE('./root');
		const shim = USE('./shim');
		const settings = USE('./settings');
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
	})(USE, './secret');

	USE((module) => {
		const SEA = USE('./root');
		// '*', one pub, an array of pubs, or null if none is usable.
		function normalizeCertificants(certificants) {
			const list = Array.isArray(certificants) ? certificants : [certificants];
			if (list.indexOf('*') > -1) {
				return '*';
			}
			const pubs = list
				.map((certificant) => (typeof certificant === 'string' ? certificant : (certificant || '').pub))
				.filter((pub) => pub);
			return pubs.length > 1 ? pubs : pubs[0] || null;
		}

		// SEA.certify(certificants, policy, authority, callback, opt): signs a certificate that
		// lets other people write to paths in the authority's own graph. (Community contribution.)
		// - certificants: '*' (everyone), a pub, an object with `pub`, or an array of those.
		// - policy: what they may write: a path ('inbox'), a RAD/LEX object ({'*': 'inbox'}) or an
		//   array of them. A LEX with '+' containing '*' forces the path or key to contain the
		//   certificant's pub. Checked against the soul path and key in the firewall (./index).
		//   Use {read, write} to give both kinds.
		// - authority: the key pair of the graph owner.
		// - opt.expiry: timestamp after which writes are refused.
		//   opt.block (or blacklist, ban): soul or path listing blocked certificants, or {read, write}.
		//   opt.raw: return the {m, s} object instead of 'SEA{...}' text.
		// A certificate says nothing about who issued it until it is used in that graph.
		SEA.certify =
			SEA.certify ||
			(async (certificants, policy = {}, authority, callback, opt = {}) => {
				try {
					console.log(
						'SEA.certify() is an early experimental community supported method that may change API behavior without warning in any future version.'
					);

					opt = opt || {};
					certificants = normalizeCertificants(certificants);
					if (!certificants) {
						throw 'No certificant found.';
					}

					// Never ignore an expiry that cannot be used: the certificate would be valid forever.
					// Not set, null, false and 0 mean that it does not expire. NaN is an error.
					const hasExpiry = !(opt.expiry == null || opt.expiry === false || opt.expiry === 0);
					const expiry = hasExpiry
						? typeof opt.expiry === 'string'
							? +opt.expiry
							: parseFloat(opt.expiry)
						: null;
					if (hasExpiry && (!isFinite(expiry) || !expiry || typeof opt.expiry === 'object')) {
						throw 'Invalid expiry, use a timestamp in milliseconds.';
					}
					const readPolicy = (policy || {}).read || null;
					const writePolicy =
						(policy || {}).write ||
						(!policy ||
						typeof policy === 'string' ||
						Array.isArray(policy) ||
						policy['+'] ||
						policy['#'] ||
						policy['.'] ||
						policy['='] ||
						policy['*'] ||
						policy['>'] ||
						policy['<']
							? policy
							: null);
					// `block` was formerly named `blacklist`; all three names are accepted.
					// Text applies to writing. A list that cannot be used is an error, because the certificate
					// would block nobody.
					let block = opt.block || opt.blacklist || opt.ban || {};
					if (typeof block === 'string') {
						block = { write: block };
					}
					const isUsable = (list) => !list || typeof list === 'string' || typeof list['#'] === 'string';
					if (
						typeof block !== 'object' ||
						Object.keys(block).some((key) => key !== 'read' && key !== 'write') ||
						!isUsable(block.read) ||
						!isUsable(block.write)
					) {
						throw 'Invalid block list, use a path or soul, or {read, write} with those.';
					}
					const readBlock = block.read || null;
					const writeBlock = block.write || null;

					if (!readPolicy && !writePolicy) {
						throw 'No policy found.';
					}

					// The firewall rejects certificates with any other key (see isCertShape).
					const data = JSON.stringify({
						c: certificants,
						...(expiry ? { e: expiry } : {}), // expiry
						...(readPolicy ? { r: readPolicy } : {}), // read permission
						...(writePolicy ? { w: writePolicy } : {}), // write permission
						...(readBlock ? { rb: readBlock } : {}), // read block
						...(writeBlock ? { wb: writeBlock } : {}) // write block
					});

					const certificate = await SEA.sign(data, authority, null, { raw: 1 });

					if (!certificate) {
						throw SEA.err || 'Certificate could not be signed.';
					}
					const result = opt.raw ? certificate : 'SEA' + JSON.stringify(certificate);
					if (callback) {
						try {
							callback(result);
						} catch (error) {
							console.log(error);
						}
					}
					return result;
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

		module.exports = SEA.certify;
	})(USE, './certify');

	USE((module) => {
		// Assembles the public SEA object. Usage examples are in the tests.
		const shim = USE('./shim');
		const sha1hash = USE('./sha1');
		const SEA = USE('./root');
		SEA.work = USE('./work');
		SEA.sign = USE('./sign');
		SEA.verify = USE('./verify');
		SEA.encrypt = USE('./encrypt');
		SEA.decrypt = USE('./decrypt');
		SEA.certify = USE('./certify');

		SEA.random = SEA.random || shim.random;

		// This is Buffer used in SEA and usable from Gun/SEA application also.
		// For documentation see https://nodejs.org/api/buffer.html
		SEA.Buffer = SEA.Buffer || USE('./buffer');

		// Key id of a public key, in the style of PGPv4: the last 8 hex digits of the SHA-1 of
		// 0x99, the two-byte length and the raw key.
		SEA.keyid =
			SEA.keyid ||
			(async (pub) => {
				try {
					// 'x.y' in base64url -> the raw bytes of x followed by y. The name in front of a key that
					// is not P-256 is left out.
					const pubBytes = shim.Buffer.concat(
						pub
							.replace(/-/g, '+')
							.replace(/_/g, '/')
							.split('.')
							.slice(pub.indexOf('.') < 33 ? 1 : 0)
							.map((part) => shim.Buffer.from(part, 'base64'))
					);
					// PGPv4 raw key packet
					const keyPacket = shim.Buffer.concat([
						shim.Buffer.from([0x99, pubBytes.length / 0x100, pubBytes.length % 0x100]),
						pubBytes
					]);
					const sha1 = await sha1hash(keyPacket);
					const hash = shim.Buffer.from(sha1, 'binary');
					return hash.toString('hex', hash.length - 8);
				} catch (error) {
					console.log(error);
					throw error;
				}
			});
		((SEA.window || {}).GUN || {}).SEA = SEA;

		module.exports = SEA;
		// -------------- END SEA MODULES --------------------
		// The modules below connect SEA to GUN; the ones above do not need GUN.
	})(USE, './sea');

	USE((module) => {
		let Gun;
		const SEA = USE('./sea');
		if (SEA.window) {
			Gun = SEA.window.GUN || { chain: {} };
		} else {
			Gun = require('./gun');
		}
		SEA.GUN = Gun;

		// The object returned by gun.user(): a chain with create, auth, leave, recall, etc.
		function User() {
			this._ = { $: this };
		}
		// Inherit every chain method.
		User.prototype = Object.create(Gun.chain);
		User.prototype.constructor = User;

		// gun.user() returns the user of this instance (only one can be logged in at a time);
		// gun.user(pub) returns a plain chain on the graph of the user with that public key.
		Gun.chain.user = function (pub) {
			const gun = this;
			let root = gun.back(-1);
			if (pub) {
				pub = SEA.opt.pub((pub._ || '')['#']) || pub;
				return root.get('~' + pub);
			}
			let user = root.back('user');
			if (user) {
				return user;
			}
			root = root._;
			let context = root;
			const uuid = context.opt.uuid || stateId;
			user = context.user = gun.chain(new User());
			context = user._;
			context.opt = {};
			// New souls created by a logged-in user go into that user's graph: '~pub/id'.
			context.opt.uuid = function (callback) {
				let id = uuid();
				let pub = root.user;
				if (!pub || !(pub = pub.is) || !(pub = pub.pub)) {
					return id;
				}
				id = '~' + pub + '/' + id;
				if (callback && callback.call) {
					callback(null, id);
				}
				return id;
			};
			return user;
		};
		// Default id: the current state (timestamp) in base 36.
		function stateId() {
			return Gun.state().toString(36).replace('.', '');
		}
		// Ends a create() or auth() that set context.ing, and tells `then` once the caller is done.
		User.finish = function (context, failed) {
			const waiting = context.waiting || [];
			context.ing = false;
			delete context.waiting;
			Promise.resolve().then(() => waiting.forEach((read) => read(failed)));
		};
		Gun.User = User;
		User.GUN = Gun;
		User.SEA = Gun.SEA = SEA;
		module.exports = User;
	})(USE, './user');

	USE((module) => {
		// gun.then(callback, opt): the value of gun.once() as a promise. Defining `then` also makes
		// chains awaitable. On gun.user() it first waits for a create() or auth() that is busy. It gives the
		// data of the account, or undefined if that failed or if nobody has logged in.
		const Gun = 'undefined' !== typeof GUN ? GUN || { chain: {} } : require('./gun');
		Gun.chain.then = function (callback, opt) {
			const gun = this;
			const isUser = gun.back(-1)._.user === gun;
			const promise = new Promise((resolve) => {
				const read = function (failed) {
					const context = gun._;
					if (isUser && context.ing) {
						// create() and auth() point the user at another node, so do not listen on this one yet.
						(context.waiting = context.waiting || []).push(read);
						return;
					}
					if (isUser && (failed || !context.get)) {
						resolve();
						return;
					}
					gun.once((data) => resolve(data), opt);
				};
				read();
			});
			return callback ? promise.then(callback) : promise;
		};
	})(USE, './then');

	USE((module) => {
		const User = USE('./user');
		const SEA = User.SEA;
		const Gun = User.GUN;
		const get = USE('./shim').get;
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
	})(USE, './create');

	USE((module) => {
		const User = USE('./user');
		const SEA = User.SEA;
		const Gun = User.GUN;
		const get = USE('./shim').get;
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
	})(USE, './auth');

	USE((module) => {
		const User = USE('./user');
		const SEA = User.SEA;
		const Gun = User.GUN;
		const noop = function () {};
		// user.recall({sessionStorage: true}, callback): browser only. Keeps the login in
		// sessionStorage from now on and, if one is stored there, logs in with it.
		// The key pair is stored unencrypted, until user.leave() or until the tab is closed. The callback
		// is the one of user.auth(): it does not run when no login is stored.
		User.prototype.recall = function (opt, callback) {
			const gun = this;
			const root = gun.back(-1);
			opt = opt || {};
			if (!opt.sessionStorage || !SEA.window) {
				return gun;
			}
			let session;
			try {
				session = SEA.window.sessionStorage;
			} catch (error) {
				// The browser denies access: there is no login to recall.
			}
			if (!session) {
				return gun;
			}
			root._.opt.remember = true;
			(gun.back('user')._.opt || opt).remember = true;
			if (!session.pair) {
				return gun;
			}
			let pair;
			try {
				pair = JSON.parse(session.pair);
			} catch (error) {
				(callback || noop)({ err: Gun.log('The stored login cannot be read.') });
				return gun;
			}
			root.user().auth(pair, callback, { alias: session.alias });
			return gun;
		};
	})(USE, './recall');

	USE((module) => {
		const User = USE('./user');
		const SEA = User.SEA;
		const Gun = User.GUN;
		const get = USE('./shim').get;
		const noop = function () {};
		// The logged-in user's key pair, behind a proxy that reads each key on access, so that
		// logging or copying the object does not expose the private keys.
		User.prototype.pair = function () {
			const user = this;
			let proxy;
			try {
				proxy = new Proxy(
					{ DANGER: '\u2620' },
					{
						get: function (target, property) {
							return get(user, 'is') && get(get(get(user, '_'), 'sea'), property);
						}
					}
				);
			} catch (error) {
				// No Proxy on this platform: undefined, rather than the bare keys.
			}
			return proxy;
		};
		// Deprecated: logs in, writes null to every property of the account, then logs out. Calls back
		// {ok: 0} or {err}. The public key and the link in the alias list cannot be removed.
		User.prototype.delete = async function (alias, pass, callback) {
			console.log('user.delete() IS DEPRECATED AND WILL BE MOVED TO A MODULE!!!');
			const gun = this;
			const user = gun.back('user');
			callback = callback || noop;
			user.auth(alias, pass, (ack) => {
				if (ack.err) {
					return callback(ack);
				}
				user.once((data) => {
					const keys = Object.keys(data || {}).filter((key) => key !== '_' && key !== 'pub');
					let waiting = keys.length;
					let err;
					// The writes are signed, so stay logged in until all of them are done.
					const done = function () {
						user.leave();
						callback(err ? { err } : { ok: 0 });
					};
					if (!waiting) {
						return done();
					}
					keys.forEach((key) => {
						user.get(key).put(null, (ack) => {
							// `lack` means that no peer or storage answered, not that it failed.
							err = err || (!ack.lack && ack.err);
							if (!--waiting) {
								done();
							}
						});
					});
				});
			});
			return gun;
		};
		// Deprecated: check `user.is` instead. Resolves to the user's context if someone is logged in,
		// otherwise rejects with {err: 'No session!'}.
		User.prototype.alive = async function () {
			console.log('user.alive() IS DEPRECATED!!!');
			const user = this.back(-1)._.user;
			if (user && user.is) {
				return user._;
			}
			const err = 'No session!';
			Gun.log(err);
			throw { err };
		};
		// The keys from `chain` up to its user, joined.
		function pathInUser(chain) {
			let path = '';
			chain.back((context) => {
				if (context.is) {
					return;
				}
				path += context.get || '';
			});
			return path;
		}
		// Unfinished: user.get('name').trust(otherUser) only records the other user's public key in our
		// `trust` table, under the path of this chain. Nothing reads that table yet.
		// Idea: look up the value on this chain and the trust table for its path, read the path
		// for every trusted key, then mix the results.
		User.prototype.trust = async function (otherUser) {
			console.log('`.trust` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
			const user = this.back(-1).user();
			const path = pathInUser(this);
			const theirPub = await otherUser.get('pub').then();
			if (!user.is || !path || !theirPub) {
				throw { err: 'Trust needs a logged in user, a path and a user to trust.' };
			}
			user.get('trust').get(path).put(theirPub);
		};
		// The random secret of a path, stored encrypted for ourselves in our `grant` table. Creates
		// one when there is none.
		async function secretOfPath(user, pair, path) {
			// user.secret() used to keep it in the `trust` table, where user.grant() did not find it.
			for (const table of ['grant', 'trust']) {
				const stored = await user.get(table).get(pair.pub).get(path).then();
				const secret = stored && (await SEA.decrypt(stored, pair));
				if (secret) {
					return secret;
				}
			}
			const secret = SEA.random(16).toString('base64');
			user
				.get('grant')
				.get(pair.pub)
				.get(path)
				.put(await SEA.encrypt(secret, pair));
			return secret;
		}
		// Experimental: lets `recipient` (a user chain) decrypt what user.secret() saves at this path.
		// Stores the secret of the path at our grant/<their pub>/<path>, encrypted with
		// SEA.secret(their epub, our pair).
		User.prototype.grant = function (recipient, callback) {
			console.log('`.grant` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
			const gun = this;
			const user = gun.back(-1).user();
			const pair = user._.sea;
			const path = pathInUser(gun);
			(async function () {
				if (!pair) {
					throw 'No user logged in.';
				}
				const secret = await secretOfPath(user, pair, path);
				const pub = await recipient.get('pub').then();
				const epub = await recipient.get('epub').then();
				const encrypted = await SEA.encrypt(secret, await SEA.secret(epub, pair));
				user.get('grant').get(pub).get(path).put(encrypted, callback);
			})().catch((error) => {
				(callback || noop)({ err: Gun.log('' + error) });
			});
			return gun;
		};
		// Experimental: saves `data` at this path, encrypted with the path's own secret.
		User.prototype.secret = function (data, callback) {
			console.log('`.secret` API MAY BE DELETED OR CHANGED OR RENAMED, DO NOT USE!');
			const gun = this;
			const user = gun.back(-1).user();
			const pair = user._.sea;
			const path = pathInUser(gun);
			(async function () {
				if (!pair) {
					throw 'No user logged in.';
				}
				gun.put(await SEA.encrypt(data, await secretOfPath(user, pair, path)), callback);
			})().catch((error) => {
				(callback || noop)({ err: Gun.log('' + error) });
			});
			return gun;
		};

		module.exports = User;
	})(USE, './share');

	USE((module) => {
		// The firewall: checks every changed property before it enters the graph.
		// Souls with special rules:
		//   '~@'            list of all aliases; each key must link to '~@key'
		//   '~@alias'       accounts using an alias; each key must link to itself
		//   '~pub', '~pub/…' user graph; values must be signed by pub or come with its certificate
		//   'a#…'           content addressed; the key must be the hash of the value
		// Everything else is open, unless opt.secure is set.
		const SEA = USE('./sea');
		const shim = USE('./shim');
		const settings = USE('./settings');
		const hasOwn = shim.has;
		const get = shim.get;
		const Gun = (SEA.window || '').GUN || require('./gun');

		// Like String.match(target, pattern), except that a {'*': prefix} pattern only matches at
		// path boundaries: 'inbox' matches 'inbox' and 'inbox/a', but not 'inbox2'.
		function matchPath(target, pattern) {
			if (typeof target !== 'string') {
				return false;
			}
			if (pattern && typeof pattern === 'object') {
				const prefix = pattern['*'];
				if (typeof prefix === 'string' && hasOwn.call(pattern, '*') && !hasOwn.call(pattern, '=')) {
					if (!prefix.length) {
						return String.match(target, pattern);
					}
					if (target.slice(0, prefix.length) !== prefix) {
						return false;
					}
					if (
						prefix[prefix.length - 1] !== '/' &&
						target.length !== prefix.length &&
						target[prefix.length] !== '/'
					) {
						return false;
					}
					// String.match() checks '>' and '<', if there are any.
					return String.match(target, pattern);
				}
			}
			return String.match(target, pattern);
		}

		// put() does its work later: it first looks up souls, and then every property passes check()
		// in a turn of its own. A user who leaves meanwhile (user.leave() right after a put) would have
		// that write refused as unsigned. So put() notes who is logged in when it is called, under the
		// graph that it sends: writers maps that graph to the key pair. The pair is never sent.
		const writers = new WeakMap();
		const chainPut = Gun.chain.put;
		Gun.chain.put = function (data, callback, job) {
			const pair = get(get(get(this._.root, 'user'), '_'), 'sea');
			if (pair && !(job && job.run)) {
				job = Object.assign({}, job);
				job.graph = job.graph || Object.create(null);
				writers.set(job.graph, pair);
			}
			return chainPut.call(this, data, callback, job);
		};

		// Runs when a gun instance is created and whenever its options change.
		Gun.on('opt', function (context) {
			if (!context.sea) {
				// Only once per instance.
				context.sea = { own: Object.create(null) };
				check.savesNothing = true; // for gun.put(): it does not acknowledge writes
				context.on('put', check, context); // only runs on accepted changes (HAM diffs), not on all traffic
			}
			this.to.next(context); // pass on to the next listener
		});

		// Checks one property (soul, key, value, state) of a change. To accept it, pass the message
		// on with eve.to.next(msg); to refuse it, call reject(reason).
		// Accepted signed values reach the graph as their plain value in put['='], while put[':']
		// keeps the signature for storage and other peers.
		// Several public keys can link to the same node, so a link alone is no proof of ownership.
		function check(msg) {
			const eve = this;
			const context = eve.as;
			const put = msg.put;
			const soul = put['#'];
			const key = put['.'];
			const value = put[':'];
			const state = put['>'];
			const msgId = msg['#'];
			let candidate;
			if (!soul || !key) {
				return;
			}
			if (
				msg._ &&
				msg._.faith &&
				context.opt &&
				context.opt.faith &&
				typeof msg._ === 'function' &&
				hasOwn.call(msg._, 'faith') &&
				hasOwn.call(context.opt, 'faith')
			) {
				// Trusted source, e.g. our own storage: unpack without checking the signature.
				SEA.opt.pack(put, (raw) => {
					SEA.verify(raw, false, (data) => {
						put['='] = SEA.opt.unpack(data, key, put, true);
						if (put['='] === undefined) {
							// Stored by an old version as 'SEA{"m": message, "s": signature}'. The message is the
							// value, or since early 2019 the list [soul, key, value, state].
							put['='] = SEA.opt.unpack(oldMessage(value), key, put, true);
						}
						eve.to.next(msg);
					});
				});
				return;
			}
			// Answers the message with an error. This relies on how gun's internal acks work, and may
			// refer to one part of a batch instead of the original message.
			const reject = function (reason) {
				context.on('in', { '@': msgId, err: (msg.err = reason) });
			};
			if ((msg._ || '').DBG) {
				(msg._ || '').DBG.c = Date.now();
			}
			if (soul.indexOf('<?') >= 0) {
				// "Forget": in a soul like 'a~pub.key/b<?9' data older than 9 seconds is not synced.
				candidate = parseFloat(soul.split('<?')[1] || '');
				if (candidate > 0 && isFinite(candidate) && state < Gun.state() - candidate * 1000) {
					// WARNING: depends on a gun internal (the `stun` counter of pending changes).
					candidate = msg._;
					if (candidate && candidate.stun) {
						candidate.stun--;
					}
					return;
				}
			}

			if (soul === '~@') {
				check.alias(eve, msg, value, key, soul, context, reject);
				return;
			}
			if (soul.slice(0, 2) === '~@') {
				check.pubs(eve, msg, value, key, soul, context, reject);
				return;
			}
			if (soul.indexOf('#') >= 0) {
				check.hash(eve, msg, value, key, soul, context, reject);
				return;
			}
			// A constant of its own, not `candidate`: the minifier of webpack 5.114 writes the
			// assignment and the test as `candidate = pub(soul) ? … : …`, which passes on the old value.
			const pub = SEA.opt.pub(soul);
			if (pub) {
				check.pub(eve, msg, value, key, soul, context, reject, context.user || '', pub);
				return;
			}
			// A soul with '~' that holds no public key is not a public soul: one that is malformed, cut
			// short or too long must not get around the check of the signature.
			if (soul.indexOf('~') >= 0) {
				return reject('Invalid public key soul.');
			}
			check.any(eve, msg, value, key, soul, context, reject, context.user || '');
		}
		// Content addressing: the last '#' part of the key must be the SHA-256 of the value, in
		// base64 or hex (hex support by @i001962).
		check.hash = function (eve, msg, value, key, soul, context, reject) {
			const target = key.split('#').slice(-1)[0];
			// Passes the message on if `data` has the hash in the key.
			const checkHash = function (data) {
				if (typeof data !== 'string') {
					return reject('Data hash only works on strings!');
				}
				SEA.work(
					data,
					null,
					(hash) => {
						if (
							hash &&
							(hash === target ||
								(/^[0-9a-fA-F]{64}$/.test(target) &&
									hash === shim.Buffer.from(target, 'hex').toString('base64')))
						) {
							return eve.to.next(msg);
						}
						reject('Data hash not same as hash!');
					},
					{ name: 'SHA-256', encode: 'base64' }
				);
			};
			const pub = SEA.opt.pub(soul);
			if (!pub) {
				if (soul.indexOf('~') >= 0) {
					return reject('Invalid public key soul.');
				}
				return checkHash(value);
			}
			// In a user graph, other peers send the value with its signature around it. So the signature or
			// certificate is checked first, as for any other key, and then the hash of the value that was signed.
			const afterSignature = { as: eve.as, to: { next: (msg) => checkHash(msg.put['=']) } };
			check.pub(afterSignature, msg, value, key, soul, context, reject, context.user || '', pub);
		};
		check.alias = function (eve, msg, value, key, soul, context, reject) {
			// Example: {_: {'#': '~@'}, alice: {'#': '~@alice'}}
			if (!value) {
				return reject('Data must exist!');
			}
			if ('~@' + key === linkOf(value)) {
				return eve.to.next(msg);
			}
			reject('Alias not same!');
		};
		check.pubs = function (eve, msg, value, key, soul, context, reject) {
			// Example: {_: {'#': '~@alice'}, '~asdf': {'#': '~asdf'}}
			if (!value) {
				return reject('Alias must exist!');
			}
			const link = linkOf(value);
			const pub = link && SEA.opt.pub(link);
			// The link must be equal to its own key and be a valid user soul, so that nobody can
			// tamper with the list of public keys.
			if (link && key === link && pub && link === '~' + pub) {
				return eve.to.next(msg);
			}
			reject('Alias not same!');
		};
		// User graph of `pub`. Three cases:
		//   1. we are logged in and writing locally: sign the value (and attach opt.cert when it is
		//      someone else's graph);
		//   2. the value has '*' (the writer's pub) and '+' (a certificate by `pub`): check both;
		//   3. otherwise it must be signed by `pub` itself.
		check.pub = async function (eve, msg, value, key, soul, context, reject, user, pub) {
			let unpacked;
			const raw = (await settings.parse(value)) || {};
			// Checks that `certificate` was issued by `pub` and lets `certificant` write this key.
			// Calls callback(certificate data) if so, otherwise reject().
			const verify = (certificate, certificant, plainVal, callback) => {
				const certMessage = get(certificate, 'm');
				const certSignature = get(certificate, 's');
				if (
					certMessage !== undefined &&
					typeof certSignature === 'string' &&
					certSignature &&
					certificant &&
					typeof certificant === 'string' &&
					pub &&
					(soul === '~' + pub || soul.slice(0, pub.length + 2) === '~' + pub + '/')
				) {
					return SEA.verify({ m: certMessage, s: certSignature }, pub, (data) => {
						// No data: the graph's owner did not issue this certificate.
						if (!data || typeof data !== 'object') {
							return reject('Certificate verification fail.');
						}
						const rawExpiry = get(data, 'e');
						if (rawExpiry !== undefined) {
							const expiry = parseFloat(rawExpiry);
							if (!isFinite(expiry) || msg.put['>'] > expiry || Gun.state() > expiry) {
								return reject('Certificate expired.');
							}
						}
						const certified = get(data, 'c');
						const rawWritePolicy = get(data, 'w');
						const isCertified =
							typeof certified === 'string'
								? certified === '*' || certified === certificant
								: Array.isArray(certified) &&
									(certified.indexOf('*') > -1 || certified.indexOf(certificant) > -1);
						// data.c: who is certified. data.w: what they may write. Read permission (data.r)
						// is not enforced yet.
						if (rawWritePolicy && isCertified) {
							// The path below the user's own soul, without and with the key.
							const path = soul.length > pub.length + 2 ? soul.slice(pub.length + 2) : '';
							const fullPath = path ? path + '/' + key : key;
							const writePolicies = Array.isArray(rawWritePolicy)
								? rawWritePolicy
								: typeof rawWritePolicy === 'object' || typeof rawWritePolicy === 'string'
									? [rawWritePolicy]
									: [];
							// A link to the child node 'soul/key', as made by gun when a path is created.
							const isChildLink = linkOf(plainVal) === soul + '/' + key;
							for (const lex of writePolicies) {
								const soulPattern = get(lex, '#');
								const keyPattern = get(lex, '.');
								let matched;
								let enteredSubtree;
								if (soulPattern !== undefined && keyPattern !== undefined) {
									matched = matchPath(path, soulPattern) && matchPath(key, keyPattern);
									enteredSubtree = true;
								} else if (soulPattern !== undefined) {
									matched = matchPath(path, soulPattern);
									enteredSubtree = true;
								} else if (keyPattern !== undefined) {
									matched = matchPath(key, keyPattern);
									enteredSubtree = true;
								} else {
									matched = matchPath(fullPath, lex);
									enteredSubtree = Boolean(path && matchPath(path, lex));
								}
								if (matched) {
									// '+' containing '*': the path or key must contain the certificant's pub.
									const mustContain = get(lex, '+');
									if (mustContain !== undefined) {
										if (typeof mustContain !== 'string' && !Array.isArray(mustContain)) {
											return reject('Certificate invalid.');
										}
										if (
											mustContain.indexOf('*') > -1 &&
											path.indexOf(certificant) === -1 &&
											key.indexOf(certificant) === -1 &&
											!(isChildLink && !enteredSubtree)
										) {
											return reject(`Path "${path}" or key "${key}" must contain string "${certificant}".`);
										}
									}
									if (!isCertShape(data, lex)) {
										return reject('Certificate invalid.');
									}
									// The path is allowed; now check the write block list, if there is one.
									const writeBlock = get(data, 'wb');
									if (writeBlock) {
										return checkBlockList(eve.as.root, pub, writeBlock, certificant, (reason) => {
											if (reason) {
												return reject(reason);
											}
											callback(data);
										});
									}
									return callback(data);
								}
							}
						}
						return reject('Certificate verification fail.');
					}).catch(() => reject('Certificate verification fail.')); // only rejects if SEA.throw is set
				}
				return reject('Certificate invalid.');
			};

			if (key === 'pub' && '~' + pub === soul) {
				// The one unsigned property: it must be the key from the soul.
				if (value === pub) {
					return eve.to.next(msg);
				}
				return reject('Account not same!');
			}

			// `rot` on an account names the key that replaces its own (see ./rot). Only the owner can
			// write it, and only a key that can replace this one.
			const isRotation = key === 'rot' && '~' + pub === soul;
			const rawStar = get(raw, '*');
			const rawPlus = get(raw, '+');
			const meta = msg._ || 0;
			// A write is signed by the user who made it, also when they have left since (see writers).
			const writer = writers.get(get(meta.msg && hasOwn.call(meta, 'msg') && meta.msg, 'put'));
			const myPair = writer || get(get(user, '_'), 'sea');
			const myPub = writer ? get(writer, 'pub') : get(get(user, 'is'), 'pub');
			const putOptions = get(meta.msg && hasOwn.call(meta, 'msg') && meta.msg, 'opt');
			const certOption = get(putOptions, 'cert');
			if (
				!(meta.via && hasOwn.call(meta, 'via')) &&
				myPub &&
				myPair &&
				!rawStar &&
				!rawPlus &&
				(pub === myPub || (pub !== myPub && certOption))
			) {
				if (isRotation && (pub !== myPub || !(await SEA.opt.rot(value, pub)))) {
					return reject('Invalid rotation public key!');
				}
				SEA.opt.pack(msg.put, (packed) => {
					// Signs the message itself, unless the value has a valid signature for this place already
					// (`check`). A text that only looks like a signed value is signed like any other.
					SEA.sign(
						msg.put,
						myPair,
						async (data) => {
							if (data === undefined) {
								return reject(SEA.err || 'Signature fail.');
							}
							msg.put[':'] = { ':': (unpacked = SEA.opt.unpack(data.m, key, msg.put, true)), '~': data.s };
							msg.put['='] = unpacked;
							const envelope = envelopeOf(data);
							if (envelope) {
								msg.put[':'].w = envelope;
							}

							// Our own graph. Remember which nodes we link to (`unpacked` now holds the link).
							if (pub === myPub) {
								unpacked = linkOf(value);
								if (unpacked) {
									(context.sea.own[unpacked] = context.sea.own[unpacked] || Object.create(null))[myPub] = 1;
								}
								JSON.stringifyAsync(msg.put[':'], (err, text) => {
									if (err) {
										return reject(err || 'Stringify error.');
									}
									msg.put[':'] = text;
									return eve.to.next(msg);
								});
								return;
							}

							// Someone else's graph: attach the certificate and our pub, so that every peer
							// can check the write.
							if (certOption) {
								const cert = await settings.parse(certOption);
								if (cert && get(cert, 'm') !== undefined && get(cert, 's')) {
									verify(cert, myPub, unpacked, () => {
										msg.put[':']['+'] = cert; // '+' is a certificate
										msg.put[':']['*'] = myPub; // '*' is pub of the user who puts
										JSON.stringifyAsync(msg.put[':'], (err, text) => {
											if (err) {
												return reject(err || 'Stringify error.');
											}
											msg.put[':'] = text;
											return eve.to.next(msg);
										});
									});
								} else {
									reject('Certificate invalid.');
								}
							}
						},
						{ raw: 1, check: packed }
					).catch((error) => reject(error || 'Signature fail.')); // only rejects if SEA.throw is set
				});
				return;
			}

			// Checks the value's signature against keyPub and passes the plain value on. The old
			// format is only allowed for trusted messages or with SEA.opt.legacy.
			const verifyMsg = (keyPub, isCertified) => {
				const meta = msg._;
				// Read from our own storage or memory.
				const isTrusted = Boolean(
					typeof meta === 'function' &&
					meta.faith &&
					hasOwn.call(meta, 'faith') &&
					!(meta.via && hasOwn.call(meta, 'via'))
				);
				const allowLegacy = isTrusted || Boolean(SEA.opt.legacy && hasOwn.call(SEA.opt, 'legacy'));
				SEA.opt.pack(msg.put, (packed) => {
					SEA.verify(packed, keyPub, async (data) => {
						data = SEA.opt.unpack(data, key, msg.put, allowLegacy);
						if (data === undefined && allowLegacy) {
							data = oldAuth(soul, key, value, msg.put['>'], keyPub, context);
							if (data !== undefined && !isTrusted && get(context.graph[soul], 'auth') === undefined) {
								// Not in memory, but it may be on disk.
								const onDisk = await storedAuth(soul, context);
								if (onDisk !== undefined && onDisk !== value) {
									return reject('Unverified data.');
								}
								// Another record can have arrived meanwhile.
								data = oldAuth(soul, key, value, msg.put['>'], keyPub, context);
							}
						}
						// Not signed by keyPub, or signed for another soul, key or state.
						if (data === undefined) {
							const isLocal = !isTrusted && !(meta && meta.via);
							if (isLocal && !get(raw, '~') && !SEA.opt.check(value)) {
								Gun.log.once(
									'unsigned ' + pub,
									`Only the user ~${pub} can write to '${soul}'. Log in as that user, or pass a certificate (opt.cert).`
								);
							}
							return reject('Unverified data.');
						}
						if (isRotation && (isCertified || !(await SEA.opt.rot(data, pub)))) {
							return reject('Invalid rotation public key!');
						}
						const link = linkOf(data);
						if (link && pub === SEA.opt.pub(link)) {
							(context.sea.own[link] = context.sea.own[link] || Object.create(null))[pub] = 1;
						}
						msg.put['='] = data;
						msg.put[':'] = onlyChecked(raw, value);
						return eve.to.next(msg);
					}).catch(() => reject('Unverified data.')); // only rejects if SEA.throw is set
				});
			};

			if (rawStar) {
				// The certificate must be checked before the signature of its holder counts
				// (thanks @MiniTurtle).
				verify(rawPlus || '', rawStar, get(raw, ':'), () => {
					verifyMsg(rawStar, true);
				});
				return;
			}
			verifyMsg(pub);
		};
		// Data outside any user graph: allowed, unless opt.secure is set.
		check.any = function (eve, msg, value, key, soul, context, reject) {
			if (context.opt.secure) {
				return reject("Soul missing public key at '" + key + "'.");
			}
			// Extensions can listen to 'secure' to refuse the data; this listener runs once.
			context
				.on('secure', function (msg) {
					this.off();
					if (!context.opt.secure) {
						return eve.to.next(msg);
					}
					reject('Data cannot be changed.');
				})
				.on.on('secure', msg);
		};

		// The `auth` record of an account made before 2019: {ek: encrypted keys, s: salt}. Its
		// signature proves nothing (see SEA.opt.fall_verify), so it cannot be verified here. Where old
		// data is allowed, it is taken as it is when no `auth` of this account is known yet, and never
		// replaces one: user.auth() only logs in with keys that belong to the account, and then saves
		// the record again in the current format. Returns the record, or undefined.
		function oldAuth(soul, key, value, state, pub, context) {
			if (key !== 'auth' || soul !== '~' + pub || !(state < SEA.opt.shuffle_attack)) {
				return;
			}
			const known = get(context.graph[soul], 'auth');
			if (known !== undefined && known !== value) {
				return;
			}
			const record = oldMessage(value);
			if (!record || typeof record !== 'object' || Object.keys(record).sort().join() !== 'ek,s') {
				return;
			}
			return record;
		}

		// The `auth` record of an account in our own storage. Resolves with undefined when there is none, and
		// with null when the storage does not answer, so that nothing is replaced then.
		function storedAuth(soul, context) {
			const opt = context.opt;
			// How many of our storages will answer: lib/store.js, which adds `stats` when it is in use, and the
			// localStorage adapter of gun.js.
			let waiting = opt.store && opt.store.stats ? 1 : 0;
			if (opt.localStorage !== false) {
				let builtIn;
				try {
					builtIn = localStorage;
				} catch (error) {
					// Not in Node, or denied by the browser.
				}
				waiting += builtIn || (opt.localStorage || '').setItem || Gun.window ? 1 : 0;
			}
			if (!waiting) {
				return Promise.resolve();
			}
			return new Promise((resolve) => {
				const id = context.ask(function (reply) {
					const found = get(get(get(reply, 'put'), soul), 'auth');
					if (found === undefined && !reply.err && --waiting > 0) {
						return; // the other storage has to answer too
					}
					this.off();
					resolve(found === undefined && reply.err ? null : found);
				});
				// Only to the storage, not to other peers.
				context.on('get', { '#': id, get: { '#': soul, '.': 'auth' }, $: context.$, _: function () {} });
			});
		}

		// The message in a value of the format from before 2019, 'SEA{"m": message, "s": signature}', or
		// undefined. The signature is not checked.
		function oldMessage(value) {
			if (typeof value !== 'string' || value.slice(0, 4) !== 'SEA{') {
				return;
			}
			try {
				const signed = JSON.parse(value.slice(3));
				if (!hasOwn.call(signed, 'm') || typeof signed.s !== 'string') {
					return;
				}
				try {
					return typeof signed.m === 'string' ? JSON.parse(signed.m) : signed.m;
				} catch (error) {
					return signed.m;
				}
			} catch (error) {
				// Not JSON, so not a signed message: undefined.
			}
		}

		// The text to store for a verified value: only the fields that were checked, in the order they
		// had. Otherwise any peer could add fields, spaces or signature padding to someone's signed
		// value. It would still verify, and could replace the original, because of two values with the
		// same state the one that sorts last wins. Honest values keep the same text.
		const SIGNED_FIELDS = [':', '~', '+', '*']; // value, signature, certificate, its holder
		function onlyChecked(raw, text) {
			if (!raw || typeof raw !== 'object' || !hasOwn.call(raw, ':') || !hasOwn.call(raw, '~')) {
				return text;
			}
			const isCertified = Boolean(get(raw, '*'));
			const result = {};
			const envelope = envelopeOf(raw);
			for (const field of Object.keys(raw)) {
				if (field === 'w' && envelope) {
					result.w = envelope; // part of the signature, and checked with it
					continue;
				}
				if (!SIGNED_FIELDS.includes(field) || (!isCertified && (field === '+' || field === '*'))) {
					continue;
				}
				result[field] =
					field === '~' ? plainSignature(raw[field]) : field === '+' ? onlySigned(raw[field]) : raw[field];
			}
			return JSON.stringify(result);
		}
		// Some signatures need more than `s` to be checked, such as those of a passkey (lib/webauthn.js).
		// The module that checks them sets SEA.opt.envelope: it gives a clean copy of that extra part, or
		// undefined when it is not one. Without such a module there is no extra part, and `w` is ignored
		// and not stored, as any unknown field.
		function envelopeOf(signed) {
			const clean = SEA.opt.envelope;
			if (typeof clean !== 'function' || !hasOwn.call(SEA.opt, 'envelope')) {
				return;
			}
			const extra = signed && typeof signed === 'object' && hasOwn.call(signed, 'w') ? signed.w : undefined;
			return extra === undefined ? undefined : clean(extra) || undefined;
		}
		// A certificate with only its message and signature.
		function onlySigned(certificate) {
			if (!certificate || typeof certificate !== 'object') {
				return certificate;
			}
			const result = {};
			for (const field of Object.keys(certificate)) {
				if (field === 'm' || field === 's') {
					result[field] = field === 's' ? plainSignature(certificate[field]) : certificate[field];
				}
			}
			return result;
		}
		// Decoding base64 skips characters that do not belong in it, so encode the signature again.
		function plainSignature(signature) {
			if (typeof signature !== 'string') {
				return signature;
			}
			// Signatures of keys other than P-256 begin with the name of their algorithm.
			const dot = signature.slice(0, 33).indexOf('.');
			if (dot > 0) {
				const body = signature.slice(dot + 1);
				const bodyBytes = shim.Buffer.from(body, 'base64');
				return bodyBytes.length ? signature.slice(0, dot + 1) + bodyBytes.toString('base64') : signature;
			}
			const bytes = shim.Buffer.from(signature, 'base64');
			return bytes.length === 64 ? bytes.toString('base64') : signature; // 64: P-256
		}

		// The soul a value links to, or false if it is not a link.
		function linkOf(value) {
			const link = Gun.valid(value);
			return typeof link === 'string' && link;
		}

		const AFTER_KEY = /[^A-Za-z0-9_-]/g;
		// The public key in a soul such as '~x.y/path' or 'a~P-384.x.y', or undefined: 'x.y' (P-256),
		// 'P-<bits>.x.y' (another curve) or '<Name>.<key>' (a raw key), see settings.ecc. A key that
		// is too long gives undefined, it is not cut short. SEA.opt.len, when set, limits the length
		// of any key.
		SEA.opt.pub = function (soul) {
			if (typeof soul !== 'string' || !soul) {
				return;
			}
			const tilde = soul.indexOf('~');
			if (tilde < 0 || tilde + 1 >= soul.length || soul[tilde + 1] === '@') {
				return; // no '~', or an alias ('~@...')
			}
			const cap = SEA.opt.len || 0;
			const length = soul.length;
			let index = tilde + 1;
			let limit = cap ? Math.min(length, index + cap) : length;
			const parts = [];
			let wanted = 2;
			let start = index;
			while (index <= limit) {
				const code = index < length ? soul.charCodeAt(index) : 0;
				const isKeyCharacter =
					(code >= 48 && code <= 57) ||
					(code >= 65 && code <= 90) ||
					(code >= 97 && code <= 122) ||
					code === 95 ||
					code === 45;
				if (isKeyCharacter) {
					if (index >= limit || (parts.length === 0 && index - start >= 48)) {
						return; // too long, or no dot where the first part must have ended
					}
					index++;
					continue;
				}
				if (index === start) {
					return; // an empty part
				}
				parts.push(soul.slice(start, index));
				if (parts.length === 1 && parts[0].length <= 32 && /^P-\d+$/.test(parts[0])) {
					wanted = 3;
					limit = Math.min(limit, tilde + 1 + 512);
				} else if (parts.length === 1 && parts[0].length >= 33) {
					limit = Math.min(limit, tilde + 1 + 128);
				}
				if (parts.length === wanted) {
					return parts.join('.');
				}
				if (code !== 46) {
					return; // the parts of a key are joined by '.'
				}
				start = ++index;
				if (!cap && parts.length === 1 && wanted === 2 && parts[0].length < 33) {
					// A raw key, which can be long (post-quantum keys are): find its end in one step.
					AFTER_KEY.lastIndex = start;
					const match = AFTER_KEY.exec(soul);
					const end = match ? match.index : length;
					return end > start ? parts[0] + '.' + soul.slice(start, end) : undefined;
				}
			}
		};
		// Turns a stored value back into the {m, s} form that SEA.sign and SEA.verify use. The
		// signed message holds soul, key, value and state, so a signature cannot be moved to
		// another place. `data` is a put message ({'#','.',':','>'}), or a value together with
		// `key`, `node` and `soul`. Unsigned data is given to callback unchanged.
		SEA.opt.pack = function (data, callback, key, node, soul) {
			let signedValue;
			let isPut;
			if (SEA.opt.check(data)) {
				return callback(data);
			}
			if (
				data &&
				typeof data === 'object' &&
				data['#'] &&
				data['.'] &&
				data['>'] !== undefined &&
				hasOwn.call(data, '#') &&
				hasOwn.call(data, '.') &&
				hasOwn.call(data, '>')
			) {
				signedValue = get(data, ':');
				isPut = 1;
			}
			JSON.parseAsync(isPut ? signedValue : data, (err, meta) => {
				const sig =
					meta &&
					typeof meta === 'object' &&
					meta[':'] !== undefined &&
					hasOwn.call(meta, ':') &&
					hasOwn.call(meta, '~')
						? meta['~']
						: undefined;
				if (!sig) {
					callback(data);
					return;
				}
				const packed = {
					m: {
						'#': soul || get(data, '#'),
						'.': key || get(data, '.'),
						':': meta[':'],
						'>': get(data, '>') || Gun.state.is(node, key)
					},
					s: sig
				};
				const envelope = envelopeOf(meta);
				if (envelope) {
					packed.w = envelope;
				}
				callback(packed);
			});
		};
		const seaOpt = SEA.opt;
		// Reverses pack: returns the plain value from a verified message, or undefined if the
		// message was signed for another soul, key or state. `node` is a put message or a node;
		// without one, the SEA.opt.fall_* values of the last fall_verify are used.
		// allowLegacy accepts values from before SEA.opt.shuffle_attack, which were signed without
		// soul, key and state.
		SEA.opt.unpack = function (data, key, node, allowLegacy) {
			let soul;
			let wrapped;
			if (data === undefined) {
				return;
			}
			if (data && typeof data === 'object' && (wrapped = data[':']) !== undefined && hasOwn.call(data, ':')) {
				return wrapped;
			}
			if (
				node &&
				typeof node === 'object' &&
				node['#'] &&
				node['.'] &&
				node['>'] !== undefined &&
				node[':'] !== undefined &&
				hasOwn.call(node, '#') &&
				hasOwn.call(node, '.') &&
				hasOwn.call(node, '>') &&
				hasOwn.call(node, ':')
			) {
				soul = node['#'];
				const putKey = node['.'];
				const putState = node['>'];
				const raw = node[':'];
				if (data === raw) {
					return data;
				}
				if (!SEA.opt.check(raw)) {
					return data;
				}
				if (
					Array.isArray(data) &&
					data.length === 4 &&
					soul === data[0] &&
					putKey === data[1] &&
					floor(putState) === floor(data[3])
				) {
					return data[2];
				}
				if (
					putState < SEA.opt.shuffle_attack &&
					(allowLegacy || (SEA.opt.legacy && hasOwn.call(SEA.opt, 'legacy')))
				) {
					return data;
				}
				return;
			}
			key = key || seaOpt.fall_key;
			if (!node && seaOpt.fall_val) {
				node = Object.create(null);
				node[key] = seaOpt.fall_val;
			}
			if (!key || !node) {
				return;
			}
			if (data === node[key]) {
				return data;
			}
			if (!SEA.opt.check(node[key])) {
				return data;
			}
			soul = (node && node._ && node._['#']) || seaOpt.fall_soul;
			const state = Gun.state.is(node, key) || seaOpt.fall_state;
			if (
				Array.isArray(data) &&
				data.length === 4 &&
				soul === data[0] &&
				key === data[1] &&
				floor(state) === floor(data[3])
			) {
				return data[2];
			}
			if (
				state < SEA.opt.shuffle_attack &&
				(allowLegacy || (SEA.opt.legacy && hasOwn.call(SEA.opt, 'legacy')))
			) {
				return data;
			}
		};
		SEA.opt.shuffle_attack = 1546329600000; // Jan 1, 2019
		const floor = Math.floor; // states can lose their decimals, so only their whole part is compared

		const certKeys = Object.assign(Object.create(null), { c: 1, e: 1, r: 1, w: 1, rb: 1, wb: 1 });
		const lexKeys = Object.assign(Object.create(null), {
			'+': 1,
			'#': 1,
			'.': 1,
			'=': 1,
			'*': 1,
			'>': 1,
			'<': 1
		});
		const subLexKeys = Object.assign(Object.create(null), { '=': 1, '*': 1, '>': 1, '<': 1 });
		const objectToString = Object.prototype.toString;
		// True if `object` is a plain object with no other keys than those in `allowed`.
		function onlyKeys(object, allowed) {
			if (!object || typeof object !== 'object' || objectToString.call(object) !== '[object Object]') {
				return false;
			}
			for (const key in object) {
				if (hasOwn.call(object, key) && !allowed[key]) {
					return false;
				}
			}
			return true;
		}
		// Refuses certificates with unknown fields, in the data and in the matching policy.
		function isCertShape(data, lex) {
			if (!onlyKeys(data, certKeys)) {
				return false;
			}
			if (typeof lex === 'string') {
				return true;
			}
			if (!onlyKeys(lex, lexKeys)) {
				return false;
			}
			const soulPattern = get(lex, '#');
			const keyPattern = get(lex, '.');
			if (
				soulPattern !== undefined &&
				typeof soulPattern !== 'string' &&
				!onlyKeys(soulPattern, subLexKeys)
			) {
				return false;
			}
			if (keyPattern !== undefined && typeof keyPattern !== 'string' && !onlyKeys(keyPattern, subLexKeys)) {
				return false;
			}
			return true;
		}
		// Checks the write block list of a certificate: `writeBlock` is a path in the graph of `pub`, a soul,
		// or {'#': soul}. Calls done() if `certificant` is not on it, otherwise done(reason).
		// Deprecated: refuses when the list cannot be loaded in time, and does at most 64 lookups at once.
		function checkBlockList(root, pub, writeBlock, certificant, done) {
			const isPath = typeof writeBlock === 'string' && writeBlock.slice(0, 1) !== '~';
			const target = typeof writeBlock === 'string' ? writeBlock : get(writeBlock, '#');
			if (typeof target !== 'string') {
				return done('Certificate invalid.');
			}
			if (SEA.opt.wb === false) {
				return done('Write blocklist (wb) deprecated.');
			}
			const blocked = `Certificant ${certificant} blocked.`;
			const list = blockListInGraph(root.graph, pub, target, isPath);
			const entry = list && get(list, certificant);
			if (isBlocked(entry)) {
				return done(blocked);
			}
			if (
				entry !== undefined ||
				(list && absentEntries.has(list) && absentEntries.get(list).has(certificant))
			) {
				return done();
			}
			if (pendingBlockLookups >= 64) {
				return done('Write blocklist (wb) busy or deprecated.');
			}
			pendingBlockLookups++;
			let settled = false;
			// Whichever of the timeout and once() comes first decides. For an entry that does not exist that is
			// usually the timeout, so an entry that did not arrive counts as absent when the list is there.
			const finish = function () {
				if (settled) {
					return;
				}
				settled = true;
				clearTimeout(timer);
				pendingBlockLookups--;
				const list = blockListInGraph(root.graph, pub, target, isPath);
				const entry = list && get(list, certificant);
				if (isBlocked(entry)) {
					return done(blocked);
				}
				if (!list) {
					return done('Write blocklist (wb) unavailable or deprecated.');
				}
				if (entry === undefined) {
					// Do not ask again: from now on, a change of the list arrives in memory.
					absentEntries.set(list, (absentEntries.get(list) || new Set()).add(certificant));
				}
				done();
			};
			const timer = setTimeout(finish, 99);
			if (timer.unref) {
				timer.unref();
			}
			const root$ = root.$.back(-1);
			const listChain = isPath ? root$.get('~' + pub).get(target) : root$.get(target);
			// A list in memory can be incomplete, when only some of its entries were asked for. Then ask for
			// this entry; otherwise load the whole list.
			(list ? listChain.get(certificant) : listChain).once(finish, { wait: 40 });
		}
		let pendingBlockLookups = 0;
		// Block list node -> Set of the public keys that were looked up and are not on it.
		const absentEntries = new WeakMap();
		function isBlocked(entry) {
			entry = unpackGraphVal(entry);
			return entry === 1 || entry === true;
		}
		// The node of a block list, if it is in memory. A path can be a link to a node elsewhere.
		function blockListInGraph(graph, pub, target, isPath) {
			let soul = target;
			if (isPath) {
				soul = linkOf(unpackGraphVal(get(get(graph, '~' + pub), target))) || '~' + pub + '/' + target;
			}
			const node = get(graph, soul);
			return node && typeof node === 'object' && get(get(node, '_'), '#') ? node : undefined;
		}
		// The plain value of a signed value ('{":":value,"~":signature}') from the graph.
		function unpackGraphVal(value) {
			if (typeof value === 'string' && value[0] === '{') {
				try {
					const parsed = JSON.parse(value);
					if (parsed && typeof parsed === 'object' && hasOwn.call(parsed, ':')) {
						return parsed[':'];
					}
				} catch (error) {
					// Plain text that starts with '{'.
				}
			}
			return value;
		}
	})(USE, './index');

	USE((module) => {
		// Moves an account from a P-256 key to a stronger one (P-384 unless SEA.opt.curve says otherwise).
		// This module is upstream's (amark/gun, January 2027), kept close to its text so that both stay
		// alike. How it works:
		// - When the owner of a P-256 account logs in with alias and password, SEA.opt.auto makes a new
		//   account with the same alias and password, and writes `rot` on the old account: the public
		//   key of the new one, signed with the old key. The firewall (./index) only takes a `rot` from
		//   the owner, and only a key that is not P-256 and not weaker.
		// - The new account keeps the old pairs, encrypted with its private keys (`p256`).
		// - SEA.opt.move copies what the old account holds to the new one, in the background, signed
		//   with the new key. `seal` on the new account lists what was copied.
		// - once() and on() of data below a P-256 account also look below the account that `rot` names,
		//   and put() of the owner writes there.
		// - SEA.opt.p256_attack: the date from which the owner's reads no longer fall back to the old
		//   account (1 January 2029).
		// To keep P-256 accounts as they are: `SEA.opt.auto = null` before anyone logs in.
		var User = USE('./user'),
			SEA = User.SEA,
			Gun = User.GUN,
			S = USE('./settings'),
			get = USE('./shim').get,
			u;
		var has = Object.prototype.hasOwnProperty;
		var SYS = Object.assign(Object.create(null), {
			_: 1,
			pub: 1,
			epub: 1,
			kpub: 1,
			alias: 1,
			auth: 1,
			rot: 1,
			seal: 1
		});
		var valid = Gun.valid,
			link = function (d, l) {
				return 'string' == typeof (l = valid(d)) && l;
			};
		// Global cutoff timestamp (< T) for legacy P-256 owner-session healing (explicitly allowed to bypass naming rules here, matching SEA.opt.shuffle_attack)
		if (u === SEA.opt.p256_attack) {
			SEA.opt.p256_attack = Date.UTC(2029, 0, 1);
		}
		// Optional migration traversal bounds e.g. {max: N, deep: D} (0 = unlimited by default; explicitly allowed to bypass naming rules here)
		SEA.opt.p256_prune = SEA.opt.p256_prune || 0;

		function yp(txt) {
			return new Promise(function (ok) {
				JSON.parseAsync(txt, function (e, d) {
					ok(e ? u : d);
				});
			});
		}
		function ys(obj) {
			return new Promise(function (ok) {
				JSON.stringifyAsync(obj, function (e, s) {
					ok(e ? u : s);
				});
			});
		}

		// O(1) zero-alloc P-256 check: untagged x.y has 1 dot at index >= 33 (safe even if P-256 x starts with 'P-')
		SEA.opt.old = function (pub) {
			if ('string' !== typeof pub || pub.length > 128 || (SEA.opt.len && pub.length > SEA.opt.len)) {
				return false;
			}
			var i = pub.indexOf('.');
			return i >= 33 && pub.length > i + 1 && 0 > pub.indexOf('.', i + 1);
		};
		function up(pub) {
			var c = S.ecc(pub);
			return !!(c && 'P-256' !== c.id);
		}
		SEA.opt.rot = async function (val, from) {
			if ('string' !== typeof val || !val || val === from || (SEA.opt.len && val.length > SEA.opt.len)) {
				return false;
			}
			var vc = S.ecc(val),
				fc = S.ecc(from);
			if (!vc || 'P-256' === vc.id) {
				return false;
			}
			if (fc && fc.crv && vc.crv && (vc.bits || 256) < (fc.bits || 256)) {
				return false;
			} // reject same-family EC curve downgrade (zero hardcoded table)
			try {
				if (!vc.raw && S.native && S.native !== S.sub(vc)) {
					await S.native.importKey('jwk', S.jwk(val, null, vc), vc.imp, false, ['verify']);
				}
				return !!(await S.vkey(val, vc));
			} catch (e) {
				return false;
			}
		};

		// Async YSON unpack for signed envelopes (zero sync JSON.parse in ./rot, <9ms turn-safe)
		async function opena(raw) {
			if ('string' !== typeof raw) {
				return raw;
			}
			var s = 'SEA{' === raw.slice(0, 4) ? raw.slice(3) : raw;
			if (123 !== s.charCodeAt(0)) {
				return raw;
			}
			var j = await yp(s);
			if (j && 'object' === typeof j && has.call(j, ':')) {
				return j[':'];
			}
			return raw;
		}

		// Zero-alloc root soul peek for O(1) fast bail-out on non-user / non-P-256 chains
		function peek(gun) {
			var at = gun && gun._,
				r = at && at.root;
			if (!r) {
				return;
			}
			while (at && at.back && at !== r) {
				if (at.soul) {
					return at.soul;
				}
				if (at.get && 126 === at.get.charCodeAt(0) && at.back === r) {
					return at.get;
				}
				at = at.back;
			}
		}

		// O(depth) chain walk (only called after peek() confirms a user soul that needs mirroring)
		function walk(gun) {
			var at = gun && gun._,
				root = gun && gun.back(-1),
				soul,
				keys = [];
			if (!at || !root) {
				return;
			}
			while (at && at.back && at !== root._) {
				if (at.soul) {
					soul = at.soul;
					break;
				}
				if (at.get) {
					if (126 === at.get.charCodeAt(0) && (!at.back || at.back === root._)) {
						soul = at.get;
						break;
					}
					keys.unshift(at.get);
				}
				at = at.back;
			}
			if (!soul || 126 !== soul.charCodeAt(0)) {
				return;
			}
			return { root: root, soul: soul, keys: keys };
		}

		function hop(root, soul, pub, to, keys) {
			var g = root.get('~' + to + soul.slice(1 + pub.length));
			for (var i = 0; i < keys.length; i++) {
				g = g.get(keys[i]);
			} // O(depth) to mirror subpath on ~<rot>
			return g;
		}

		function find(root, pub, cb, wait) {
			var map = root._.graph,
				key = '~' + pub,
				node = map && has.call(map, key) ? map[key] : u;
			if (node && has.call(node, 'rot')) {
				opena(node.rot).then(function (r) {
					cb(up(r) ? r : u);
				});
				return;
			}
			var done, t;
			function fin(r) {
				if (done) {
					return;
				}
				done = 1;
				if (t) {
					clearTimeout(t);
				}
				cb(up(r) ? r : u);
			}
			once.call(root.get(key).get('rot'), fin);
			t = setTimeout(function () {
				fin(u);
			}, wait || 150);
		}

		// O(1) check: if ~<pub>/seal.<op> exists, its privNew-signed HAM state timestamp must also be < SEA.opt.p256_attack
		function due(root, pub, op) {
			var map = root._.graph,
				sn = map && has.call(map, '~' + pub + '/seal') ? map['~' + pub + '/seal'] : u;
			var st = sn && sn._ && sn._['>'] && has.call(sn._['>'], op) ? sn._['>'][op] : 0;
			return !st || st < SEA.opt.p256_attack;
		}

		// Owner-session-only < T healing: if logged-in owner misses a key on ~<pubNew>, migrate it and return the newly migrated data
		function heal(gun, t, pub, opt, cb) {
			var usr = t.root._.user,
				sea = usr && usr._ && usr._.sea,
				p256 = sea && sea.p256;
			if (!p256 || !p256.length || !usr.is || usr.is.pub !== pub || Date.now() >= SEA.opt.p256_attack) {
				return once.call(gun, cb, opt);
			}
			if (1 === t.keys.length && SYS[t.keys[0]] && t.soul === '~' + pub) {
				return once.call(gun, cb, opt);
			}
			once.call(
				gun,
				function (v, k) {
					if (u !== v) {
						return cb.call(gun, v, k);
					} // present (including null) -> never fall back!
					var idx = 0;
					(function next() {
						if (idx >= p256.length) {
							return cb.call(gun, u, k);
						}
						var leg = p256[idx++];
						if (!leg || !leg.pub || !due(t.root, pub, leg.pub)) {
							return next();
						}
						var hd, ht;
						function gotOld(ov, ok) {
							if (hd) {
								return;
							}
							hd = 1;
							if (ht) {
								clearTimeout(ht);
							}
							if (u === ov) {
								return next();
							}
							SEA.opt.move(t.root, leg, sea, { force: 1 }).then(function () {
								once.call(
									gun,
									function (nv, nk) {
										cb.call(gun, u !== nv ? nv : ov, u !== nv ? nk : ok);
									},
									opt
								);
							});
						}
						once.call(hop(t.root, t.soul, pub, leg.pub, t.keys), gotOld, opt);
						ht = setTimeout(
							function () {
								gotOld(u);
							},
							(opt && opt.wait) || 200
						);
					})();
				},
				opt
			);
			return gun;
		}

		// R3: Parallel read lookup on ~<pub256> (INV6 + INV8; zero-alloc fast bail; adds no crypto of its own: signed data is still verified once by SEA.check when it arrives, reads of already-verified local graph do not re-verify)
		var once = Gun.chain.once,
			on = Gun.chain.on,
			put = Gun.chain.put;
		Gun.chain.once = function (cb, opt) {
			if ('function' !== typeof cb) {
				return once.call(this, cb, opt);
			}
			var gun = this,
				s = peek(gun);
			if (!s || 126 !== s.charCodeAt(0) || 64 === s.charCodeAt(1)) {
				return once.call(gun, cb, opt);
			}
			var d = s.slice(0, 48).indexOf('.');
			if (0 > d) {
				return once.call(gun, cb, opt);
			} // O(1) bail on no-dot/huge-tag '~' souls
			if (34 > d) {
				// Non-P-256 account: INV8 strict for all external reads; only logged-in owner < T may heal misses via ek.p256
				var r0 = gun._.root,
					u0 = r0 && r0.user,
					sea0 = u0 && u0._ && u0._.sea;
				if (!sea0 || !sea0.p256 || !u0.is || Date.now() >= SEA.opt.p256_attack) {
					return once.call(gun, cb, opt);
				}
				var t0 = walk(gun),
					p0 = t0 && SEA.opt.pub(t0.soul);
				if (p0 && u0.is.pub === p0) {
					return heal(gun, t0, p0, opt, cb);
				}
				return once.call(gun, cb, opt);
			}
			var t = walk(gun),
				pub = t && SEA.opt.pub(t.soul);
			if (!pub || !SEA.opt.old(pub)) {
				return once.call(gun, cb, opt);
			} // INV8: O(1) bail for non-P-256
			if (1 === t.keys.length && SYS[t.keys[0]] && t.soul === '~' + pub) {
				return once.call(gun, cb, opt);
			}
			var done, a, av, ak, b, bv, bk, rd, rot;
			function end() {
				if (done) {
					return;
				}
				if (b && u !== bv) {
					done = 1;
					return cb.call(gun, bv, bk);
				}
				if (rd && (!rot || b) && a) {
					done = 1;
					return cb.call(gun, av, ak);
				}
			}
			once.call(
				gun,
				function (v, k) {
					a = 1;
					av = v;
					ak = k;
					end();
				},
				opt
			);
			find(
				t.root,
				pub,
				function (r) {
					rd = 1;
					rot = r;
					if (r) {
						var ht;
						function gotB(v, k) {
							if (b) {
								return;
							}
							b = 1;
							bv = v;
							bk = k;
							if (ht) {
								clearTimeout(ht);
							}
							end();
						}
						once.call(hop(t.root, t.soul, pub, r, t.keys), gotB, opt);
						ht = setTimeout(
							function () {
								gotB(u);
							},
							(opt && opt.wait) || 200
						);
					} else {
						end();
					}
				},
				(opt && opt.wait) || 150
			);
			return gun;
		};

		// Owner-session-only < T healing for live .on() subscriptions
		function healOn(gun, t, pub, tag, arg, eas, as) {
			var usr = t.root._.user,
				sea = usr && usr._ && usr._.sea,
				p256 = sea && sea.p256;
			if (!p256 || !p256.length || !usr.is || usr.is.pub !== pub || Date.now() >= SEA.opt.p256_attack) {
				return on.call(gun, tag, arg, eas, as);
			}
			if (1 === t.keys.length && SYS[t.keys[0]] && t.soul === '~' + pub) {
				return on.call(gun, tag, arg, eas, as);
			}
			var got = false,
				ret = on.call(
					gun,
					function (v, k, m, e) {
						if (u !== v) {
							got = true;
						}
						tag.call(this, v, k, m, e);
					},
					arg,
					eas,
					as
				);
			setTimeout(function () {
				if (got || Date.now() >= SEA.opt.p256_attack) {
					return;
				}
				p256.forEach(function (leg) {
					if (!leg || !leg.pub || !due(t.root, pub, leg.pub)) {
						return;
					}
					var done, tm;
					function hit(ov) {
						if (done) {
							return;
						}
						done = 1;
						if (tm) {
							clearTimeout(tm);
						}
						if (u !== ov && !got) {
							SEA.opt.move(t.root, leg, sea, { force: 1 });
						}
					}
					once.call(hop(t.root, t.soul, pub, leg.pub, t.keys), hit);
					tm = setTimeout(function () {
						hit(u);
					}, 200);
				});
			}, 60);
			return ret;
		}

		Gun.chain.on = function (tag, arg, eas, as) {
			if ('function' !== typeof tag) {
				return on.call(this, tag, arg, eas, as);
			}
			var gun = this,
				s = peek(gun);
			if (!s || 126 !== s.charCodeAt(0) || 64 === s.charCodeAt(1)) {
				return on.call(gun, tag, arg, eas, as);
			}
			var d = s.slice(0, 48).indexOf('.');
			if (0 > d) {
				return on.call(gun, tag, arg, eas, as);
			} // O(1) bail on no-dot/huge-tag '~' souls
			if (34 > d) {
				var r0 = gun._.root,
					u0 = r0 && r0.user,
					sea0 = u0 && u0._ && u0._.sea;
				if (!sea0 || !sea0.p256 || !u0.is || Date.now() >= SEA.opt.p256_attack) {
					return on.call(gun, tag, arg, eas, as);
				}
				var t0 = walk(gun),
					p0 = t0 && SEA.opt.pub(t0.soul);
				if (p0 && u0.is.pub === p0) {
					return healOn(gun, t0, p0, tag, arg, eas, as);
				}
				return on.call(gun, tag, arg, eas, as);
			}
			var t = walk(gun),
				pub = t && SEA.opt.pub(t.soul);
			if (!pub || !SEA.opt.old(pub)) {
				return on.call(gun, tag, arg, eas, as);
			}
			if (1 === t.keys.length && SYS[t.keys[0]] && t.soul === '~' + pub) {
				return on.call(gun, tag, arg, eas, as);
			}
			var won = false;
			find(t.root, pub, function (rot) {
				if (!rot) {
					return;
				}
				on.call(
					hop(t.root, t.soul, pub, rot, t.keys),
					function (v, k, m, e) {
						if (u !== v) {
							won = true;
							tag.call(this, v, k, m, e);
						}
					},
					arg,
					eas,
					as
				);
			});
			return on.call(
				gun,
				function (v, k, m, e) {
					if (!won) {
						tag.call(this, v, k, m, e);
					}
				},
				arg,
				eas,
				as
			);
		};

		// INV5: O(1) zero-allocation bail unless logged-in user holds ek.p256; redirects owned P-256 writes to ~<pubNew>
		Gun.chain.put = function (data, cb, as) {
			var gun = this,
				root = gun && gun.back(-1),
				usr = root && root._ && root._.user;
			var sea = usr && usr._ && usr._.sea,
				p256 = sea && sea.p256;
			if (!p256 || !p256.length || !usr.is || !usr.is.pub) {
				return put.call(gun, data, cb, as);
			} // O(1) fast path
			var s = peek(gun);
			if (!s || 126 !== s.charCodeAt(0) || 64 === s.charCodeAt(1) || 34 > s.slice(0, 48).indexOf('.')) {
				return put.call(gun, data, cb, as);
			}
			var t = walk(gun),
				pub = t && SEA.opt.pub(t.soul);
			if (pub && SEA.opt.old(pub) && !(1 === t.keys.length && 'rot' === t.keys[0] && t.soul === '~' + pub)) {
				if (
					p256.some(function (x) {
						return x && x.pub === pub;
					})
				) {
					// O(k) for tiny k legacy keys (typically 1)
					return put.call(hop(t.root, t.soul, pub, usr.is.pub, t.keys), data, cb, as);
				}
			}
			return put.call(gun, data, cb, as);
		};

		// Null-prototype + async YSON signed write helper (never mutates user._.sea, never blocks >9ms)
		async function save(root, soul, key, val, pair) {
			if ('__proto__' === key || '__proto__' === soul) {
				return;
			}
			var st = Gun.state();
			var sg = await SEA.sign({ '#': soul, '.': key, ':': val, '>': st }, pair, null, { raw: 1 });
			if (!sg || !sg.s) {
				return;
			}
			var enc = await ys({ ':': val, '~': sg.s });
			if (!enc) {
				return;
			}
			var msg = Object.create(null),
				nd = Object.create(null),
				gt = Object.create(null),
				meta = Object.create(null);
			gt[key] = st;
			meta['#'] = soul;
			meta['>'] = gt;
			nd._ = meta;
			nd[key] = enc;
			msg[soul] = nd;
			root.on('in', { '#': String.random(9), put: msg });
		}

		// R5: Lazy, low-priority, bottom-up, chunked idempotent background traversal (clean .seal; opt-in SEA.opt.p256_prune caps)
		SEA.opt.move = function (root, was, now, opt) {
			if (!root || !was || !now || !was.pub || !now.pub) {
				return Promise.resolve();
			}
			opt = opt || {};
			var pr = SEA.opt.p256_prune || 0;
			var op = was.pub,
				np = now.pub,
				pre = '~' + op,
				dst = '~' + np,
				seal = dst + '/seal';
			var map = root._.graph || (root._.graph = Object.create(null));
			var max = opt.max || (pr && pr.max) || 0,
				deep = opt.deep || (pr && pr.deep) || 0,
				chunk = opt.chunk || 16,
				count = 0;
			var seen = Object.create(null);

			async function copy(src, to, d) {
				var st = seen[src];
				if (1 === st || 2 === st) {
					return true;
				} // 1 = active cycle back-edge, 2 = completed
				if (3 === st || (deep && d > deep) || (max && count >= max)) {
					seen[src] = 3;
					return false;
				} // 3 = failed/capped (never link as cycle!)
				seen[src] = 1;
				count++;
				var top = src === pre;
				if (top && was.priv) {
					var pn = has.call(map, pre) ? map[pre] : u;
					var cur = pn && has.call(pn, 'rot') ? await opena(pn.rot) : u;
					if (!up(cur)) {
						await save(root, pre, 'rot', np, was);
					}
				}
				// Clean fast-exit on future logins if .seal[op] exists and every listed top-level field is already on ~<dst>
				if (top && !opt.force) {
					var sn0 = has.call(map, seal) ? map[seal] : u,
						dn0 = has.call(map, dst) ? map[dst] : u;
					if (sn0 && has.call(sn0, op) && dn0) {
						var fl = await yp(await opena(sn0[op]));
						if (
							Array.isArray(fl) &&
							fl.every(function (k) {
								return has.call(dn0, k) && u !== dn0[k];
							})
						) {
							seen[src] = 2;
							return true;
						}
					}
				}
				var a = has.call(map, src) ? map[src] : u;
				if (!a) {
					await new Promise(function (ok) {
						var done;
						once.call(root.get(src), function () {
							if (!done) {
								done = 1;
								ok();
							}
						});
						setTimeout(function () {
							if (!done) {
								done = 1;
								ok();
							}
						}, 120);
					});
					a = has.call(map, src) ? map[src] : u;
					if (!a) {
						seen[src] = 3;
						return false;
					}
				}
				var b = has.call(map, to) ? map[to] : u,
					keys = Object.keys(a),
					have = Object.create(null);
				for (var j = 0; j < keys.length; j++) {
					have[keys[j]] = 1;
				} // O(N) once to keep seal merge O(1) per key
				if (top && false !== opt.seal) {
					var list = keys
						.filter(function (k) {
							return !SYS[k];
						})
						.sort();
					var sn = has.call(map, seal) ? map[seal] : u;
					if (!sn || !has.call(sn, op)) {
						var raw = await ys(list);
						if (raw) {
							await save(root, dst, 'seal', { '#': seal }, now);
							await save(root, seal, op, raw, now);
						}
					} else {
						var prev = await yp(await opena(sn[op]));
						if (Array.isArray(prev)) {
							for (var m = 0; m < prev.length; m++) {
								// O(M) via null-proto set (never O(N^2))
								var pk = prev[m];
								if ('string' === typeof pk && !have[pk]) {
									have[pk] = 1;
									keys.push(pk);
								}
							}
						}
					}
				}
				// Bottom-up chunked copy: shallow children finish BEFORE parent link points to upgraded soul
				for (var i = 0; i < keys.length; i++) {
					if (i && 0 === i % chunk) {
						await new Promise(function (ok) {
							setTimeout.turn(ok);
						});
					}
					var k = keys[i];
					if ('_' === k || (top && SYS[k]) || !has.call(a, k)) {
						continue;
					}
					b = has.call(map, to) ? map[to] : u;
					if (b && has.call(b, k) && u !== b[k]) {
						continue;
					} // never clobber existing value or null
					var v = await opena(a[k]);
					if (u === v) {
						continue;
					}
					var lk = link(v);
					if (lk) {
						if (lk === pre || 0 === lk.indexOf(pre + '/')) {
							var nxt = dst + lk.slice(pre.length);
							var cs = seen[lk];
							if (1 === cs || 2 === cs) {
								await save(root, to, k, { '#': nxt }, now); // active cycle back-edge or already completed
							} else if (3 !== cs) {
								await new Promise(function (ok) {
									setTimeout.turn(ok);
								});
								var ok = await copy(lk, nxt, d + 1); // bottom-up: copy children FIRST
								if (ok) {
									await save(root, to, k, { '#': nxt }, now);
								} // only link parent after child finishes!
							}
						} else {
							await save(root, to, k, { '#': lk }, now);
						}
					} else {
						await save(root, to, k, v, now);
					}
				}
				seen[src] = 2;
				return true;
			}

			return new Promise(function (ok) {
				setTimeout.turn(function () {
					copy(pre, dst, 0).then(ok, ok);
				});
			});
		};

		// R4: S1_MIGRATE reusing user.create(alias, pass, cb, {already: 1, p256: carry, check: false})
		SEA.opt.auto = async function (gun, root, alias, pass, was, data, opt, cb) {
			// S1c_CONCURRENT_RACE: if ~<oldPub>.rot already points to a valid upgraded account decryptable with pass, adopt it
			try {
				var map = root._.graph,
					src = '~' + was.pub,
					old = map && has.call(map, src) ? map[src] : u;
				var rot = old && has.call(old, 'rot') ? await opena(old.rot) : u;
				if (up(rot) && rot !== was.pub) {
					var dst = '~' + rot,
						got = has.call(map, dst) ? map[dst] : u;
					if (!got || !got.auth || !got.epub) {
						await new Promise(function (ok) {
							var done, ev;
							on.call(root.get(dst), function (v, k, m, e) {
								ev = e;
								var cur = has.call(map, dst) ? map[dst] : u;
								if (!done && cur && cur.auth && cur.epub) {
									done = 1;
									ev && ev.off && ev.off();
									ok();
								}
							});
							setTimeout(function () {
								if (!done) {
									done = 1;
									ev && ev.off && ev.off();
									ok();
								}
							}, 350);
						});
						got = has.call(map, dst) ? map[dst] : u;
					}
					if (got && got.auth && (await opena(got.pub)) === rot && got.epub) {
						var ra = await yp(await opena(got.auth));
						if (ra && ra.ek && ra.s) {
							var rp = await SEA.work(pass, ra.s),
								ek = await SEA.decrypt(ra.ek, rp);
							if (ek && ek.priv && ek.epriv) {
								var own = { pub: rot, epub: await opena(got.epub), priv: ek.priv, epriv: ek.epriv };
								if (got.kpub) {
									own.kpub = await opena(got.kpub);
								}
								if (ek.kpriv) {
									own.kpriv = ek.kpriv;
								}
								if (ek.p256 && ek.p256.length) {
									own.p256 = ek.p256;
								}
								var usr = root._.user,
									upt = usr._ && usr._.opt,
									at = (usr._ = root.get(dst)._);
								at.opt = upt;
								at.sea = own;
								at.old = was.pub;
								usr.is = { pub: own.pub, epub: own.epub, alias: alias };
								if (own.kpub) {
									usr.is.kpub = own.kpub;
								}
								SEA.opt.move(root, was, own);
								if (SEA.window && (gun.back('user')._.opt || opt).remember) {
									try {
										var sS = SEA.window.sessionStorage;
										sS.recall = true;
										sS.pair = JSON.stringify(own);
									} catch (e) {}
								}
								cb(at);
								try {
									if (root._.tag.auth) {
										root._.on('auth', at);
									} else {
										setTimeout(function () {
											root._.on('auth', at);
										}, 1);
									}
								} catch (e) {
									Gun.log("Your 'auth' callback crashed with:", e);
								}
								return;
							}
						}
					}
				}
			} catch (e) {}
			var carry = (was.p256 && was.p256.length ? was.p256.slice() : []).concat([was]);
			gun.create(
				alias,
				pass,
				async function (ack) {
					if (!ack || ack.err) {
						return cb(ack || { err: 'Migration create failed.' });
					}
					var usr = root._.user,
						now = usr && usr._ && usr._.sea;
					if (!now || !now.pub) {
						return cb({ err: 'Migration key missing.' });
					}
					var upt = usr._ && usr._.opt,
						at = (usr._ = root.get('~' + now.pub)._);
					at.opt = upt;
					at.sea = now;
					at.old = was.pub;
					usr.is = { pub: now.pub, epub: now.epub, alias: alias };
					if (get(now, 'kpub')) {
						usr.is.kpub = get(now, 'kpub');
					}
					await save(root, '~' + was.pub, 'rot', now.pub, was);
					SEA.opt.move(root, was, now);
					if (SEA.window && (gun.back('user')._.opt || opt).remember) {
						try {
							var sS = SEA.window.sessionStorage;
							sS.recall = true;
							sS.pair = JSON.stringify(now);
						} catch (e) {}
					}
					cb(at);
					try {
						if (root._.tag.auth) {
							root._.on('auth', at);
						} else {
							setTimeout(function () {
								root._.on('auth', at);
							}, 1);
						}
					} catch (e) {
						Gun.log("Your 'auth' callback crashed with:", e);
					}
				},
				{ already: 1, p256: carry, check: false }
			);
		};
	})(USE, './rot');

	USE((module) => {
		// Post-quantum hybrid encryption for SEA.
		//
		// NOT a data structure / priority queue: "pq" = post-quantum. It adds
		// ML-KEM-768 key encapsulation (optionally combined with SEA's existing
		// ECDH P-256 secret) to SEA.encrypt / SEA.decrypt / SEA.secret. The AES-256-
		// GCM key is SHA-256(JSON [curve, ecdhSecret, mlkemShared, kct, epub,
		// salt]); the curve name, KEM ciphertext and sender epub are also bound as
		// AES-GCM additional data so they cannot be swapped.
		//
		// Loading: part of sea.js since January 2027 (it was the plugin lib/pq.js, which now only gives
		// SEA.pq back). If SEA.pq exists already, that one is kept.
		//
		// How SEA reaches this code (the hooks are checked inside sea.js /
		// sea/*.js; they only fire once this module has attached them):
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
		// There are no post-quantum signatures here: SEA.verify refuses a signed message that has a `c`
		// ("Unsupported SEA curve") as long as no plugin defines SEA.pq.verify.
		// Errors in pq.encrypt/decrypt follow SEA convention: logged, stored in
		// SEA.err, rethrown only if SEA.throw, else callback() / return undefined.
		let customProvider;
		let hasOwn;
		let encoder;
		let nodeCrypto;
		const SEA = USE('./sea');
		const shim = USE('./shim');
		if (!SEA || SEA.pq) {
			module.exports = SEA && SEA.pq;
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
			(SEA.window && SEA.window.crypto && SEA.window.crypto.subtle) ||
			shim.subtle;

		encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : new shim.TextEncoder();
		const decoder =
			typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : new shim.TextDecoder('utf-8');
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
						const pubKey = await subtle.importKey(
							'spki',
							fromBase64Url(kpub),
							{ name: 'ML-KEM-768' },
							false,
							['encapsulateBits']
						);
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
		SEA.secret.pq = async function (key, pair, callback) {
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
		module.exports = pq;
	})(USE, './pq');
})();
