/*
If Alice calls Bob and Bob calls Alice, 2 connections will be formed, which wastes bandwidth. This test checks for that and deduplicates the connections.
*/

var ip;
try {
	ip = require('ip').address();
} catch (e) {}
var config = {
	IP: ip || 'localhost',
	port: 8765,
	relays: 3,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};

var panic;
try {
	panic = require('panic-server');
} catch (e) {
	console.log('PANIC not installed! `npm install panic-server panic-manager panic-client`');
}

panic
	.server()
	.on('request', function (req, res) {
		if (config.route[req.url]) {
			require('fs').createReadStream(config.route[req.url]).pipe(res);
		}
	})
	.listen(config.port);

var clients = panic.clients;
var manager = require('panic-manager')();

manager.start({
	clients: Array(config.relays)
		.fill()
		.map(function (unused, i) {
			return {
				type: 'node',
				port: config.port + (i + 1)
			};
		}),
	panic: 'http://' + config.IP + ':' + config.port
});

var relays = clients.filter('Node.js');

describe('Put ACK', function () {
	this.timeout(10 * 60 * 1000);

	it('Relays have joined!', function () {
		return relays.atLeast(config.relays);
	});

	it('GUN started!', function () {
		const tests = [];
		let i = 0;
		relays.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						test.async();
						try {
							require('fs').unlinkSync(env.i + 'data');
						} catch (e) {}
						try {
							require('gun/lib/fsrm')(env.i + 'data');
						} catch (e) {}
						const server = require('http').createServer(function (req, res) {
							res.end('I am ' + env.i + '!');
						});
						const port = env.config.port + env.i;
						let Gun;
						try {
							Gun = require('gun');
						} catch (e) {
							console.log(
								'GUN not found! You need to link GUN to PANIC. Nesting the `gun` repo inside a `node_modules` parent folder often fixes this.'
							);
						}
						const peers = [];
						let i = env.config.relays;
						while (i--) {
							// make sure to connect to self/same.
							const peerPort = env.config.port + (i + 1);
							peers.push('http://' + env.config.IP + ':' + peerPort + '/gun');
						}
						global.peerID = String.fromCharCode(64 + env.i);
						console.log(env.i, port, ' connect to ', peers);

						if (process.env.ROD_PATH) {
							console.log('testing with rod');
							const args = ['start', '--port', port, '--sled-storage=false'];
							if (peers.length) {
								args.push('--peers=' + peers.join(',').replaceAll('http', 'ws'));
							}
							const rodProcess = require('child_process').spawn(process.env.ROD_PATH, args);
							rodProcess.stdout.on('data', function (data) {
								console.log(data.toString());
							});
							rodProcess.stderr.on('data', function (data) {
								console.log(data.toString());
							});
							test.done();
							return;
						}
						// TODO what should gun be when testing on rod?
						const gun = Gun({ file: env.i + 'data', pid: peerID, peers, web: server });
						global.gun = gun;
						server.listen(port, function () {
							test.done();
						});
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Drop duplicates', function () {
		const tests = [];
		let i = 0;
		relays.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						test.async();
						const peers = gun.back('opt.peers');

						// connections are lazy, so trigger a read. A feature, tho also a bug in this case, should probably have its own tests to determine if this ought be intended or not.
						gun.get('test').on(function (data) {});

						setTimeout(function () {
							let duplicate;
							const pids = [];
							const connectionCounts = {};
							Object.keys(peers).forEach(function (peer) {
								peer = peers[peer];
								pids.push(peer.pid);
								duplicate =
									duplicate || (connectionCounts[peer.pid] = (connectionCounts[peer.pid] || 0) + 1) - 1;
							});
							console.log(peerID, 'connected to:', pids);
							if (pids.length > 2 || duplicate) {
								console.log('FAIL: too_many_connections');
								too_many_connections;
								return;
							}
							test.done();
						}, 2000);
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(function () {
			done();
		}, 1);
	});

	after('Everything shut down.', function () {
		require('../util/open').cleanup();
		return relays.run(function () {
			process.exit();
		});
	});
});
