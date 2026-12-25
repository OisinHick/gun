/*
This is the first in a series of basic networking correctness tests.
Each test itself might be dumb and simple, but built up together,
they prove desired end goals for behavior at scale.

1. (this file) When Alice saves data, acks should daisy chain back to her.
2. (this file) When Dave asks for data, Bob & Alice do not need to reply because it would be the same as Carl's reply.

Assume we have a 4 peer federated-like topology,

..B--C..
./....\.
A......D

Alice's data can be saved by more than just Bob.
Dave asking for the data should not flood him with more than necessary responses.
*/

var ip;
try {
	ip = require('ip').address();
} catch (e) {}
var config = {
	IP: ip || 'localhost',
	port: 8765,
	relays: 2,
	browsers: 2,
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
var bob = relays.pluck(1);
var carl = relays.excluding(bob).pluck(1);
var browsers = clients.excluding(relays);
var alice = browsers.pluck(1);
var dave = browsers.excluding(alice).pluck(1);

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
							const peerPort = env.config.port + (i + 1);
							if (port != peerPort) {
								// ignore ourselves
								peers.push('http://' + env.config.IP + ':' + peerPort + '/gun');
							}
						}

						if (process.env.ROD_PATH) {
							// currently fails because rod doesn't ack
							console.log('testing with rod');
							const rodProcess = require('child_process').spawn(process.env.ROD_PATH, [
								'start',
								'--port',
								port,
								'--sled-storage=false',
								'--peers',
								peers.join(',').replaceAll('http', 'ws')
							]);
							rodProcess.stdout.on('data', function (data) {
								console.log(data.toString());
							});
							rodProcess.stderr.on('data', function (data) {
								console.log(data.toString());
							});
							test.done();
							return;
						}

						console.log(port, ' connect to ', peers);
						// Note: test with AXE on & off.
						const gun = Gun({ file: env.i + 'data', peers, web: server, axe: false });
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
		browsers.each(function (client, id) {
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
				let ackCount;
				console.log('I AM ALICE');
				test.async();
				let wantedAcks = test.props.acks;
				const acks = {};
				wantedAcks = wantedAcks < 2 ? 2 : wantedAcks; // at least 2 acks.
				ref.put(
					{ hello: 'world' },
					function (ack) {
						acks[ack['#']] = 1; // uniquely list all the ack IDs.
						ackCount = Object.keys(acks).length;
						if (ackCount >= wantedAcks) {
							// when there are enough
							setTimeout(function () {
								test.done(); // confirm test passes
								countWireMessages(); // start sniffing for future tests
							}, 1000 * 2);
						}
					},
					{ acks: wantedAcks, ok: wantedAcks * 10 }
				); // TODO: Upon breaking change (> 2020) update this test with the deprecated `acks` behavior.

				function countWireMessages() {
					// for the future tests, track how many wire messages are heard/sent.
					ref.hear = ref.hear || [];
					const mesh = ref.back('opt.mesh');
					const originalHear = mesh.hear;
					mesh.hear = function (raw, peer) {
						originalHear(raw, peer);
						ref.hear.push(raw);
					};

					const peers = ref.back('opt.peers');
					Object.keys(peers).forEach(function (peer) {
						peer = peers[peer];
						peer.say = function (raw) {
							(ref.say || (ref.say = [])).push(raw); // add to count.
							peer.wire.send(raw);
						};
					});
				}
			},
			{ acks: config.relays }
		);
	});

	it('Get', function () {
		/*
			Here is the recursive rule for GET, keep replying while hashes mismatch.
			1. Receive a GET message.
			2. If it has a hash, and if you have a thing matching the GET, then see if the hashes are the same, if they are then don't ACK, don't relay, end. (Tho subscribe them)
			3. If you would have the thing but do not, then ACK that YOU have nothing.
			4. If you have a thing matching the GET or an ACK for the GET's message, add the hash to the GET message, and ACK with the thing or ideally the remaining difference.
			5. Pick ?3? OTHER peers preferably by priority that they have got the thing, send them the GET, plus to all "up" peers.
			6. If no ACKs you are done, end. (Or sample other peers until confident)
			7. If you get ACKs back to the GET with things and different hashes, optionally merge into the thing you have GOT and update the hash.
			8. Go to 4.
			// Deduplicated reply hashes cannot be global, they need to be request specific to avoid other bugs.
		*/
		return dave.run(
			function (test) {
				let timer;
				console.log('I AM DAVE');
				test.async();
				let replyCount = 0;
				ref.hear = ref.hear || [];
				const mesh = ref.back('opt.mesh');
				const originalHear = mesh.hear;
				mesh.hear = function (raw, peer) {
					// hijack listener
					const msg = JSON.parse(raw);
					originalHear(raw, peer);
					ref.hear.push(msg);

					// count how many acks our GET gets.
					if (msg.put) {
						++replyCount;
					}
				};
				ref.get(function (ack) {
					// GET data
					// reject any wrong data.
					if (!ack.put || ack.put.hello !== 'world') {
						return;
					}
					// because the data is the same on all peers,
					// we should only get 1 ack because the others dedup off the 1st ACK's hash.
					if (replyCount > 1) {
						return too_many_acks;
					}

					clearTimeout(timer);
					timer = setTimeout(test.done, 1000);
				});
			},
			{ acks: config.relays }
		);
	});

	it('DAM', function () {
		return alice.run(
			function (test) {
				test.async();
				// Alice should hear the GET
				if (ref.hear.length > 1) {
					return heard_to_much;
				}
				// But should not reply because their reply hash dedups with an earlier reply that was added to the GET.
				if (ref.say) {
					return said_too_much;
				}
				test.done();
			},
			{ acks: config.relays }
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
