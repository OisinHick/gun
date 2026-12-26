/**
 * AXE test data balance
 * What we want here: (1) Superpeer and (n) peers
 *  - The peers receives only the requested data.
 *  - If the Superpeer crash, must recreate all subscriptions and update the peers.
 *  - If some peer crash or go offline, when connected again must receive the changes made by others while out.
 */
var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 2,
	browsers: 2,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../../gun.js',
		'/gun/axe.js': __dirname + '/../../../axe.js',
		'/gun/lib/webrtc.js': __dirname + '/../../../lib/webrtc.js',
		'/gun/lib/radix.js': __dirname + '/../../../lib/radix.js',
		'/jquery.js': __dirname + '/../../../examples/jquery.js'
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
var server = servers.pluck(1);
var server2 = servers.excluding(server).pluck(1);
var browsers = clients.excluding(servers);
var alice = browsers.pluck(1);
var bob = browsers.excluding(alice).pluck(1);

describe('Data sync AXE Test!', function () {
	console.time('TOTAL TEST TIME');
	this.timeout(5 * 60 * 1000);

	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('GUN started!', function () {
		return server.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('gun/lib/fsrm')('', env.i + 'dataaxe');
				} catch (e) {}
				try {
					require('gun/lib/fsrm')('', env.i + 1 + 'dataaxe');
				} catch (e) {}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = require('gun');
				require('gun/axe');
				Gun({
					file: env.i + 'dataaxe',
					web: server
				});
				server.listen(port, function () {
					test.done();
				});
			},
			{ i: 1, config }
		);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		require('../util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
		return browsers.atLeast(config.browsers);
	});

	it('Browsers initialized gun!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						localStorage.clear();
						// Without a list of its own, gun/axe.js gets one of public relays, and the test would talk to them.
						localStorage.peers = 'http://' + test.props.config.IP + ':' + (test.props.config.port + 1) + '/gun';
						const env = test.props;
						const gun = (window.gun = Gun({
							peers: ['http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun'],
							// The tabs may share one localStorage, so every browser needs its own file.
							file: (window.file = 'browser' + env.i),
							RTCPeerConnection: false, // only the relay may connect the browsers
							wait: 1000
						}));
						window.ref = gun.get('holy').get('grail');
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Wait for Alice and Bob...', function (done) {
		setTimeout(done, 1000);
	});

	it('Alice Write: Hi Bob!', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			ref.once(function () {
				// TODO: Need `.once` first for subscription. If Alice do a `.put` before a `.once`, Alice will get old data from localStorage if Bob update
				ref.put('Hi Bob!', function (ack) {
					console.log(ack);
					setTimeout(test.done, 10000);
				});
			});
		});
	});

	it('Bob receive ONCE from Alice: Hi Bob!', function () {
		return bob.run(function (test) {
			console.log('I AM BOB');
			test.async();
			ref.once(function (data) {
				if (data === 'Hi Bob!') {
					console.log('[OK] Bob receive the question: ', data);
					return test.done();
				} else {
					const err =
						'[FAIL] Bob MUST receive: Hi Bob! but receive: ' +
						data +
						' Storage: ' +
						localStorage.getItem(file);
					return test.fail(err);
				}
			});
		});
	});

	it('Bob Write response: Hi Alice!', function () {
		return bob.run(function (test) {
			test.async();
			ref.put('Hi Alice!', function (ack) {
				console.log('[OK] Bob Write response: Hi Alice!', JSON.stringify(ack));
				setTimeout(test.done, 2000);
			});
		});
	});

	it('Alice Read response from Bob: Hi Alice!', function () {
		return alice.run(function (test) {
			test.async();
			ref.once(function (data) {
				if (data === 'Hi Alice!') {
					console.log('[OK] Alice receive the response: ', data);
					return test.done();
				} else {
					// TODO: not sure about this: the value may come from localStorage while Bob changed the data.
					const err = '[FAIL] Alice receive wrong response: "' + data + '" and must be "Hi Alice!"';
					return test.fail(err);
				}
			});
		});
	});

	it('Bob Write in some data, Alice not subscribed', function () {
		return bob.run(function (test) {
			test.async();
			gun
				.get('bob')
				.get('mine')
				.put('Alice dont want this data!', function () {
					setTimeout(test.done, 2000);
				});
		});
	});

	it('Alice not subscribed. Must NOT receive data from Bob', function () {
		return alice.run(function (test) {
			test.async();
			// Must be empty, because Alice has no subscription to this node.
			const bobData = (JSON.parse(localStorage.getItem(file)) || '').bob;
			if (bobData) {
				const err = '[FAIL] Alice receive not subscribed data: ' + JSON.stringify(bobData);
				return test.fail(err);
			} else {
				console.log('[OK] Alice Read must NOT receive data from Bob: ', bobData);
				return test.done();
			}
		});
	});

	it('Alice subscription Bob data with ONCE, MUST receive', function () {
		return alice.run(function (test) {
			test.async();
			gun.get('bob').once(function (data) {
				if (data) {
					console.log('[OK] Alice receive the value: ', JSON.stringify(data));
					return test.done();
				} else {
					const err = '[FAIL] Alice receive the value: ' + data;
					return test.fail(err);
				}
			});
		});
	});

	it('Bob Write in some data. Now Alice is subscribed.', function () {
		return bob.run(function (test) {
			test.async();
			gun
				.get('bob')
				.get('mine')
				.put('Alice WANT this data now!', function () {
					setTimeout(test.done, 2000);
				});
		});
	});

	it('Alice must receive updates from Bob node', function () {
		return alice.run(function (test) {
			test.async();
			if (gun._.graph.bob && gun._.graph.bob.mine === 'Alice WANT this data now!') {
				console.log('[OK] GRAPH: ', JSON.stringify(gun._.graph.bob));
				test.done();
			} else {
				const err = '[FAIL] GRAPH: ' + JSON.stringify(gun._.graph.bob);
				test.fail(err);
			}
		});
	});

	it('Server has crashed!', function () {
		return server.run(
			function () {
				process.exit(0);
			},
			{ i: 1, config }
		);
	});

	it('Wait...', function (done) {
		setTimeout(done, 2000);
	});

	it('Alice update the data (superpeer crashed yet).', function () {
		return alice.run(
			function (test) {
				const env = test.props;
				test.async();
				// Nobody may answer on the port of the crashed server.
				const socket = new WebSocket('ws://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
				socket.onopen = function () {
					test.fail('Server did not crash.');
				};
				socket.onerror = function () {
					ref.put('Superpeer? Where are you?', function () {
						setTimeout(test.done, 100);
					});
				};
			},
			{ config }
		);
	});

	it("Bob can't see what Alice change because Superpeer is out.", function () {
		return bob.run(function (test) {
			test.async();
			ref.once(function (data) {
				if (data !== 'Superpeer? Where are you?') {
					console.log('[OK] Bob have old data: ', data);
					return test.done();
				} else {
					const err = '[FAIL] Bob MUST not receive: "Superpeer? Where are you?", but receive: ' + data;
					return test.fail(err);
				}
			});
		});
	});

	it('Superpeer come started again!', function () {
		return server2.run(
			function (test) {
				const env = test.props;
				test.async();
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = require('gun');
				require('gun/axe');
				Gun({
					file: env.i + 'dataaxe',
					web: server
				});
				server.listen(port, function () {
					test.done();
				});
			},
			{ i: 1, config }
		);
	});

	it('Wait sync...', function (done) {
		setTimeout(done, 5000);
	});

	it('Bob now receive what Alice change because Superpeer is on.', function () {
		return bob.run(function (test) {
			test.async();
			ref.once(function (data) {
				if (data === 'Superpeer? Where are you?') {
					console.log('[OK] Bob has the new data: ', data);
					return test.done();
				} else {
					const err = '[FAIL] Bob MUST receive: "Superpeer? Where are you?", but receive: ' + data;
					return test.fail(err);
				}
			});
		});
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(function () {
			done();
		}, 1000);
	});
	after('Everything shut down.', function () {
		if (!require('../util/open').cleanup()) {
			browsers.run(function () {
				setTimeout(function () {
					location.reload();
				}, 15 * 1000);
			});
		}
		console.timeEnd('TOTAL TEST TIME');
		return servers.run(function () {
			process.exit();
		});
	});
});
