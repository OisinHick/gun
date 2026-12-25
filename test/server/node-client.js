// Manual test client: connects to the relay in http.js and prints the data node-write.js stores.
// Run with `node test/server/node-client.js`; it keeps listening until stopped.
const Gun = require('../../index');
const gun = Gun({ file: 'read.json', peers: ['http://localhost:8765/gun'] });

gun
	.get('data')
	.get('stuff')
	.map()
	.on((value, field) => {
		console.log(field, '=', value);
	});

console.log('Listening, stop with Ctrl+C.');
