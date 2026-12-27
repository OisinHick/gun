// PANIC test: SEA user accounts end to end, with two browsers and two servers.
// Alice and Bob sign up, log in and subscribe to each other's profile; then Alice tries to write
// to Bob's account, which must be rejected for both of them.
// Run with: mocha test/panic/users.js

const setup = require('./util/setup')({ relays: 1, browsers: 2 });
const { browsers } = setup;
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);

describe('End-to-End Encryption on User Accounts', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(
		function (test) {
			localStorage.clear();
			const env = test.props;
			const gun = Gun(env.config.relayURL);
			window.gun = gun;
			window.user = gun.user();
		},
		{},
		['/sea.js']
	);

	it('Create Alice', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			window.user.create('alice', 'xyzabcmnopq', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				test.done();
			});
		});
	});

	it('Create Bob', function () {
		return bob.run(function (test) {
			test.async();
			window.user.create('bob', 'zyxcbaqponm', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				test.done();
			});
		});
	});

	it('Auth Alice', function () {
		return alice.run(function (test) {
			test.async();
			window.user.auth('alice', 'xyzabcmnopq', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				test.done();
			});
		});
	});

	it('Auth Bob', function () {
		return bob.run(function (test) {
			test.async();
			window.user.auth('bob', 'zyxcbaqponm', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				test.done();
			});
		});
	});

	it('Alice save & subscribe to Bob', function () {
		return alice.run(function (test) {
			test.async();
			window.user.on(function (alice) {
				console.log('alice!', alice);
				if (alice.hello === 'world') {
					test.done();
				}
			});

			setTimeout(function () {
				window.user.get('hello').put('world');
			}, 100);

			window.gun
				.get('~@bob')
				.map()
				.on(function (data) {
					console.log('Alice reads Bob:', data);
					window.MARS = data.hello;
					window.PUB = data.pub;
				});
		});
	});

	it('Bob save', function () {
		return bob.run(function (test) {
			test.async();
			window.user.on(function (bob) {
				console.log('bob!', bob);
				if (bob.hello === 'mars') {
					test.done();
				}
			});

			setTimeout(function () {
				window.user.get('hello').put('mars');
			}, 100);
		});
	});

	it('Alice should have Bob', function () {
		return alice.run(function (test) {
			test.async();
			setTimeout(function () {
				if (!window.PUB || window.MARS !== 'mars') {
					test.fail("Alice does not have Bob's data.");
					return;
				}
				test.done();
			}, 1000);
		});
	});

	it('Alice tries to crack Bob', function () {
		return alice.run(function (test) {
			test.async();
			gun
				.get('~' + window.PUB)
				.get('crackers')
				.put('gonna crack');
			setTimeout(function () {
				test.done();
			}, 100);
		});
	});

	it('Alice has no cracked Bob', function () {
		return alice.run(function (test) {
			test.async();
			gun.get('~' + window.PUB).once(function (data) {
				if (
					data.pub !== window.PUB ||
					data.hello !== 'mars' ||
					data.alias !== 'bob' ||
					data.crackers !== undefined
				) {
					test.fail("Bob's data is wrong: " + JSON.stringify(data));
					return;
				}
				test.done();
			});
		});
	});

	it('Bob has no cracked Bob', function () {
		return bob.run(function (test) {
			test.async();
			user.once(function (data) {
				if (data.hello !== 'mars' || data.alias !== 'bob' || data.crackers !== undefined) {
					test.fail("Bob's data is wrong: " + JSON.stringify(data));
					return;
				}
				test.done();
			});
		});
	});

	setup.finish();
});
