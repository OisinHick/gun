// GUN relay peer inside an Express app (version 4 or 5), with AXE.
//
// Usage: npm install express, then node examples/express.js [port] (or set PORT); the default port is 8765.
// Exports the gun instance.

const express = require('express');
const Gun = require('../'); // in your own project: require('gun')

const port = process.env.PORT || process.argv[2] || 8765;

const app = express();
app.use(Gun.serve); // gun.js, and the other files of GUN under /gun/
app.use(express.static(__dirname));

const server = app.listen(port, () => {
	console.log('Relay peer started on port ' + port + ' with /gun');
});

module.exports = Gun({ file: 'data', web: server });
