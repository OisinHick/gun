;(function(){

require('./base64');
// The Buffer used inside SEA. Mostly compatible with Node's 'safe-buffer'; used to
// convert between binary and 'hex' | 'utf8' | 'base64'.
// See documentation and validation for safe implementation in:
// https://github.com/feross/safe-buffer#update
const SeaArray = require('./array');
function SafeBuffer(...props) {
	console.warn('new SafeBuffer() is depreciated, please use SafeBuffer.from()');
	return SafeBuffer.from(...props);
}
SafeBuffer.prototype = Object.create(Array.prototype);
Object.assign(SafeBuffer, {
	// from(data, encoding): a string is decoded with 'utf8' (default), 'binary', 'hex' or
	// 'base64'; array-likes and ArrayBuffers are copied. Empty input returns undefined.
	from() {
		if (!Object.keys(arguments).length || arguments[0] == null) {
			throw new TypeError(
				'First argument must be a string, Buffer, ArrayBuffer, Array, or array-like object.'
			);
		}
		const input = arguments[0];
		let buffer;
		if (typeof input === 'string') {
			const encoding = arguments[1] || 'utf8';
			if (encoding === 'hex') {
				const bytes = input.match(/([\da-fA-F]{2})/g).map((byte) => parseInt(byte, 16));
				if (!bytes || !bytes.length) {
					throw new TypeError("Invalid first argument for type 'hex'.");
				}
				buffer = SeaArray.from(bytes);
			} else if (encoding === 'utf8' || encoding === 'binary') {
				// One element per UTF-16 code unit. Sharing this branch with 'binary' makes
				// regular strings behave like Node's Buffer when passed on to btoa (Mark).
				const length = input.length;
				const words = new Uint16Array(length);
				Array.from({ length }, (_, i) => (words[i] = input.charCodeAt(i)));
				buffer = SeaArray.from(words);
			} else if (encoding === 'base64') {
				const decoded = atob(input);
				const length = decoded.length;
				const bytes = new Uint8Array(length);
				Array.from({ length }, (_, i) => (bytes[i] = decoded.charCodeAt(i)));
				buffer = SeaArray.from(bytes);
			} else if (encoding === 'binary') {
				// Never reached: 'binary' is handled above. Kept from the old version,
				// which mishandled some btoa calls.
				buffer = SeaArray.from(input);
			} else {
				console.info('SafeBuffer.from unknown encoding: ' + encoding);
			}
			return buffer;
		}
		// Not a string: ArrayBuffer (byteLength) or array-like (length).
		const length = input.byteLength ? input.byteLength : input.length;
		if (length) {
			let bytes;
			if (input instanceof ArrayBuffer) {
				bytes = new Uint8Array(input);
			}
			return SeaArray.from(bytes || input);
		}
	},
	// Like safe-buffer's alloc, without encoding support.
	alloc(length, fill = 0) {
		return SeaArray.from(new Uint8Array(Array.from({ length }, () => fill)));
	},
	// Exists for Buffer compatibility; prefer alloc().
	allocUnsafe(length) {
		return SeaArray.from(new Uint8Array(Array.from({ length })));
	},
	// Joins an array of array-likes into one buffer.
	concat(arrays) {
		if (!Array.isArray(arrays)) {
			throw new TypeError('First argument must be Array containing ArrayBuffer or Uint8Array instances.');
		}
		return SeaArray.from(arrays.reduce((joined, item) => joined.concat(Array.from(item)), []));
	}
});
SafeBuffer.prototype.from = SafeBuffer.from;
SafeBuffer.prototype.toString = SeaArray.prototype.toString;

module.exports = SafeBuffer;
	
}());