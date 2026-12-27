// Minimal GUN relay on port 8765, for trying node-client.js (reads) and node-write.js (writes) against it.
// Run with `node test/server/http.js`.
const http = require('http');
const os = require('os');
const path = require('path');
const Gun = require('../../index');

const server = http.createServer(Gun.serve(__dirname)).listen(8765, '127.0.0.1', () => {
	console.log('Server started on port 8765 with /gun');
});
Gun({ file: path.join(os.tmpdir(), 'gun-test-server'), web: server, multicast: false, service: false });
