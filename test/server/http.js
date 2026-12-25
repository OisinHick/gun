// Minimal GUN relay on port 8765, for trying node-client.js (reads) and node-write.js (writes) against it.
// Run with `node test/server/http.js`.
// BUG: gun.wsp() is not part of current GUN (only the deprecated lib/wsp.js set it), so this throws.

const http = require('http');

const Gun = require('../../index');
const gun = Gun({
	file: 'http.json'
});

const server = http.createServer((req, res) => {});
gun.wsp(server);
server.listen(8765);

console.log('Server started on port ' + 8765 + ' with /gun');
