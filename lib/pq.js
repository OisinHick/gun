// gun/lib/pq.js — post-quantum hybrid encryption plugin for SEA.
//
// NOT a data structure / priority queue: "pq" = post-quantum. It adds
// ML-KEM-768 key encapsulation (optionally combined with SEA's existing
// ECDH P-256 secret) to SEA.encrypt / SEA.decrypt / SEA.secret. The AES-256-
// GCM key is SHA-256(JSON [curve, ecdhSecret, mlkemShared, kct, epub,
// salt]); the curve name, KEM ciphertext and sender epub are also bound as
// AES-GCM additional data so they cannot be swapped.
//
// Loading: opt-in. Script-tagged by examples/basic/stream.html; no lib/,
// gun.js, index.js or test file requires it (verified by grep). In Node it
// requires '../sea'. If SEA is missing it does nothing; if SEA.pq already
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
//   pq.encrypt / pq.decrypt (SEA-style: optional cb, opt.raw, opt.skipParse)
// It also fills SEA.seal / SEA.open with encrypt/decrypt if not already set.
//
// Ciphertext format: 'SEA' + JSON {c, kct, ct, iv, s} (base64url fields;
// `c` is 'ML-KEM-768' or 'ML-KEM-768+ECDH-P256'). opt.raw returns the object.
//
// Backend order (getBackend): pq.use() provider, then Node `crypto`
// (crypto.encapsulate/decapsulate, recent Node only), then WebCrypto
// subtle.encapsulateBits. None available -> keygen/encapsulate throw.
//
// SUSPICIOUS: sea/verify.js routes payloads with `c` to SEA.pq.verify, but
// this file never defines pq.verify (no PQ signatures here), so those
// payloads fall through to "Unsupported SEA curve".
// Errors in pq.encrypt/decrypt follow SEA convention: logged, stored in
// SEA.err, rethrown only if SEA.throw, else cb() / return undefined.
;(function(){
	// Post-Quantum Hybrid Encryption (Phase 1) for SEA:
	// ML-KEM-768 + ECDH P-256 -> SHA-256 KDF -> AES-256-GCM with AAD-bound version & metadata.
	var SEA;
	try{ SEA = (typeof window !== 'undefined' && (window.SEA || (window.Gun && window.Gun.SEA))) || require('../sea'); }catch(e){}
	if(!SEA){ return }
	if(SEA.pq){ try{ module.exports = SEA.pq; }catch(e){} return }

	var nodeCrypto = null;
	if(typeof require === 'function' && 'undefined' === typeof window){
		try{ nodeCrypto = require('crypto'); }catch(e){}
	}

	var subtle = (nodeCrypto && nodeCrypto.webcrypto && nodeCrypto.webcrypto.subtle)
		|| (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle)
		|| (SEA.window && SEA.window.crypto && SEA.window.crypto.subtle);

	var TE = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : new (require('util').TextEncoder)();
	var TD = (typeof TextDecoder !== 'undefined') ? new TextDecoder('utf-8') : new (require('util').TextDecoder)('utf-8');
	var has = Object.prototype.hasOwnProperty, customProvider = null, u;
	function own(o, k){ var v; return (o && 'object' === typeof o && u !== (v = o[k]) && has.call(o, k)) ? v : u }

	function toBytes(x){
		if(x instanceof Uint8Array){ return x }
		if(ArrayBuffer.isView(x)){ return new Uint8Array(x.buffer, x.byteOffset, x.byteLength) }
		if(x instanceof ArrayBuffer){ return new Uint8Array(x) }
		return new Uint8Array(x);
	}

	function toB64u(bytes){
		bytes = toBytes(bytes);
		if(typeof Buffer !== 'undefined'){
			return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
				.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
		}
		var bin = '';
		for(var i = 0; i < bytes.length; i++){ bin += String.fromCharCode(bytes[i]); }
		return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}

	function fromB64u(str){
		if('string' !== typeof str || !str || !/^[A-Za-z0-9_-]+$/.test(str)){
			throw new Error('Invalid base64url input');
		}
		var b64 = str.replace(/-/g, '+').replace(/_/g, '/');
		while(b64.length % 4){ b64 += '='; }
		if(typeof Buffer !== 'undefined'){
			return new Uint8Array(Buffer.from(b64, 'base64'));
		}
		var bin = atob(b64), out = new Uint8Array(bin.length);
		for(var i = 0; i < bin.length; i++){ out[i] = bin.charCodeAt(i); }
		return out;
	}

	function randBytes(len){
		if(nodeCrypto && nodeCrypto.randomBytes){
			return new Uint8Array(nodeCrypto.randomBytes(len));
		}
		var buf = new Uint8Array(len);
		var c = (typeof globalThis !== 'undefined' && globalThis.crypto) || (SEA.window && SEA.window.crypto);
		c.getRandomValues(buf);
		return buf;
	}

	// Picks the ML-KEM-768 implementation on every call (not cached), so a
	// later pq.use() takes effect immediately. Each backend exposes the same
	// three async functions with base64url-string keys/ciphertexts and a
	// Uint8Array shared secret `ss`.
	function getBackend(){
		if(customProvider){ return customProvider }
		if(nodeCrypto && 'function' === typeof nodeCrypto.encapsulate && 'function' === typeof nodeCrypto.decapsulate){
			return {
				name: 'node-crypto',
				keygen: async function(){
					var kp = nodeCrypto.generateKeyPairSync('ml-kem-768');
					return {
						kpub: toB64u(kp.publicKey.export({ type: 'spki', format: 'der' })),
						kpriv: toB64u(kp.privateKey.export({ type: 'pkcs8', format: 'der' }))
					};
				},
				encapsulate: async function(kemB64u){
					var pubKey = nodeCrypto.createPublicKey({ key: Buffer.from(fromB64u(kemB64u)), format: 'der', type: 'spki' });
					var res = nodeCrypto.encapsulate(pubKey);
					return { kct: toB64u(res.ciphertext), ss: toBytes(res.sharedKey) };
				},
				decapsulate: async function(kctB64u, kprivB64u){
					var privKey = nodeCrypto.createPrivateKey({ key: Buffer.from(fromB64u(kprivB64u)), format: 'der', type: 'pkcs8' });
					var ss = nodeCrypto.decapsulate(privKey, Buffer.from(fromB64u(kctB64u)));
					return toBytes(ss);
				}
			};
		}
		if(subtle && 'function' === typeof subtle.encapsulateBits && 'function' === typeof subtle.decapsulateBits){
			return {
				name: 'webcrypto',
				keygen: async function(){
					var kp = await subtle.generateKey({ name: 'ML-KEM-768' }, true, ['encapsulateBits', 'decapsulateBits']);
					return {
						kpub: toB64u(await subtle.exportKey('spki', kp.publicKey)),
						kpriv: toB64u(await subtle.exportKey('pkcs8', kp.privateKey))
					};
				},
				encapsulate: async function(kemB64u){
					var pubKey = await subtle.importKey('spki', fromB64u(kemB64u), { name: 'ML-KEM-768' }, false, ['encapsulateBits']);
					var res = await subtle.encapsulateBits({ name: 'ML-KEM-768' }, pubKey);
					return { kct: toB64u(res.ciphertext), ss: toBytes(res.sharedKey) };
				},
				decapsulate: async function(kctB64u, kprivB64u){
					var privKey = await subtle.importKey('pkcs8', fromB64u(kprivB64u), { name: 'ML-KEM-768' }, false, ['decapsulateBits']);
					var ss = await subtle.decapsulateBits({ name: 'ML-KEM-768' }, privKey, fromB64u(kctB64u));
					return toBytes(ss);
				}
			};
		}
		return null;
	}

	function aadBytes(c, kct, epub){
		return TE.encode(JSON.stringify([c, kct, epub || '']));
	}

	async function deriveAesKey(ecdhSecret, mlkemShared, saltBytes, c, kct, epub){
		var info = JSON.stringify([c, ecdhSecret || '', toB64u(mlkemShared), kct, epub || '', toB64u(saltBytes)]);
		var raw = await subtle.digest({ name: 'SHA-256' }, TE.encode(info));
		return await subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
	}

	var pq = {};
	pq.supported = function(){
		return !!getBackend();
	};

	pq.use = function(provider){
		if(!provider){ customProvider = null; return pq }
		if('function' !== typeof provider.keygen || 'function' !== typeof provider.encapsulate || 'function' !== typeof provider.decapsulate){
			throw new Error('SEA.pq.use expects { keygen, encapsulate, decapsulate }');
		}
		customProvider = provider;
		return pq;
	};

	pq.keygen = async function(){
		var b = getBackend();
		if(!b){ throw new Error('ML-KEM-768 not supported in this runtime; register a fallback via SEA.pq.use()') }
		return await b.keygen();
	};

	// Sender side. `recipient` is a kpub string or an object with kpub (and
	// epub). Hybrid mode (ECDH via SEA.secret) only when the recipient has
	// epub AND the sender pair has epriv+epub; otherwise pure ML-KEM.
	pq.encapsulate = async function(recipient, senderPair){
		var b = getBackend();
		if(!b){ throw new Error('ML-KEM-768 not supported') }
		var kpub = ('string' === typeof recipient) ? recipient : own(recipient, 'kpub');
		if(!kpub){ throw new Error('Recipient ML-KEM public key (kpub) required') }
		var res = await b.encapsulate(kpub);
		var ecdh = '', epub = '', c = 'ML-KEM-768';
		var rEpub = own(recipient, 'epub'), sEpriv = own(senderPair, 'epriv'), sEpub = own(senderPair, 'epub');
		if(rEpub && sEpriv && sEpub){
			ecdh = await SEA.secret(rEpub, senderPair);
			if(!ecdh){ throw new Error('ECDH shared secret derivation failed') }
			epub = sEpub;
			c = 'ML-KEM-768+ECDH-P256';
		}
		return { c: c, kct: res.kct, ss: toBytes(res.ss), ecdh: ecdh, epub: epub };
	};

	// Recipient side. recipientPair may be a SEA.secret.pq result whose
	// hidden `I()` returns the original pair (holding kpriv/epriv).
	pq.decapsulate = async function(kct, recipientPair, senderEpub, c){
		var b = getBackend();
		if(!b){ throw new Error('ML-KEM-768 not supported') }
		var fnI = own(recipientPair, 'I');
		var me = ('function' === typeof fnI) ? fnI() : recipientPair;
		var kpriv = own(me, 'kpriv');
		if(!kpriv){ throw new Error('Recipient ML-KEM private key (kpriv) required') }
		var ss = await b.decapsulate(kct, kpriv);
		var ecdh = '';
		if('ML-KEM-768+ECDH-P256' === c){
			if(!senderEpub || !own(me, 'epriv') || !own(me, 'epub')){
				throw new Error('Sender epub and recipient epriv/epub required for hybrid ML-KEM+ECDH decryption');
			}
			ecdh = await SEA.secret(senderEpub, me);
			if(!ecdh){ throw new Error('ECDH shared secret derivation failed') }
		} else if('ML-KEM-768' !== c){
			throw new Error('Unsupported PQ curve: ' + c);
		}
		return { ss: toBytes(ss), ecdh: ecdh };
	};

	pq.encrypt = async function(data, pair, cb, opt){ try{
		if(cb && 'object' === typeof cb && !opt){ opt = cb; cb = u; }
		opt = opt || {};
		if(u === data){ throw '`undefined` not allowed.' }
		var msg = ('string' === typeof data) ? data : JSON.stringify(data);
		// Two inputs: a cached secret from SEA.secret.pq ({c, kct, k}) reuses
		// its KEM result; anything else is treated as a recipient and gets a
		// fresh encapsulation. Salt (9 bytes) and IV (12 bytes) are fresh per
		// message, so the derived AES key differs every time.
		var pC = own(pair, 'c'), pKct = own(pair, 'kct'), pK = own(pair, 'k');
		var cap = (pC && pKct && pK)
			? { c: pC, kct: pKct, ss: fromB64u(pK), ecdh: own(pair, 'ecdh') || '', epub: own(pair, 'epub') || '' }
			: await pq.encapsulate(pair, own(pair, 'epriv') ? pair : u);
		var salt = randBytes(9), iv = randBytes(12);
		var aes = await deriveAesKey(cap.ecdh, cap.ss, salt, cap.c, cap.kct, cap.epub);
		var aad = aadBytes(cap.c, cap.kct, cap.epub);
		var ct = await subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: aad, tagLength: 128 }, aes, TE.encode(msg));
		var r = {c: cap.c, kct: cap.kct, ct: toB64u(ct), iv: toB64u(iv), s: toB64u(salt)};
		if(!opt.raw){ r = 'SEA' + JSON.stringify(r); }
		if(cb){ try{ cb(r) }catch(e){ console.log(e) } }
		return r;
	}catch(e){
		console.log(e);
		SEA.err = e;
		if(SEA.throw){ throw e }
		if(cb){ cb() }
		return;
	}};

	pq.decrypt = async function(data, pair, cb, opt){ try{
		if(cb && 'object' === typeof cb && !opt){ opt = cb; cb = u; }
		opt = opt || {};
		var json = data;
		if('string' === typeof data){
			if('SEA{' === data.slice(0, 4)){ data = data.slice(3); }
			json = JSON.parse(data);
		}
		var jC = own(json, 'c'), jKct = own(json, 'kct'), jIv = own(json, 'iv'), jS = own(json, 's'), jCt = own(json, 'ct');
		if(!jC || !jKct || !jIv || !jS || !jCt){
			throw 'Could not decrypt';
		}
		// Hybrid payloads need the sender's epub for ECDH. With a
		// SEA.secret.pq result (has I()) it is the hidden `peer` (the other
		// party), falling back to its `epub`; with a plain pair its own epub
		// is used, i.e. this path assumes it was self-encrypted.
		var epub = '';
		if('ML-KEM-768+ECDH-P256' === jC){
			if('function' === typeof own(pair, 'I')){
				epub = own(pair, 'peer') || own(pair, 'epub') || '';
			} else if(own(pair, 'epub')){
				epub = own(pair, 'epub'); // self-encrypted
			} else {
				throw 'Could not decrypt';
			}
		}
		var dec = await pq.decapsulate(jKct, pair, epub, jC);
		var salt = fromB64u(jS), iv = fromB64u(jIv), ct = fromB64u(jCt);
		var aes = await deriveAesKey(dec.ecdh, dec.ss, salt, jC, jKct, epub);
		var aad = aadBytes(jC, jKct, epub);
		var pt = await subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: aad, tagLength: 128 }, aes, ct);
		var raw = TD.decode(pt), r = raw;
		if(!opt.skipParse){
			try{ r = JSON.parse(raw); }catch(e){ r = raw; }
		}
		if(cb){ try{ cb(r) }catch(e){ console.log(e) } }
		return r;
	}catch(e){
		console.log(e);
		SEA.err = e;
		if(SEA.throw){ throw e }
		if(cb){ cb() }
		return;
	}};

	SEA.encrypt.pq = async function(data, pair, cb, opt){
		return await pq.encrypt(data, pair, cb, opt);
	};
	SEA.decrypt.pq = async function(json, pair, cb, opt){
		return await pq.decrypt(json, pair, cb, opt);
	};
	// Returns a reusable shared secret {c, kct, k (base64url ss), epub?}.
	// Non-enumerable extras (not serialized by JSON): `peer` (the other
	// party's epub), `ecdh`, and `I()` returning the caller's own pair —
	// pq.encrypt/pq.decrypt read these when handed this object as `pair`.
	SEA.secret.pq = async function(key, pair, cb, opt){
		var cap = await pq.encapsulate(key, pair);
		var r = {c: cap.c, kct: cap.kct, k: toB64u(cap.ss)};
		if(cap.epub){ r.epub = cap.epub; }
		if(own(key, 'epub')){ Object.defineProperty(r, 'peer', { value: own(key, 'epub'), enumerable: false }); }
		if(cap.ecdh){ Object.defineProperty(r, 'ecdh', { value: cap.ecdh, enumerable: false }); }
		if(pair){ Object.defineProperty(r, 'I', { value: function(){ return pair }, enumerable: false }); }
		if(cb){ try{ cb(r) }catch(e){ console.log(e) } }
		return r;
	};

	SEA.pq = pq;
	SEA.seal = SEA.seal || pq.encrypt;
	SEA.open = SEA.open || pq.decrypt;
	try{ module.exports = pq; }catch(e){}
}());
