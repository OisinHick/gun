// Smallest GUN app for webpack: saves a value and logs every update of it.

define((require, exports, module) => {
	const Gun = require('gun');

	const gun = new Gun();

	gun
		.get('hello')
		.get('world')
		.put('from gun')
		.on((data, key) => console.log(data, key));
});
