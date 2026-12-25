// HTTPS relay that also serves the examples folder. Used by test/panic/scale.js and speak.js as
// `require('gun/test/https/test')(port, file, onListening, inject)`, with the test certificate in this folder:
// self-signed, for localhost, valid until 2126. Its key is public, so never use it for anything else.
//   port         falls back to common hosting environment variables, then argv, then 8765
//   file         GUN storage location, 'data' by default
//   onListening  called once the server is up
//   inject       optional (content, request, response) => replacement content, or falsy to keep it
module.exports = function (port, file, onListening, inject) {
	port =
		port ||
		process.env.OPENSHIFT_NODEJS_PORT ||
		process.env.VCAP_APP_PORT ||
		process.env.PORT ||
		process.argv[2] ||
		8765;

	const fs = require('fs');
	const Gun = require(__dirname + '/../../');

	const server = require('https').createServer(
		{
			key: fs.readFileSync(__dirname + '/server.key'),
			cert: fs.readFileSync(__dirname + '/server.crt')
		},
		(request, response) => {
			// GUN's own requests are answered by Gun.serve
			if (Gun.serve(request, response)) {
				return;
			}
			let fileContent;
			try {
				fileContent = fs.readFileSync(require('path').join(__dirname + '/../../examples', request.url));
			} catch (e) {
				fileContent = fs.readFileSync(require('path').join(__dirname + '/../../examples', 'index.html'));
			}
			if (inject) {
				fileContent = inject(fileContent, request, response) || fileContent;
			}
			response.end(fileContent);
		}
	);

	Gun({
		file: file || 'data',
		web: server,
		localStorage: false
	});

	server.listen(port, onListening);

	console.log('Server started on port ' + port + ' with /gun');
};
