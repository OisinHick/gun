// Compatibility check: current GUN must be able to read the 2020 storage format in test/rad/old2020json.
// Run with `node test/rad/2020and2021.js`; it throws if the data cannot be read.
var Gun = require('../../index');

var gun = Gun({ file: __dirname + '/old2020json' });

gun.get('test').once(function (data, key) {
	console.log(key, data);
	if (!data) {
		throw 'not compatible!';
	}
});
