;(function(){

const SEA = require('./root');
const shim = require('./shim');
require('./settings');
const aeskey = require('./aeskey');

// The key is used as text. A pair without epriv would become "[object Object]", which is a key
// that everybody knows.
function isKey(key) {
	return !!key && key + '' !== '[object Object]';
}

// SEA.encrypt(data, pair | passphrase, callback, opt): AES-GCM encryption with pair.epriv
// or the given text as the key, and a fresh salt and iv per message.
// Returns 'SEA{"ct":cipher text,"iv":...,"s":salt}', or the object with opt.raw.
// If lib/pq.js is loaded and `pair` has post-quantum keys, SEA.encrypt.pq is used instead
// (unless opt.pq is false).
SEA.encrypt =
	SEA.encrypt ||
	(async (data, pair, callback, opt) => {
		try {
			opt = opt || {};
			let key = (pair || opt).epriv || pair;
			if (data === undefined) {
				throw '`undefined` not allowed.';
			}
			if (
				SEA.encrypt.pq &&
				pair &&
				typeof pair === 'object' &&
				(shim.get(pair, 'kpub') ||
					(shim.get(pair, 'c') && shim.get(pair, 'kct') && shim.get(pair, 'k'))) &&
				shim.get(opt, 'pq') !== false
			) {
				return await SEA.encrypt.pq(data, pair, callback, opt);
			}
			if (!isKey(key)) {
				if (!SEA.I) {
					throw 'No encryption key.';
				}
				pair = await SEA.I(null, { what: data, how: 'encrypt', why: opt.why });
				key = pair.epriv || pair;
				if (!isKey(key)) {
					throw 'No encryption key.';
				}
			}
			const text = typeof data === 'string' ? data : await shim.stringify(data);
			// Lengths divisible by 3 need no base64 padding.
			const random = { s: shim.random(9), iv: shim.random(15) };
			const cipherBytes = await aeskey(key, random.s).then((aesKey) =>
				shim.subtle.encrypt(
					{
						name: opt.name || 'AES-GCM',
						iv: new Uint8Array(random.iv)
					},
					aesKey,
					new shim.TextEncoder().encode(text)
				)
			);
			let encrypted = {
				ct: shim.Buffer.from(cipherBytes, 'binary').toString(opt.encode || 'base64'),
				iv: random.iv.toString(opt.encode || 'base64'),
				s: random.s.toString(opt.encode || 'base64')
			};
			if (!opt.raw) {
				encrypted = 'SEA' + (await shim.stringify(encrypted));
			}

			if (callback) {
				try {
					callback(encrypted);
				} catch (error) {
					console.log(error);
				}
			}
			return encrypted;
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

module.exports = SEA.encrypt;
	
}());