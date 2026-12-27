// PANIC test: Alice saves config.puts small nodes at once; every one must be acknowledged.
// Run with: mocha test/panic/bulkimport.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	puts: 1000,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};

var panic = require('panic-server');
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
	clients: Array(config.servers)
		.fill()
		.map(function (unused, i) {
			return {
				type: 'node',
				port: config.port + (i + 1)
			};
		}),
	panic: 'http://' + config.IP + ':' + config.port
});

var servers = clients.filter('Node.js');
var browsers = clients.excluding(servers);
var alice = browsers.pluck(1);

describe('Put ACK', function () {
	this.timeout(10 * 60 * 1000);

	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('GUN started!', function () {
		const tests = [];
		let i = 0;
		servers.each(function (client) {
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
						const Gun = require('gun');
						const peers = [];
						let i = env.config.servers;
						while (i--) {
							const peerPort = env.config.port + (i + 1);
							if (port != peerPort) {
								// ignore ourselves
								peers.push('http://' + env.config.IP + ':' + peerPort + '/gun');
							}
						}
						console.log(port, ' connect to ', peers);
						Gun({ file: env.i + 'data', peers, web: server });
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
						const gun = Gun(env.config.relayURL);
						window.ref = gun.get('test');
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
		return servers.run(function () {
			process.exit();
		});
	});
});

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { puts: 1000 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);

describe('Put ACK', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;
		const gun = Gun(env.config.relayURL);
		window.ref = gun.get('test');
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

	setup.finish();
});
