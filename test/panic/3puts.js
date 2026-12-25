/*
Make sure that our writes are all saved by the other browser.
// Note: This test has many manual adjustments: Many features disabled, etc. consider some variations.
// The relay does not store anything, so the acks have to come from Carl's localStorage.
*/

var ip;
try {
	ip = require('ip').address();
} catch (e) {}
var config = {
	IP: ip || 'localhost',
	port: 8765,
	relays: 1,
	browsers: 2,
	puts: 1000,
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
var browsers = clients.excluding(relays);
var alice = browsers.pluck(1);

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
							require('gun/lib/fsrm')('', env.i + 'data');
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
							const peerPort = env.config.port + (i + 1);
							if (port != peerPort) {
								// ignore ourselves
								peers.push('http://' + env.config.IP + ':' + peerPort + '/gun');
							}
						}
						console.log(port, ' connect to ', peers);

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

						Gun({
							rad: false,
							localStorage: false,
							file: env.i + 'data',
							peers,
							web: server,
							axe: false
						});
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

	it(config.browsers + ' browser(s) have joined!', function () {
		require('./util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
		return browsers.atLeast(config.browsers);
	});

	it('Alice', function () {
		return alice.run(
			function () {
				window.ALICE = 1;
			},
			{ puts: config.puts }
		);
	});

	it('Browsers initialized gun!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						try {
							localStorage.clear();
						} catch (e) {}
						try {
							indexedDB.deleteDatabase('radata');
						} catch (e) {}
						const env = test.props;
						const gun = Gun({
							peers: 'http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun',
							localStorage: !window.ALICE
						});
						// Wait for the connection: Carl can only acknowledge writes that reach him as they happen.
						test.async();
						gun.on('hi', function (peer) {
							this.to.next(peer);
							test.done();
						});
						window.ref = gun.get('test');
						// A browser only stores and acknowledges nodes it listens to, so listen to every item.
						ref.map().on(function () {});
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Puts', function () {
		return alice.run(
			function (test) {
				let ackedCount;
				console.log('I AM ALICE');
				test.async();
				let i = test.props.puts;
				ackedCount = 0;
				while (i--) {
					save(i);
				}
				function save(i) {
					ref.get(i).put({ hello: 'world' }, function (ack) {
						if (ack.err) {
							test.fail(ack.err);
							return;
						}
						if (++ackedCount !== test.props.puts) {
							return;
						}
						console.log('all success', ackedCount);
						test.done();
					});
				}
			},
			{ puts: config.puts }
		);
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(function () {
			done();
		}, 1000);
	});

	after('Everything shut down.', function () {
		require('./util/open').cleanup();
		return relays.run(function () {
			process.exit();
		});
	});
});
