;(function(){

// One interface over the platform's crypto, for browsers and Node:
//   Buffer, crypto, subtle, ossl (Node only), random(length), TextEncoder, TextDecoder,
//   has, get(object, key), parse(text), stringify(value)
let crypto;
const SEA = require('./root');
const api = { Buffer: require('./buffer') };
const hasOwn = (api.has = Object.prototype.hasOwnProperty);
const empty = {};
// Reads an own property only, so data from peers cannot reach inherited (or polluted)
// prototype properties. Returns undefined if it is missing.
api.get = function (object, key) {
	let value;
	return object && (value = object[key]) !== undefined && hasOwn.call(object, key) ? value : undefined;
};

// Fallbacks with the callback(err, result) signature of lib/yson.js, which installs
// non-blocking versions. These run synchronously.
JSON.parseAsync =
	JSON.parseAsync ||
	function (text, callback, reviver) {
		let parsed;
		try {
			parsed = JSON.parse(text, reviver);
		} catch (error) {
			callback(error);
			return;
		}
		// Outside the try, or an error thrown by the callback would run it a second time.
		callback(undefined, parsed);
	};
JSON.stringifyAsync =
	JSON.stringifyAsync ||
	function (value, callback, replacer, space) {
		let text;
		try {
			text = JSON.stringify(value, replacer, space);
		} catch (error) {
			callback(error);
			return;
		}
		callback(undefined, text);
	};

// Promise versions of the two functions above.
api.parse = function (text, reviver) {
	return new Promise((resolve, reject) => {
		JSON.parseAsync(
			text,
			(err, parsed) => {
				if (err) {
					reject(err);
				} else {
					resolve(parsed);
				}
			},
			reviver
		);
	});
};
api.stringify = function (value, replacer, space) {
	return new Promise((resolve, reject) => {
		JSON.stringifyAsync(
			value,
			(err, text) => {
				if (err) {
					reject(err);
				} else {
					resolve(text);
				}
			},
			replacer,
			space
		);
	});
};

if (SEA.window) {
	api.crypto = SEA.window.crypto || SEA.window.msCrypto;
	api.subtle = (api.crypto || empty).subtle || (api.crypto || empty).webkitSubtle;
	api.TextEncoder = SEA.window.TextEncoder;
	api.TextDecoder = SEA.window.TextDecoder;
	api.random = (length) =>
		api.Buffer.from(api.crypto.getRandomValues(new Uint8Array(api.Buffer.alloc(length))));
}
if (!api.TextDecoder && typeof TextDecoder !== 'undefined') {
	api.TextDecoder = TextDecoder;
	api.TextEncoder = TextEncoder;
}
if (!api.TextDecoder) {
	const { TextEncoder, TextDecoder } = require('../lib/text-encoding');
	api.TextDecoder = TextDecoder;
	api.TextEncoder = TextEncoder;
}
if (!api.crypto) {
	try {
		crypto = require('crypto');
		// A bundle for browsers has an empty object here (see "browser" in package.json).
		if (typeof crypto.randomBytes !== 'function') {
			crypto = undefined;
			throw new Error('No Node crypto.');
		}
		Object.assign(api, { crypto, random: (length) => api.Buffer.from(crypto.randomBytes(length)) });
		// The WebCrypto built into Node (15 and later) knows all the curves. The package is only for
		// older versions.
		const builtIn =
			(crypto || empty).webcrypto || (typeof globalThis !== 'undefined' && globalThis.crypto) || empty;
		if (builtIn.subtle) {
			api.ossl = api.subtle = builtIn.subtle;
		} else {
			const { Crypto: WebCrypto } = require('@peculiar/webcrypto');
			api.ossl = api.subtle = new WebCrypto({ directory: 'ossl' }).subtle;
		}
	} catch (error) {
		// The package is optional: fall back to the WebCrypto built into Node or globalThis.
		const webcrypto =
			(crypto || empty).webcrypto || (typeof globalThis !== 'undefined' && globalThis.crypto) || empty;
		api.crypto = api.crypto || (webcrypto.subtle && webcrypto);
		api.ossl = api.subtle = webcrypto.subtle;
		if (!api.random && webcrypto.getRandomValues) {
			api.random = (length) =>
				api.Buffer.from(webcrypto.getRandomValues(new Uint8Array(api.Buffer.alloc(length))));
		}
		if (!api.subtle) {
			console.log('Please `npm install @peculiar/webcrypto` or add it to your package.json !');
		}
	}
}

module.exports = api;
	
}());