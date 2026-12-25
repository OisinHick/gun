// Manual test client: writes sample data to the relay in http.js, for node-client.js to read.
// Run with `node test/server/node-write.js`.
const Gun = require('../../index');

const location = { host: 'localhost' };

const gun = Gun({ file: 'write.json', peers: ['http://' + location.host + ':8765/gun'] });

gun
	.get('data')
	.path('stuff')
	.put({ a: { data: 1 }, b: { data: 2 } });
