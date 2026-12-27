// Manual test client: writes sample data to the relay in http.js, for node-client.js to read.
// Run with `node test/server/node-write.js`.
const os = require('os');
const path = require('path');
const Gun = require('../../index');
const gun = Gun({
	file: path.join(os.tmpdir(), 'gun-test-write'),
	peers: ['http://localhost:8765/gun'],
	multicast: false
});

gun
	.get('data')
	.get('stuff')
	.put({ a: { data: 1 }, b: { data: 2 } });
