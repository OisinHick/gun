;(function(){

// Hashes a string (or the JSON of any other value); SHA-256 by default. Returns a Buffer.
const shim = require('./shim');
module.exports = async function (data, algorithm) {
	const text = typeof data === 'string' ? data : await shim.stringify(data);
	const hash = await shim.subtle.digest(
		{ name: algorithm || 'SHA-256' },
		new shim.TextEncoder().encode(text)
	);
	return shim.Buffer.from(hash);
};
	
}());