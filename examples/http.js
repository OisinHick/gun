// GUN relay peer with a static file server for this folder; `npm start` runs it.
//
// Usage: node examples/http.js [port]
// Environment: PORT, PEERS (comma separated URLs), WWW or PUBLIC_DIR (folder to serve), and
// HTTPS_KEY + HTTPS_CERT (file paths) for HTTPS on port 443, with TLS_MIN and TLS_CURVE.
// Exports the gun instance.

(function () {
	// The master process only starts a worker, and a new one when that exits (see lib/restart.js).
	if (require('cluster').isMaster) {
		return require('cluster').on('exit', require('./restart')).fork();
	}

	const GUN = require('../'); // in your own project: require('gun')
	const fs = require('fs');
	const env = process.env;
	const options = {};
	options.WWW = env.WWW || env.PUBLIC_DIR || __dirname;
	if (env.HTTPS_KEY && env.HTTPS_CERT) {
		options.key = fs.readFileSync(env.HTTPS_KEY);
		options.cert = fs.readFileSync(env.HTTPS_CERT);
		options.minVersion = env.TLS_MIN || 'TLSv1.2';
		const curve = env.TLS_CURVE || 'X25519MLKEM768:X25519:P-384:P-256'; // hybrid post-quantum key exchange first, then classic curves
		// Older OpenSSL versions do not know the hybrid curve; then use the Node.js default.
		try {
			require('tls').createSecureContext({ ecdhCurve: curve });
			options.ecdhCurve = curve;
		} catch (e) {}
		options.server = require('https').createServer(options, GUN.serve(options.WWW));
		// Send plain HTTP visitors on to HTTPS; ignore the error if port 80 cannot be used.
		require('http')
			.createServer((req, res) => {
				res.writeHead(301, { Location: 'https://' + req.headers.host + req.url }).end();
			})
			.listen(80)
			.on('error', () => {});
		options.port = 443;
	} else {
		options.server = require('http').createServer(GUN.serve(options.WWW));
	}
	// If the port cannot be used (80 may need root), fall back to 8765.
	const gun = GUN({
		peers: (env.PEERS || '').split(','),
		web: options.server
			.listen((options.port = options.port || env.PORT || process.argv[2] || 80))
			.once('error', () => {
				options.server.listen((options.port = 8765));
			})
	});

	console.log('Relay peer started! Open browser to your URL/IP.\nlocalhost:' + options.port + '/gun');
	module.exports = gun;
})();
