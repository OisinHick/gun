;(function(){

const SEA = require('./root');
const shim = require('./shim');
const settings = require('./settings');
const sha256 = require('./sha256');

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
	
}());