// Minimal GUN relay on port 8765, for trying node-client.js (reads) and node-write.js (writes) against it.
// Run with `node test/server/http.js`.
const http = require('http');
const Gun = require('../../index');

const server = http.createServer(Gun.serve(__dirname)).listen(8765, () => {
	console.log('Server started on port 8765 with /gun');
});
Gun({ file: 'http.json', web: server });
