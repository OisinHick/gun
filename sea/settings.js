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

// Builds the WebCrypto JWK for an ECDSA key. `pub` is 'x.y' in base64url; with `priv` the
// key can sign, without it it can verify. Returns {} if `pub` is not a string.
settings.jwk = function (pub, priv) {
	if (typeof pub !== 'string') {
		return {};
	}
	pub = pub.split('.');
	const x = pub[0];
	const y = pub[1];
	const jwk = { kty: 'EC', crv: 'P-256', x, y, ext: true };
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