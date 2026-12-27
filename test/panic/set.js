// PANIC test: Bob keeps receiving items of a set() while Alice reloads and writes again.
// Run with: mocha test/panic/set.js

const setup = require('./util/setup')({ relays: 1, browsers: 2 });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);
const again = {};

describe('A set keeps syncing', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(
		function (test) {
			localStorage.clear();
			const env = test.props;
			const gun = Gun(env.config.relayURL);
			window.gun = gun;
			window.user = gun.get('pub/alice');
		},
		{},
		['/sea.js']
	);

	it('Create Alice', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			user.put({ pub: 'alice' }, function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				console.log('write...');
				user
					.get('who')
					.get('said')
					.set(
						{
							what: 'Hello world!'
						},
						function (ack) {
							if (ack.err) {
								test.fail(ack.err);
								return;
							}
							test.done();
						}
					);
			});
		});
	});

	it('Have Bob listen', function () {
		return bob.run(function (test) {
			test.async();
			window.count = [];
			user
				.get('who')
				.get('said')
				.map()
				.once(function (data) {
					console.log('read...', data);
					window.count.push(data);
					if (window.count.length - 1) {
						return;
					}
					test.done();
				});
		});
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

	it('Alice reloaded.', function () {
		return again.alice.run(
			function (test) {
				const env = test.props;
				const gun = Gun(env.config.relayURL);
				window.gun = gun;
				window.user = gun.get('pub/alice');
			},
			{ config: config }
		);
	});

	it('Alice write.', function () {
		return again.alice.run(function (test) {
			test.async();
			console.log('write...');
			user
				.get('who')
				.get('said')
				.set(
					{
						what: 'AAA'
					},
					function (ack) {
						if (ack.err) {
							test.fail(ack.err);
							return;
						}
						test.done();
					}
				);
		});
	});

	it('Bob got', function () {
		return bob.run(function (test) {
			test.async();
			const giveUpAt = Date.now() + 10 * 1000;
			(function check() {
				if ((window.count[1] || '').what === 'AAA') {
					return test.done();
				}
				if (Date.now() > giveUpAt) {
					return test.fail("Bob did not get Alice's second message.");
				}
				setTimeout(check, 50);
			})();
		});
	});

	setup.finish();
});
