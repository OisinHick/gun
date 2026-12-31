// gun/lib/webauthn.js: sign and verify SEA data with a WebAuthn passkey (hardware or
// platform authenticator), so a user can write to their own GUN graph without a stored
// SEA keypair or password.
//
// Opt-in: require('gun/lib/webauthn') after gun + sea. It adds SEA.webauthn and wraps
// SEA.verify so passkey signatures verify like any SEA signature. Core sea.js is untouched.
//
// WebAuthn uses ECDSA P-256 (COSE alg -7), which matches SEA's default P-256 curve, so a
// passkey public key maps directly to a SEA public key ("x.y" in base64url).
//
// API (browser, needs navigator.credentials):
//   const id = await SEA.webauthn.register({ name, displayName, rp })  -> { pub, credentialId }
//   const sig = await SEA.webauthn.sign(data, { credentialId })        -> 'SEA{"m":..,"s":..,"w":..}'
//   const msg = await SEA.verify(sig, pub)                             -> data, or undefined
//
// A WebAuthn-signed SEA signature is the normal { m, s } plus a `w` envelope:
//   w.a  base64url(authenticatorData)
//   w.c  base64url(clientDataJSON)      (clientData.challenge binds the signature to `m`)
// `s` is the ECDSA signature as raw r||s (converted from the authenticator's DER, low-S).
//
// Security notes:
//  - verify REQUIRES canonical low-S signatures (hardware authenticators do not always emit them).
//  - verify binds the signature to `m`: clientData.challenge must equal
//    base64url(SHA-256(stringify(m))), and clientData.type must be "webauthn.get".
;(function () {
	var isW = typeof window !== 'undefined';
	var Gun = isW ? window.Gun : require('../gun');
	var SEA = Gun.SEA || (isW ? window.SEA : require('../sea'));
	if (!SEA) {
		throw new Error('lib/webauthn: load gun + sea first.');
	}

	// WebCrypto: global in modern browsers and Node >= 18.
	var subtle =
		(typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) ||
		(function () {
			try {
				return require('crypto').webcrypto.subtle;
			} catch (e) {
				return null;
			}
		})();
	if (!subtle) {
		throw new Error('lib/webauthn: WebCrypto (crypto.subtle) is required.');
	}

	// P-256 group order n, and n/2 for the low-S (canonical) check.
	var N = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551');
	var HALF_N = N >> 1n;

	// --- byte helpers (work in both Node and the browser) ---
	function toBytes(x) {
		if (x instanceof Uint8Array) return x;
		if (x instanceof ArrayBuffer) return new Uint8Array(x);
		if (typeof Buffer !== 'undefined' && Buffer.isBuffer(x)) return new Uint8Array(x);
		return new Uint8Array(x);
	}
	function b64urlEncode(bytes) {
		bytes = toBytes(bytes);
		var bin = '';
		for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
		var b64 = typeof btoa !== 'undefined' ? btoa(bin) : Buffer.from(bytes).toString('base64');
		return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}
	function b64urlDecode(str) {
		str = String(str).replace(/-/g, '+').replace(/_/g, '/');
		while (str.length % 4) str += '=';
		if (typeof atob !== 'undefined') {
			var bin = atob(str);
			var out = new Uint8Array(bin.length);
			for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
			return out;
		}
		return new Uint8Array(Buffer.from(str, 'base64'));
	}
	function b64stdEncode(bytes) {
		bytes = toBytes(bytes);
		if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
		var bin = '';
		for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
		return btoa(bin);
	}
	function b64stdDecode(str) {
		if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(String(str), 'base64'));
		var bin = atob(String(str));
		var out = new Uint8Array(bin.length);
		for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	}
	function bytesToBig(b) {
		var x = 0n;
		for (var i = 0; i < b.length; i++) x = (x << 8n) | BigInt(b[i]);
		return x;
	}
	function bigToBytes(x, len) {
		var b = new Uint8Array(len);
		for (var i = len - 1; i >= 0; i--) {
			b[i] = Number(x & 0xffn);
			x >>= 8n;
		}
		return b;
	}
	function concat(a, b) {
		var out = new Uint8Array(a.length + b.length);
		out.set(a, 0);
		out.set(b, a.length);
		return out;
	}
	async function sha256(bytes) {
		return new Uint8Array(await subtle.digest('SHA-256', toBytes(bytes)));
	}
	function utf8(str) {
		return new TextEncoder().encode(str);
	}

	// DER ECDSA signature (SEQUENCE{ INTEGER r, INTEGER s }) -> raw 64-byte r||s.
	function der2raw(der) {
		der = toBytes(der);
		if (der.length === 64) return der; // already raw
		var i = 0;
		if (der[i++] !== 0x30) throw new Error('bad DER (no SEQUENCE)');
		if (der[i] & 0x80) {
			i += 1 + (der[i] & 0x7f); // skip long-form length
		} else {
			i += 1;
		}
		function readInt() {
			if (der[i++] !== 0x02) throw new Error('bad DER (no INTEGER)');
			var len = der[i++];
			var v = der.slice(i, i + len);
			i += len;
			while (v.length > 0 && v[0] === 0x00) v = v.slice(1); // strip sign padding
			if (v.length > 32) throw new Error('bad DER (int too long)');
			var out = new Uint8Array(32);
			out.set(v, 32 - v.length);
			return out;
		}
		var r = readInt();
		var s = readInt();
		return concat(r, s);
	}

	// Normalize a raw 64-byte signature to canonical low-S (for signing output).
	function toLowS(raw) {
		var r = raw.slice(0, 32);
		var s = bytesToBig(raw.slice(32, 64));
		if (s > HALF_N) s = N - s;
		return concat(r, bigToBytes(s, 32));
	}
	// True if the raw signature's S is canonical (low-S). Used by verify to reject malleated sigs.
	function isLowS(raw) {
		return bytesToBig(raw.slice(32, 64)) <= HALF_N;
	}

	// SubjectPublicKeyInfo (DER) for an EC P-256 key -> SEA pub "x.y" (base64url coords).
	// The uncompressed point 0x04||X(32)||Y(32) is the last 65 bytes of the SPKI.
	function spkiToSeaPub(spki) {
		spki = toBytes(spki);
		var point = spki.slice(spki.length - 65);
		if (point[0] !== 0x04) throw new Error('unexpected EC point format');
		var x = point.slice(1, 33);
		var y = point.slice(33, 65);
		return b64urlEncode(x) + '.' + b64urlEncode(y);
	}

	// SEA pub "x.y" -> WebCrypto verify key (ECDSA P-256).
	function importSeaPub(pub) {
		var parts = String(pub).split('.');
		var jwk = { kty: 'EC', crv: 'P-256', x: parts[0], y: parts[1], ext: true, key_ops: ['verify'] };
		return subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
	}

	// SEA serializes `m` with its own stringify; mirror it for the challenge binding.
	async function stringifyM(m) {
		if (SEA.opt && SEA.opt.parse) {
			// Round-trip through SEA's parser so the form matches what SEA.sign hashed.
			var parsed = await SEA.opt.parse(m);
			return typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
		}
		return typeof m === 'string' ? m : JSON.stringify(m);
	}

	// ---- verify wrapper: handle WebAuthn (`w`) signatures, delegate everything else ----
	var _verify = SEA.verify;
	SEA.verify = async function (data, pair, callback, opt) {
		var json;
		try {
			json = SEA.opt && SEA.opt.parse ? await SEA.opt.parse(data) : data;
		} catch (e) {
			json = data;
		}
		if (!json || typeof json !== 'object' || !json.w || json.m === undefined || typeof json.s !== 'string') {
			return _verify.call(SEA, data, pair, callback, opt); // not a webauthn sig
		}
		var result;
		try {
			var pub = typeof pair === 'string' ? pair : pair && pair.pub;
			if (!pub) throw new Error('no pub');
			var authData = b64urlDecode(json.w.a);
			var clientDataBytes = b64urlDecode(json.w.c);
			var clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
			// 1. must be an assertion (get), not a registration.
			if (clientData.type !== 'webauthn.get') throw new Error('bad clientData.type');
			// 2. challenge must bind to m: challenge === base64url(SHA-256(stringify(m))).
			var expected = b64urlEncode(await sha256(utf8(await stringifyM(json.m))));
			if (String(clientData.challenge) !== expected) throw new Error('challenge does not bind to message');
			// 3. signature: raw r||s, must be canonical low-S.
			var raw = b64stdDecode(json.s);
			if (raw.length !== 64) raw = der2raw(raw);
			if (raw.length !== 64 || !isLowS(raw)) throw new Error('non-canonical signature');
			// 4. WebAuthn signs authenticatorData || SHA-256(clientDataJSON).
			var signedBytes = concat(authData, await sha256(clientDataBytes));
			var key = await importSeaPub(pub);
			var ok = await subtle.verify({ name: 'ECDSA', hash: { name: 'SHA-256' } }, key, raw, signedBytes);
			if (ok) result = json.m;
		} catch (e) {
			result = undefined;
		}
		if (callback) {
			try {
				callback(result);
			} catch (e) {
				console.log(e);
			}
		}
		return result;
	};

	// ---- browser API ----
	SEA.webauthn = {
		// register(): create a passkey and return its SEA pub + credential id.
		register: async function (options) {
			options = options || {};
			if (typeof navigator === 'undefined' || !navigator.credentials) {
				throw new Error('WebAuthn needs a browser with navigator.credentials.');
			}
			var cred = await navigator.credentials.create({
				publicKey: {
					challenge: options.challenge || crypto.getRandomValues(new Uint8Array(32)),
					rp: options.rp || { name: options.rpName || document.title || 'GUN' },
					user: {
						id: utf8(options.userId || String(Date.now())),
						name: options.name || 'gun-user',
						displayName: options.displayName || options.name || 'GUN user'
					},
					// ES256 (ECDSA P-256) — the one SEA can verify.
					pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
					authenticatorSelection: options.authenticatorSelection || { userVerification: 'preferred' },
					timeout: options.timeout || 60000,
					attestation: 'none'
				}
			});
			var spki = cred.response.getPublicKey(); // modern browsers: SPKI DER of the P-256 key
			return { pub: spkiToSeaPub(spki), credentialId: b64urlEncode(cred.rawId) };
		},

		// sign(data, { credentialId }): get a passkey assertion over SHA-256(data) and
		// return a SEA signature string that SEA.verify accepts.
		sign: async function (data, options) {
			options = options || {};
			if (typeof navigator === 'undefined' || !navigator.credentials) {
				throw new Error('WebAuthn needs a browser with navigator.credentials.');
			}
			var m = SEA.opt && SEA.opt.parse ? await SEA.opt.parse(data) : data;
			var challenge = await sha256(utf8(await stringifyM(m)));
			var allow = options.credentialId
				? [{ type: 'public-key', id: b64urlDecode(options.credentialId) }]
				: undefined;
			var assertion = await navigator.credentials.get({
				publicKey: {
					challenge: challenge,
					allowCredentials: allow,
					userVerification: options.userVerification || 'preferred',
					timeout: options.timeout || 60000
				}
			});
			var r = assertion.response;
			var raw = toLowS(der2raw(new Uint8Array(r.signature)));
			var signed = {
				m: m,
				s: b64stdEncode(raw),
				w: {
					a: b64urlEncode(new Uint8Array(r.authenticatorData)),
					c: b64urlEncode(new Uint8Array(r.clientDataJSON))
				}
			};
			return options.raw ? signed : 'SEA' + JSON.stringify(signed);
		}
	};

	if (typeof module !== 'undefined') {
		module.exports = SEA.webauthn;
	}
})();
