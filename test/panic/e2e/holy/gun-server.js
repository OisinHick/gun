// The GUN server that grail.js starts, crashes and starts again. It joins the PANIC server as a
// client, so that the test can control it.

var panic = require('panic-client');
var ports = require('./ports');
var Gun = require('gun');
var gun = new Gun({
	file: 'delete-me.json'
});

var http = require('http');

var server = new http.Server(gun.wsp.server);

gun.wsp(server);

server.listen(ports.gun);

panic.server('http://localhost:' + ports.panic);
