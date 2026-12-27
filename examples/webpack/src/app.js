// Smallest GUN app for webpack: saves a value, and logs every update of it in the console. It has no peers;
// give Gun() the address of a relay to share the data.

const Gun = require('gun');

const gun = Gun();

gun
	.get('hello')
	.get('world')
	.put('from gun')
	.on((data, key) => console.log(data, key));
