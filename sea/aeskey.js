;(function(){

const shim = require('./shim');
const settings = require('./settings');
const sha256 = require('./sha256');

// Derives the AES-GCM key for one message: SHA-256 of the key text followed by the salt.
const importAesKey = async (key, salt, opt) => {
	opt = opt || {};
	const combo = key + (salt || shim.random(8)).toString('utf8');
	const hash = shim.Buffer.from(await sha256(combo), 'binary');

	const jwkKey = settings.keyToJwk(hash);
	return await shim.subtle.importKey('jwk', jwkKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
};
module.exports = importAesKey;
	
}());