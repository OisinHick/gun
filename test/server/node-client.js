// Manual test client: connects to the relay in http.js and prints the data that node-write.js stores.
// Run with `node test/server/node-client.js`; it keeps listening until stopped.
const Gun = require('../../index');

const location = { host: 'localhost' };

const gun = Gun({ file: 'read.json', peers: ['http://' + location.host + ':8765/gun'] });

gun
	.get('data')
	.path('stuff')
	.map((value, field) => {
		console.log(field, '=', value);
	});

console.log('done... wait forever?');
