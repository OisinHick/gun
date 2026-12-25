// PANIC test: Alice saves one node with thousands of fields and waits for the acknowledgement.
// Then Dave must read the whole node from the server.
// Run with: mocha test/panic/large-nodes.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	each: 25000,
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
var dave = browsers.excluding(alice).pluck(1);

describe('Large nodes', function () {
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
						Gun({ file: env.i + 'data', peers, web: server, chunk: 1024 * 10 });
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
						const gun = Gun('http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
						window.ref = gun.get('a');
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Put', function () {
		return alice.run(
			function (test) {
				console.log('I AM ALICE');
				test.async();
				let i = test.props.each;
				const node = {};
				while (i--) {
					node['field' + i] = i;
				}
				const startedAt = Date.now();
				ref.put(node, function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					console.log('saved in', Date.now() - startedAt, 'ms');
					test.done();
				});
			},
			{ each: config.each }
		);
	});

	it('Get', function () {
		return dave.run(
			function (test) {
				console.log('I AM DAVE');
				test.async();
				const total = test.props.each;
				let timer;
				let found = 0;
				const giveUp = setTimeout(function () {
					clearInterval(timer);
					test.fail('Dave got only ' + found + ' of ' + total + ' fields.');
				}, 60 * 1000);
				ref.on(function () {});
				// A large node arrives in pieces, so look until it is complete.
				timer = setInterval(function () {
					const node = ref._.put || {};
					found = 0;
					for (let i = 0; i < total; i++) {
						if (node['field' + i] === i) {
							found++;
						}
					}
					if (found === total) {
						clearTimeout(giveUp);
						clearInterval(timer);
						test.done();
					}
				}, 500);
			},
			{ each: config.each }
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
