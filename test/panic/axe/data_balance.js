/**
 * AXE test data balance
 * What we want here: (1) Superpeer and (n) peers
 *  - The peers receives only the requested data.
 *  - If the Superpeer crash, must recreate all subscriptions and update the peers.
 *  - If some peer crash or go offline, when connected again must receive the changes made by others while out.
 */
// Run with: mocha test/panic/axe/data_balance.js

const setup = require('../util/setup')({ relays: 2, browsers: 2, page: 'test/panic/axe/index.html' });
const { config, relays, browsers } = setup;
const relay = relays.pluck(1);
const relay2 = relays.excluding(relay).pluck(1);
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);

describe('Data sync AXE Test!', function () {
	this.timeout(5 * 60 * 1000);

	setup.joinRelays();

	it('GUN started!', function () {
		return setup.startGun(relay, { peers: [] }, { i: 1 });
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		localStorage.clear();
		// Without a list of its own, gun/axe.js gets one of public relays, and the test would talk to them.
		localStorage.peers = test.props.config.relayURL;
		const env = test.props;
		const gun = (window.gun = Gun({
			peers: [env.config.relayURL],
			// The tabs may share one localStorage, so every browser needs its own file.
			file: (window.file = 'browser' + env.i),
			RTCPeerConnection: false, // only the relay may connect the browsers
			wait: 1000
		}));
		window.ref = gun.get('holy').get('grail');
	});

	it('Wait for Alice and Bob...', function (done) {
		setTimeout(done, 1000);
	});

	it('Alice Write: Hi Bob!', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			ref.once(function () {
				// once() comes first because it subscribes. Without it, Alice would later read her own old value from
				// localStorage after Bob has changed it.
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
					// The old value can also come from Alice's localStorage, when Bob's change has not reached her.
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
		return relay.run(function () {
			process.exit(0);
		});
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
		// On the same port and with the same data.
		return setup.startGun(relay2, { peers: [] }, { i: 1 });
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

	setup.finish();
});
