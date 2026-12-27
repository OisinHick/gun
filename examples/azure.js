// GUN relay peer that keeps its data in Azure Blob Storage (lib/azure.js).
//
// Usage: npm install @azure/storage-blob, then node examples/azure.js [port]
// Environment: PORT, PEERS (comma separated URLs), and for Azure either
// AZURE_STORAGE_CONNECTION_STRING, or AZURE_STORAGE_ACCOUNT_NAME + AZURE_STORAGE_ACCOUNT_KEY,
// with AZURE_STORAGE_CONTAINER_NAME (default 'gun-data') and AZURE_BLOB_PREFIX (default 'radata').
// Exports the gun instance.

const GUN = require('../'); // in your own project: require('gun')
require('../lib/azure'); // in your own project: require('gun/lib/azure')

const env = process.env;
const port = env.PORT || process.argv[2] || 8765;
const serveFiles = GUN.serve(__dirname);
const server = require('http').createServer((req, res) => {
	if (req.url === '/health') {
		res.writeHead(200, { 'Content-Type': 'application/json' });
		return res.end(JSON.stringify({ status: 'ok', uptime: process.uptime() }));
	}
	serveFiles(req, res);
});

const gun = GUN({
	peers: (env.PEERS || '').split(',').filter(Boolean),
	web: server.listen(port),
	// Without a disk cache: every read comes from Azure. Leave `rfs` out to keep a copy on disk.
	rfs: false,
	azure: {
		containerName: env.AZURE_STORAGE_CONTAINER_NAME || 'gun-data',
		prefix: env.AZURE_BLOB_PREFIX || 'radata'
	}
});

console.log('Relay peer started on port ' + port + ' with /gun, stored in Azure Blob Storage.');
module.exports = gun;
