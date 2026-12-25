// GUN relay peer inside an Express app, with AXE.
// Usage: node examples/express.js [port] (or set PORT); the default port is 8765.

console.log('If module not found, install express globally `npm i express -g`!');
const port =
	process.env.OPENSHIFT_NODEJS_PORT ||
	process.env.VCAP_APP_PORT ||
	process.env.PORT ||
	process.argv[2] ||
	8765;
const express = require('express');
const Gun = require('..');
require('../axe');

const app = express();
app.use(Gun.serve);
app.use(express.static(__dirname));

const server = app.listen(port);
const gun = Gun({ file: 'data', web: server });

global.Gun = Gun; /// make global to `node --inspect` - debug only
global.gun = gun; /// make global to `node --inspect` - debug only

console.log('Server started on port ' + port + ' with /gun');
