// PANIC test: Bob keeps a live subscription to Alice's SEA user data while she reloads.
// Alice writes a message to her signed account, reloads, logs in again and writes another;
// Bob, who found her through ~@alice, must receive the new message.
// Run with: mocha test/panic/who.js

const setup = require('./util/setup')({ relays: 1, browsers: 2 });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);
const again = {};

describe('Make sure SEA syncs correctly', function () {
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
				window.user.auth('alice', 'xyzabcmnopq', function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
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
	});

	it('Create Bob', function () {
		return bob.run(function (test) {
			test.async();
			window.user.create('bob', 'zyxcbaqponm', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				window.user.auth('bob', 'zyxcbaqponm', function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					test.done();
				});
			});
		});
	});

	it('Have Bob find Alice', function () {
		return bob.run(function (test) {
			test.async();

			window.gun
				.get('~@alice')
				.map()
				.once(function (data) {
					window.ref = gun.get('~' + data.pub);
					test.done();
				});
		});
	});

	it('Have Bob listen', function () {
		return bob.run(function (test) {
			test.async();

			window.count = [];
			ref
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
				test.async();
				function load(src, callback) {
					const script = document.createElement('script');
					script.onload = callback;
					script.src = src;
					document.head.appendChild(script);
				}
				load('sea.js', function () {
					test.done();
				});
			},
			{ config }
		);
	});

	it('Alice loaded.', function () {
		return again.alice.run(
			function (test) {
				test.async();

				const env = test.props;
				const gun = Gun(env.config.relayURL);
				window.gun = gun;
				const user = (window.user = gun.user());
				user.auth('alice', 'xyzabcmnopq', function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					test.done();
				});
			},
			{ config }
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

	it('Bob got the new message', function () {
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
