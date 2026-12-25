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
	const keyB64Url = keyB64.replace(/\+/g, '-').replace(/\//g, '_').replace(/\=/g, '');
	return { kty: 'oct', k: keyB64Url, ext: false, alg: 'A256GCM' };
};

settings.recall = {
	validity: 12 * 60 * 60, // internally in seconds : 12 hours
	hook: function (props) {
		return props;
	} // props: { iat, exp, alias, remember }; may also return a promise
};

// True if `text` is SEA's serialized form: 'SEA' followed by a JSON object.
settings.check = function (text) {
	return typeof text === 'string' && text.slice(0, 4) === 'SEA{';
};
// Parses JSON with or without the 'SEA' prefix. Non-strings and text that is not valid
// JSON are returned as they are (minus the prefix).
settings.parse = async function parse(data) {
	try {
		const isString = typeof data === 'string';
		if (isString && data.slice(0, 4) === 'SEA{') {
			data = data.slice(3);
		}
		return isString ? await shim.parse(data) : data;
	} catch (error) {}
	return data;
};

SEA.opt = settings;
module.exports = settings;
	
}());