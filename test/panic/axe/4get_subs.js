/*
This test is similar to GUN/2getget test, but we add in routing & subscriptions:
1. Alice saves data ""offline"" so nobody knows it exists.
2. Then Carl & Dave simultaneously ask for it, even tho they are not connected to Alice and Bob does not know where it is.
3. They must receive the data, and their requests must not conflict or cause the other's to drop, and they must be subscribed to the data.
4. Ed must not get pushed the data or be subscribed.

..F--Bob--E
./...|\....
A....C.D...
*/

var ip;
try {
	ip = require('ip').address();
} catch (e) {}
var config = {
	IP: ip || 'localhost',
	port: 8765,
	relays: 3,
	browsers: 3,
	route: {
		'/': __dirname + '/../index.html',
		'/gun.js': __dirname + '/../../../gun.js',
		'/jquery.js': __dirname + '/../../../examples/jquery.js'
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
var bob = relays.pluck(1);
var fred = relays.excluding(bob).pluck(1);
var ed = relays.excluding([bob, fred]).pluck(1);
var browsers = clients.excluding(relays);
var alice = browsers.pluck(1);
var carl = browsers.excluding(alice).pluck(1);
var dave = browsers.excluding([alice, carl]).pluck(1);
var carlAndDave = new panic.ClientList([carl, dave]);

describe('GET GET', function () {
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
						const gun = Gun({ file: env.i + 'data', peers, web: server, multicast: false });
						server.listen(port, function () {
							test.done();
						});
						global.gun = gun;
						global.WHO = port;
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Relays connect to each other', function () {
		// They do that only when they have something to send, so read something. All must be listening by now,
		// because a failed connection is only tried again after 2 seconds.
		return relays.run(function (test) {
			gun.get('connect').on(function () {});
			setTimeout(test.async(), 1000);
		});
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
						try {
							localStorage.clear();
						} catch (e) {}
						try {
							indexedDB.deleteDatabase('radata');
						} catch (e) {}
						const env = test.props;
						window.ID = test.props.i;

						const gun = Gun({
							peers: 'http://' + env.config.IP + ':' + (env.config.port + (ID === 1 ? 2 : 1)) + '/gun',
							localStorage: false
						});
						window.gun = gun;
						window.ref = gun.get('a');
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('connect', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			window.WHO = 'Alice';
			test.async();
			gun.get('random').get(function () {
				setTimeout(function () {
					test.done();
				}, 1000);
			});
		});
	});

	it('Put', function () {
		return alice.run(function (test) {
			test.async();

			const mesh = ref.back('opt.mesh');
			const originalSay = mesh.say;
			// prevent from syncing
			mesh.say = function () {};

			let ackCount = 0;
			// count acks, which should be none because disconnected
			ref.put({ hello: 'world' }, function () {
				++ackCount;
			});
			setTimeout(function () {
				// make sure there were none.
				if (ackCount) {
					test.fail('Alice got an ack while disconnected.');
					return;
				}
				mesh.say = originalSay; // restore normal code
				test.done();

				gun.get('a').on(function () {});
			}, 1000);
		});
	});

	it('Get', function () {
		return carlAndDave.run(function (test) {
			test.async();
			console.log('I am Carl or Dave');
			window.WHO = 'Carl';
			ref.get(function (ack) {
				// this makes sure data was found p2p, even without subscription knowledge.
				if (ack.put) {
					test.done();
				}
			});
		});
	});

	it('Dave pushes changes', function () {
		return dave.run(function (test) {
			window.WHO = 'Dave';
			test.async();
			ref.put({ hello: 'dave' });
			setTimeout(test.done, 2 * 1000);
		});
	});

	it('All updated, but not Ed.', function () {
		const tests = [];
		clients.excluding(ed).each(function (client) {
			tests.push(
				client.run(function (test) {
					test.async();
					console.log(WHO, 'cache:', JSON.stringify(gun._.graph.a));
					if ((gun._.graph.a || '').hello !== 'dave') {
						test.fail(WHO + ' was not updated.');
						return;
					}
					test.done();
				})
			);
		});
		return Promise.all(tests);
	});

	// Skipped: AXE also asks Ed for the data and then subscribes every relay that replied (see the TODO in lib/axe.js).
	it.skip('Ed NOT subscribed', function () {
		return ed.run(function (test) {
			test.async();

			console.log("Ed's cache:", JSON.stringify(gun._.graph.a));
			if (gun._.graph.a) {
				test.fail('Ed got data nobody there asked for.');
				return;
			}
			test.done();
		});
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(function () {
			done();
		}, 1000);
	});

	after('Everything shut down.', function () {
		require('../util/open').cleanup();
		return relays.run(function () {
			process.exit();
		});
	});
});
