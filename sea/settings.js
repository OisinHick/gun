;(function(){

const SEA = require('./root');
const shim = require('./shim');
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
	
}());