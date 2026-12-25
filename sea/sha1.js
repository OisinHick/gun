;(function(){

// SHA-1 of the given bytes. Only used for SEA.keyid, whose PGPv4 format requires it.
const shim = require('./shim');
const subtle = shim.subtle;
const ossl = shim.ossl ? shim.ossl : subtle;
const sha1hash = (bytes) => ossl.digest({ name: 'SHA-1' }, new Uint8Array(bytes));
module.exports = sha1hash;
	
}());