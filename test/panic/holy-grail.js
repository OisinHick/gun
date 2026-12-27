// PANIC test "the holy grail": full recovery after everything fails.
// Alice and Bob share a value; the relay crashes and its data is wiped; both write conflicting
// values while offline and reload. When a new relay starts, both must end with the same value.
// Set ROD_PATH to test with the Rust relay ("rod") instead of the Node.js one.
// Run with: mocha test/panic/holy-grail.js

const setup = require('./util/setup')({ relays: 2, browsers: 2 });
const { config, relays, browsers } = setup;
const relay = relays.pluck(1);
const spawn = relays.excluding(relay).pluck(1);
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);
const again = {};

describe('The Holy Grail Test!', function () {
	this.timeout(5 * 60 * 1000);

	setup.joinRelays();

	it('GUN started!', function () {
		return setup.startGun(relay, { peers: [] }, { i: 1 });
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		window.ENV = test.props;
	});

	it('Write initial value', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			const env = window.ENV;
			const gun = Gun({
				peers: [env.config.relayURL],
				file: 'alicedata'
			});
			window.ref = gun.get('holy').get('grail');
			ref.put('value');
			setTimeout(test.async(), 2000);
		});
	});

	it('Read initial value', function () {
		return bob.run(function (test) {
			console.log('I AM BOB');
			const env = window.ENV;
			const gun = Gun({
				peers: [env.config.relayURL],
				file: 'bobdata'
			});
			window.ref = gun.get('holy').get('grail');
			test.async();
			ref.on(function (data) {
				if (data === 'value') {
					return test.done();
				}
			});
		});
	});

	it('Relay has crashed and been wiped!', function () {
		return relay.run(function () {
			require('fs').rmSync('1data', { recursive: true });
			process.exit(0);
		});
	});

	it('Wait...', function (done) {
		setTimeout(done, 2000);
	});

	it('Alice conflicted.', function () {
		return alice.run(
			function (test) {
				const env = test.props;
				test.async();
				// Nobody may answer on the port of the crashed relay.
				const socket = new WebSocket('ws://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
				socket.onopen = function () {
					test.fail('Relay did not crash.');
				};
				socket.onerror = function () {
					ref.put('Alice');
					setTimeout(test.done, 100);
				};
			},
			{ config }
		);
	});

	it('Bob conflicted.', function () {
		return bob.run(
			function (test) {
				const env = test.props;
				test.async();
				// Nobody may answer on the port of the crashed relay.
				const socket = new WebSocket('ws://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
				socket.onopen = function () {
					test.fail('Relay did not crash.');
				};
				socket.onerror = function () {
					ref.put('Bob');
					setTimeout(test.done, 2000);
				};
			},
			{ config }
		);
	});

	it('Alice reloading.', function () {
		return alice.run(function () {
			location.reload();
		});
	});

	it('Got Alice.', function () {
		again.alice = browsers.excluding(new setup.ClientList([alice, bob])).pluck(1);
		return again.alice.atLeast(1);
	});

	it('Wait for Bob...', function (done) {
		setTimeout(done, 1000);
	});

	it('Bob reloading.', function () {
		return bob.run(function () {
			location.reload();
		});
	});

	it('Got Bob.', function () {
		again.bob = browsers.excluding(new setup.ClientList([alice, bob, again.alice])).pluck(1);
		return again.bob.atLeast(1);
	});

	it('GUN spawned!', function () {
		return setup.startGun(spawn, { peers: [] }, { i: 2 });
	});

	it('Browsers ready!', function () {
		// Their localStorage is not cleared.
		return setup.runEach(new setup.ClientList([again.alice, again.bob]), function (test) {
			window.ENV = test.props;
		});
	});

	it('Alice re-initialized gun!', function () {
		return again.alice.run(function () {
			const env = window.ENV;
			const gun = Gun({
				peers: [env.config.relayURLs[1]],
				file: 'alicedata'
			});
			window.ref = gun.get('holy').get('grail');
		});
	});

	it('Bob re-initialized gun!', function () {
		return again.bob.run(function () {
			const env = window.ENV;
			const gun = Gun({
				peers: [env.config.relayURLs[1]],
				file: 'bobdata'
			});
			window.ref = gun.get('holy').get('grail');
		});
	});

	it('Alice conflict.', function () {
		return again.alice.run(function (test) {
			test.async();
			ref.on(function (data) {
				window.stay = data;
				if (data == 'Bob') {
					setTimeout(function () {
						if (window.ALICE) {
							return;
						}
						window.ALICE = true;
						test.done();
					}, 1000);
				}
			});
		});
	});

	it('Bob converged.', function () {
		return again.bob.run(function (test) {
			test.async();
			ref.on(function (data) {
				window.stay = data;
				if (data != 'Bob') {
					test.fail('wrong local value!');
					return;
				}
				setTimeout(function () {
					if (window.BOB) {
						return;
					}
					window.BOB = true;
					test.done();
				}, 1000);
			});
		});
	});

	it('Alice converged.', function () {
		return again.alice.run(function (test) {
			if (window.stay !== 'Bob') {
				test.fail('wrong local value!');
			}
		});
	});

	setup.finish();
});
