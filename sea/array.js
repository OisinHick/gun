;(function(){

require('./base64');
// An Array of byte values whose .toString(encoding, start, end) accepts
// 'utf8' (default, one character per byte), 'hex' or 'base64'.
function SeaArray() {}
Object.assign(SeaArray, { from: Array.from });
SeaArray.prototype = Object.create(Array.prototype);
SeaArray.prototype.toString = function (encoding, start, end) {
	encoding = encoding || 'utf8';
	start = start || 0;
	const length = this.length;
	if (encoding === 'hex') {
		const buf = new Uint8Array(this);
		return [...Array(((end && end + 1) || length) - start).keys()]
			.map((i) => ('0' + buf[i + start].toString(16)).slice(-2))
			.join('');
	}
	if (encoding === 'utf8') {
		return Array.from({ length: (end || length) - start }, (_, i) =>
			String.fromCharCode(this[i + start])
		).join('');
	}
	if (encoding === 'base64') {
		// btoa() calls this.toString() itself, i.e. the 'utf8' branch above.
		return btoa(this);
	}
};
module.exports = SeaArray;
	
}());