// gun/lib/webauthn.js: sign and verify SEA data with a WebAuthn passkey (hardware or
// platform authenticator), so a user can write to their own GUN graph without a stored
// SEA keypair or password.
//
// Opt-in: require('gun/lib/webauthn') after gun + sea. It adds SEA.webauthn and wraps
// SEA.verify so passkey signatures verify like any SEA signature. Core sea.js is untouched.
//
// WebAuthn uses ECDSA P-256 (COSE alg -7), and a SEA public key without a name in front is P-256
// ("x.y" in base64url), so a passkey public key maps directly to a SEA public key. SEA's other
// kinds of keys (P-384, the default since 2027, and the rest) are not passkeys and are refused here.
//
// API (browser, needs navigator.credentials):
//   const id = await SEA.webauthn.register({ name, displayName, rp })  -> { pub, credentialId }
//   const sig = await SEA.webauthn.sign(data, { credentialId })        -> 'SEA{"m":..,"s":..,"w":..}'
//   const msg = await SEA.verify(sig, pub)                             -> data, or undefined
//   SEA.webauthn.login(gun, id)                                        -> gun.user(), of the passkey
//
// Writing as a passkey: after login(), gun.user().get('name').put('Alice') is signed by the passkey.
// The private key never leaves the authenticator, and nothing is handed to a key in memory: the
// browser asks for the passkey once for every field that is written (a put of an object with three
// fields asks four times: the three, and the link to the object). The value is stored as
// {":": value, "~": signature, "w": {a, c}}. A peer needs this module to accept it; peers and relays
// without it, older ones included, refuse it as unsigned. So load it on every relay of the app.
// A passkey account has no encryption key (epub): user.secret and SEA.encrypt for it do not apply.
//
// A WebAuthn-signed SEA signature is the normal { m, s } plus a `w` envelope:
//   w.a  base64url(authenticatorData)
//   w.c  base64url(clientDataJSON)      (clientData.challenge binds the signature to `m`)
// `s` is the ECDSA signature as raw r||s (converted from the authenticator's DER, low-S).
//
// Security notes:
//  - verify REQUIRES canonical low-S signatures (hardware authenticators do not always emit them),
//    as 64 bytes in plain base64, and one spelling of `w`.
//  - verify binds the signature to `m`: clientData.challenge must equal
//    base64url(SHA-256(stringify(m))), and clientData.type must be "webauthn.get". For a value in a
//    graph, `m` holds soul, key, value and state, so it counts for that place and time only.
//  - verify requires that the user was present and, unless SEA.webauthn.opt.uv is false, verified.
//  - A signature with `w` is a passkey signature or nothing; it is never taken for an ordinary one.
//  - SEA.webauthn.opt.origins and .rpId limit which site may have asked for the signature.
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
		if (parts.length !== 2) {
			return Promise.reject(new Error('Not a P-256 key.')); // such as 'P-384.x.y'
		}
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

	// ---- options ----
	// uv       true (default): only signatures made with user verification (PIN, fingerprint, face)
	//          count. false also takes those with a touch only. Every peer that checks the data, relays
	//          included, has to be set the same way.
	// origins  list of page origins ('https://app.example') that may have asked for the signature.
	//          Not set: any. The browser already ties a passkey to the site that made it; set this on
	//          relays and peers of one app to refuse everything else.
	// rpId     the relying party id of the app ('app.example'); checked against the authenticator data.
	var options = { uv: true, origins: null, rpId: null };

	var MAX_AUTH_DATA = 512; // characters of base64url; an assertion without extensions has 50
	var MAX_CLIENT_DATA = 2048;
	var has = Object.prototype.hasOwnProperty;

	// The extra part of a passkey signature, as it is stored next to the value: {a, c}. Returns a clean
	// copy, or undefined for anything else. Only one spelling of each part is taken, so that nobody can
	// make a second text of somebody's signed value.
	function envelope(w) {
		if (!w || typeof w !== 'object' || Array.isArray(w) || !has.call(w, 'a') || !has.call(w, 'c')) return;
		var a = w.a;
		var c = w.c;
		if (typeof a !== 'string' || typeof c !== 'string') return;
		if (!a || !c || a.length > MAX_AUTH_DATA || c.length > MAX_CLIENT_DATA) return;
		if (!/^[A-Za-z0-9_-]+$/.test(a) || !/^[A-Za-z0-9_-]+$/.test(c)) return;
		try {
			if (b64urlEncode(b64urlDecode(a)) !== a || b64urlEncode(b64urlDecode(c)) !== c) return;
		} catch (e) {
			return;
		}
		return { a: a, c: c };
	}
	function sameBytes(x, y) {
		if (x.length !== y.length) return false;
		var diff = 0;
		for (var i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
		return diff === 0;
	}

	// Checks a passkey signature {m, s, w} against `pub`. Gives m, or throws.
	async function verifyPasskey(json, pub) {
		if (typeof pub !== 'string' || !pub) throw new Error('no pub');
		var w = envelope(json.w);
		if (!w) throw new Error('bad passkey envelope');
		// 1. the signature: 64 bytes r||s in plain base64, and canonical (low-S).
		if (typeof json.s !== 'string' || json.s.length !== 88) throw new Error('bad signature encoding');
		var raw = b64stdDecode(json.s);
		if (raw.length !== 64 || b64stdEncode(raw) !== json.s) throw new Error('bad signature encoding');
		if (!isLowS(raw)) throw new Error('non-canonical signature');
		// 2. the authenticator data: rpIdHash (32), flags (1), counter (4).
		var authData = b64urlDecode(w.a);
		if (authData.length < 37) throw new Error('bad authenticator data');
		var flags = authData[32];
		if (!(flags & 0x01)) throw new Error('user was not present');
		if (options.uv !== false && !(flags & 0x04)) throw new Error('user was not verified');
		if (options.rpId) {
			var rpIdHash = await sha256(utf8(String(options.rpId)));
			if (!sameBytes(rpIdHash, authData.slice(0, 32))) throw new Error('other relying party');
		}
		// 3. the client data: an assertion, made by a page of its own (not inside another site), for
		// exactly this message: challenge === base64url(SHA-256(stringify(m))).
		var clientDataBytes = b64urlDecode(w.c);
		var clientData = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clientDataBytes));
		if (!clientData || typeof clientData !== 'object') throw new Error('bad clientData');
		if (clientData.type !== 'webauthn.get') throw new Error('bad clientData.type');
		if (clientData.crossOrigin === true) throw new Error('signed inside another site');
		if (options.origins) {
			var allowed = Array.isArray(options.origins) ? options.origins : [options.origins];
			if (typeof clientData.origin !== 'string' || allowed.indexOf(clientData.origin) < 0) {
				throw new Error('other origin');
			}
		}
		var expected = b64urlEncode(await sha256(utf8(await stringifyM(json.m))));
		if (typeof clientData.challenge !== 'string' || clientData.challenge !== expected) {
			throw new Error('challenge does not bind to message');
		}
		// 4. WebAuthn signs authenticatorData || SHA-256(clientDataJSON).
		var signedBytes = concat(authData, await sha256(clientDataBytes));
		var key = await importSeaPub(pub);
		var ok = await subtle.verify({ name: 'ECDSA', hash: { name: 'SHA-256' } }, key, raw, signedBytes);
		if (!ok) throw new Error('signature did not match');
		return json.m;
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
		// pair === false: no check is asked for (data from our own storage).
		if (pair === false || !json || typeof json !== 'object' || !has.call(json, 'w') || json.w === undefined) {
			return _verify.call(SEA, data, pair, callback, opt); // not a webauthn sig
		}
		// With `w` it is a passkey signature or nothing: it never counts as an ordinary one.
		var result;
		try {
			if (json.m === undefined || !has.call(json, 'm')) throw new Error('no message');
			result = await verifyPasskey(json, typeof pair === 'string' ? pair : pair && pair.pub);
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

	// ---- sign wrapper: a pair {pub, webauthn: {credentialId}} without `priv` signs with the passkey ----
	// A browser shows one passkey dialog at a time, so the signatures wait for each other.
	var queue = Promise.resolve();
	function inTurn(job) {
		var run = queue.then(job, job);
		queue = run.then(
			function () {},
			function () {}
		);
		return run;
	}
	function passkeyOf(pair) {
		if (!pair || typeof pair !== 'object' || (has.call(pair, 'priv') && pair.priv)) return;
		var passkey = has.call(pair, 'webauthn') && pair.webauthn;
		return passkey && typeof passkey === 'object' && typeof pair.pub === 'string' && pair.pub ? passkey : undefined;
	}
	var _sign = SEA.sign;
	SEA.sign = async function (data, pair, callback, opt) {
		var passkey = passkeyOf(pair);
		if (!passkey || (opt && typeof opt === 'object' && opt.priv)) {
			return _sign.call(SEA, data, pair, callback, opt);
		}
		var signed;
		try {
			if (data === undefined) throw new Error('`undefined` not allowed.');
			var json = SEA.opt && SEA.opt.parse ? await SEA.opt.parse(data) : data;
			var isRaw = !!(opt && typeof opt === 'object' && opt.raw);
			if (json && typeof json === 'object' && has.call(json, 'w') && has.call(json, 'm') && has.call(json, 's')) {
				// Signed by this passkey already: do not ask again.
				await verifyPasskey(json, pair.pub);
				signed = { m: json.m, s: json.s, w: envelope(json.w) };
			} else {
				signed = await inTurn(function () {
					return SEA.webauthn.sign(json, { credentialId: passkey.credentialId, raw: true });
				});
				// An authenticator can hold several keys: take nothing that is not of this one.
				await verifyPasskey(signed, pair.pub);
			}
			if (!isRaw) signed = 'SEA' + JSON.stringify(signed);
		} catch (e) {
			SEA.err = e && e.message ? e.message : e;
			signed = undefined;
		}
		if (callback) {
			try {
				callback(signed);
			} catch (e) {
				console.log(e);
			}
		}
		return signed;
	};

	// Tells SEA's check of writes what the extra part of a signature looks like (see sea.js, envelopeOf).
	SEA.opt.envelope = envelope;

	// ---- browser API ----
	SEA.webauthn = {
		opt: options,
		// register(): create a passkey and return its SEA pub + credential id.
		register: async function (opts) {
			opts = opts || {};
			if (typeof navigator === 'undefined' || !navigator.credentials) {
				throw new Error('WebAuthn needs a browser with navigator.credentials.');
			}
			var cred = await navigator.credentials.create({
				publicKey: {
					challenge: opts.challenge || crypto.getRandomValues(new Uint8Array(32)),
					rp: opts.rp || { name: opts.rpName || document.title || 'GUN' },
					user: {
						id: utf8(opts.userId || String(Date.now())),
						name: opts.name || 'gun-user',
						displayName: opts.displayName || opts.name || 'GUN user'
					},
					// ES256 (ECDSA P-256) — the one SEA can verify.
					pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
					authenticatorSelection: opts.authenticatorSelection || {
						userVerification: options.uv === false ? 'preferred' : 'required'
					},
					timeout: opts.timeout || 60000,
					attestation: 'none'
				}
			});
			var spki = cred.response.getPublicKey(); // modern browsers: SPKI DER of the P-256 key
			return { pub: spkiToSeaPub(spki), credentialId: b64urlEncode(cred.rawId) };
		},

		// sign(data, { credentialId }): get a passkey assertion over SHA-256(data) and
		// return a SEA signature string that SEA.verify accepts.
		sign: async function (data, opts) {
			opts = opts || {};
			if (typeof navigator === 'undefined' || !navigator.credentials) {
				throw new Error('WebAuthn needs a browser with navigator.credentials.');
			}
			var m = SEA.opt && SEA.opt.parse ? await SEA.opt.parse(data) : data;
			var challenge = await sha256(utf8(await stringifyM(m)));
			var allow = opts.credentialId ? [{ type: 'public-key', id: b64urlDecode(opts.credentialId) }] : undefined;
			var assertion = await navigator.credentials.get({
				publicKey: {
					challenge: challenge,
					allowCredentials: allow,
					rpId: opts.rpId || options.rpId || undefined,
					userVerification: opts.userVerification || (options.uv === false ? 'preferred' : 'required'),
					timeout: opts.timeout || 60000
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
			return opts.raw ? signed : 'SEA' + JSON.stringify(signed);
		},

		// login(gun, { pub, credentialId }, callback): makes the passkey the user of this gun instance.
		// From then on gun.user().get(..).put(..) works as for any user, and each value that is written is
		// signed by the passkey: the browser asks for it once for every field. Nothing secret is kept, in
		// memory or in storage. gun.user().leave() ends it. Returns the user chain.
		login: function (gun, passkey, callback) {
			if (!gun || typeof gun.back !== 'function' || typeof gun.user !== 'function') {
				throw new Error('login(gun, { pub, credentialId }) needs a gun instance.');
			}
			passkey = passkey || {};
			var pub = passkey.pub;
			if (typeof pub !== 'string' || !/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(pub)) {
				throw new Error('login needs the public key of the passkey, as register() gave it.');
			}
			if (typeof passkey.credentialId !== 'string' || !passkey.credentialId) {
				throw new Error('login needs the credentialId of the passkey.');
			}
			var root = gun.back(-1);
			var user = root.user();
			var userOptions = user._.opt;
			var context = (user._ = root.get('~' + pub)._);
			context.opt = userOptions;
			user.is = { pub: pub, alias: pub };
			// This is what SEA signs writes with. There is no private key in it.
			context.sea = { pub: pub, webauthn: { credentialId: passkey.credentialId } };
			if (typeof callback === 'function') callback(context);
			try {
				root._.on('auth', context);
			} catch (e) {
				console.log(e);
			}
			return user;
		}
	};

	if (typeof module !== 'undefined') {
		module.exports = SEA.webauthn;
	}
})();
