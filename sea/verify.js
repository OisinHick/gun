;(function(){

const SEA = require('./root');
const shim = require('./shim');
const settings = require('./settings');
const sha256 = require('./sha256');
const hasOwn = shim.has;
const get = shim.get;

// SEA.verify(data, pair | pub, callback, opt): returns the signed message if the signature
// matches the public key, otherwise undefined.
// - pair === false skips the check and returns the message as it is.
// - Messages with a curve name `c` go to SEA.pq.verify, if there is one.
// - opt.pq or SEA.opt.pq demands a post-quantum signature.
// - A failed check is retried through SEA.opt.fall_verify for old formats, unless
//   SEA.opt.fallback is falsy.
SEA.verify =
	SEA.verify ||
	(async (data, pair, callback, opt) => {
		try {
			const json = await settings.parse(data);
			if (pair === false) {
				const raw =
					json && typeof json === 'object' && json.m !== undefined && hasOwn.call(json, 'm')
						? await settings.parse(json.m)
						: undefined;
				if (callback) {
					try {
						callback(raw);
					} catch (error) {
						console.log(error);
					}
				}
				return raw;
			}
			opt = opt && typeof opt === 'object' ? opt : {};
			const needPQ = !!(get(opt, 'pq') || (SEA.opt.pq && hasOwn.call(SEA.opt, 'pq')));
			if (json && typeof json === 'object' && get(json, 'c')) {
				if (SEA.pq && SEA.pq.verify) {
					return await SEA.pq.verify(json, pair, callback, opt);
				}
				throw 'Unsupported SEA curve: ' + get(json, 'c');
			}
			if (needPQ) {
				throw 'Post-quantum signature required.';
			}
			// Only needs the public key, so SEA.I is never asked.
			const pub = typeof pair === 'string' ? pair : get(pair, 'pub');
			if (
				!json ||
				typeof json !== 'object' ||
				json.m === undefined ||
				typeof json.s !== 'string' ||
				!hasOwn.call(json, 'm') ||
				!hasOwn.call(json, 's')
			) {
				if (SEA.opt.fallback && hasOwn.call(SEA.opt, 'fallback')) {
					return await SEA.opt.fall_verify(data, pair, callback, opt);
				}
				if (callback) {
					try {
						callback();
					} catch (error) {
						console.log(error);
					}
				}
				return;
			}
			const kind = settings.ecc(pub);
			if (!kind) {
				throw 'Unsupported SEA curve or invalid public key.';
			}
			// The signature must name the algorithm of the key.
			if (kind.alg && json.s.slice(0, kind.alg.length + 1) !== kind.alg + '.') {
				throw 'Signature algorithm does not match key.';
			}
			const key = SEA.opt.slow_leak ? await SEA.opt.slow_leak(pub, kind) : await settings.vkey(pub, kind);
			if (!key) {
				throw 'Invalid public key.';
			}
			let isValid = false;
			try {
				const signedBytes = kind.alg
					? settings.enc(typeof json.m === 'string' ? json.m : await shim.stringify(json.m))
					: await sha256(json.m);
				const buffer = shim.Buffer.from(
					kind.alg ? json.s.slice(kind.alg.length + 1) : json.s,
					opt.encode || 'base64'
				);
				const signature = new Uint8Array(buffer);
				isValid = await settings
					.sub(kind)
					.verify(
						kind.ver || { name: 'ECDSA', hash: { name: 'SHA-256' } },
						key,
						signature,
						new Uint8Array(signedBytes)
					);
				if (!isValid) {
					throw 'Signature did not match.';
				}
			} catch (error) {
				if (kind.alg) {
					throw error; // only P-256 has an older format to try
				}
				if (SEA.opt.fallback && hasOwn.call(SEA.opt, 'fallback')) {
					return await SEA.opt.fall_verify(data, pair, callback, opt);
				}
			}
			const message = isValid ? await settings.parse(json.m) : undefined;

			if (callback) {
				try {
					callback(message);
				} catch (error) {
					console.log(error);
				}
			}
			return message;
		} catch (error) {
			console.log(error); // e.g. signed by a different owner
			SEA.err = error;
			if (SEA.throw) {
				throw error;
			}
			if (callback) {
				callback();
			}
		}
	});

module.exports = SEA.verify;

// Caches imported public keys, because importing one for every check leaks memory in the
// native (ossl) crypto. Holds promises for up to 64 keys; the oldest makes room for a new one.
const knownKeys = new Map();
SEA.opt.slow_leak = (pub, kind) => {
	if (typeof pub !== 'string') {
		return;
	}
	const hit = knownKeys.get(pub);
	if (hit) {
		return hit;
	}
	kind = kind || settings.ecc(pub);
	if (!kind) {
		return;
	}
	if (knownKeys.size >= 64) {
		knownKeys.delete(knownKeys.keys().next().value);
	}
	const pending = Promise.resolve().then(() => settings.vkey(pub, kind));
	knownKeys.set(pub, pending);
	pending.catch(() => {
		if (knownKeys.get(pub) === pending) {
			knownKeys.delete(pub);
		}
	});
	return pending;
};

const seaOpt = SEA.opt;
// Verifies data written by old SEA versions, 'SEA{"m": message, "s": signature}'. The signature
// is tried as base64 (or opt.encode), then as utf8. Throws if nothing matches.
// Also leaves soul, key, value and state of the last message in SEA.opt.fall_*, which
// SEA.opt.unpack reads when it is called without a node.
SEA.opt.fall_verify = async function (data, pair, callback, opt) {
	const original = data || '';
	data = SEA.opt.unpack(data) || data;
	// Values in a user's graph need the prefix 'SEA' to be read as old data.
	if (data !== original && !SEA.opt.check(data)) {
		throw 'Signature did not match.';
	}
	const json = await settings.parse(data);
	const pub = typeof pair === 'string' ? pair : get(pair, 'pub');
	if (
		!json ||
		typeof json !== 'object' ||
		json.m === undefined ||
		typeof json.s !== 'string' ||
		!hasOwn.call(json, 'm') ||
		!hasOwn.call(json, 's')
	) {
		throw 'Signature did not match.';
	}
	const key = await SEA.opt.slow_leak(pub);
	if (!key) {
		throw 'Invalid public key.';
	}
	const parsed = await settings.parse(json.m);
	// Old versions hashed the parsed message, converted to text. That text is "[object Object]"
	// for every object, and old accounts published a signature of it with their `auth` record
	// ({ek: encrypted keys, s: salt}). So it proves nothing, and is never accepted. The login
	// checks such a record in another way: the keys in it must belong to the account.
	// Early in 2019 the message was a list, [soul, key, value, state]. That is still read.
	if (parsed + '' === '[object Object]') {
		throw 'Signature did not match.';
	}
	const hash = shim.Buffer.from(
		await shim.subtle.digest({ name: 'SHA-256' }, new shim.TextEncoder().encode(parsed))
	);
	let isValid;
	try {
		const buffer = shim.Buffer.from(json.s, opt.encode || 'base64');
		const signature = new Uint8Array(buffer);
		isValid = await (shim.ossl || shim.subtle).verify(
			{ name: 'ECDSA', hash: { name: 'SHA-256' } },
			key,
			signature,
			new Uint8Array(hash)
		);
		if (!isValid) {
			throw 'Signature did not match.';
		}
	} catch (error) {
		try {
			const buffer = shim.Buffer.from(json.s, 'utf8'); // signatures were once stored as utf8
			const signature = new Uint8Array(buffer);
			isValid = await (shim.ossl || shim.subtle).verify(
				{ name: 'ECDSA', hash: { name: 'SHA-256' } },
				key,
				signature,
				new Uint8Array(hash)
			);
		} catch (error) {
			isValid = false; // cannot be read as a signature
		}
		if (!isValid) {
			throw 'Signature did not match.';
		}
	}
	const message = await settings.parse(json.m);
	seaOpt.fall_soul = original['#'];
	seaOpt.fall_key = original['.'];
	seaOpt.fall_val = data;
	seaOpt.fall_state = original['>'];
	if (callback) {
		try {
			callback(message);
		} catch (error) {
			console.log(error);
		}
	}
	return message;
};
SEA.opt.fallback = 2;
	
}());