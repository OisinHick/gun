;(function(){

const SEA = require('./root');
const shim = require('./shim');
const settings = require('./settings');
const aeskey = require('./aeskey');

// SEA.decrypt(data, pair | passphrase, callback, opt): reverses SEA.encrypt and returns
// the value, or the raw text with opt.skipParse. If it fails and SEA.opt.fallback is set,
// it is tried once more with the fields read as utf8, for old data.
SEA.decrypt =
	SEA.decrypt ||
	(async (data, pair, callback, opt) => {
		let plainBytes;
		try {
			opt = opt || {};
			let key = (pair || opt).epriv || pair;
			if (!key) {
				if (!SEA.I) {
					throw 'No decryption key.';
				}
				pair = await SEA.I(null, { what: data, how: 'decrypt', why: opt.why });
				key = pair.epriv || pair;
			}
			const json = await settings.parse(data);
			if (!json || typeof json !== 'object') {
				throw 'Could not decrypt';
			}
			if (shim.get(json, 'c')) {
				if (SEA.decrypt.pq) {
					return await SEA.decrypt.pq(json, pair, callback, opt);
				}
				throw 'Unsupported SEA curve: ' + shim.get(json, 'c');
			}
			try {
				const saltBytes = shim.Buffer.from(json.s, opt.encode || 'base64');
				const ivBytes = shim.Buffer.from(json.iv, opt.encode || 'base64');
				const cipherBytes = shim.Buffer.from(json.ct, opt.encode || 'base64');
				plainBytes = await aeskey(key, saltBytes).then((aesKey) =>
					shim.subtle.decrypt(
						{
							name: opt.name || 'AES-GCM',
							iv: new Uint8Array(ivBytes),
							tagLength: 128
						},
						aesKey,
						new Uint8Array(cipherBytes)
					)
				);
			} catch (error) {
				if (opt.encode === 'utf8') {
					throw 'Could not decrypt';
				}
				if (SEA.opt.fallback) {
					// A copy: the caller may use the same options for the next message.
					return await SEA.decrypt(data, pair, callback, Object.assign({}, opt, { encode: 'utf8' }));
				}
				throw 'Could not decrypt';
			}
			const plainText = new shim.TextDecoder('utf8').decode(plainBytes);
			const decrypted = opt.skipParse ? plainText : await settings.parse(plainText);
			if (callback) {
				try {
					callback(decrypted);
				} catch (error) {
					console.log(error);
				}
			}
			return decrypted;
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

module.exports = SEA.decrypt;
	
}());