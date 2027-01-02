;(function(){

// Assembles the public SEA object. Usage examples are in the tests.
const shim = require('./shim');
const sha1hash = require('./sha1');
const SEA = require('./root');
SEA.work = require('./work');
SEA.sign = require('./sign');
SEA.verify = require('./verify');
SEA.encrypt = require('./encrypt');
SEA.decrypt = require('./decrypt');
SEA.certify = require('./certify');

SEA.random = SEA.random || shim.random;

// This is Buffer used in SEA and usable from Gun/SEA application also.
// For documentation see https://nodejs.org/api/buffer.html
SEA.Buffer = SEA.Buffer || require('./buffer');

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
	
}());