// PANIC test: one SEA account used in two browsers.
// Alice creates an account and saves a "paste" in it; Bob logs in to the same account and must
// read that paste.
// Run with: mocha test/panic/user-paste.js

const setup = require('./util/setup')({ relays: 1, browsers: 2 });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);

describe('One account in two browsers', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(
		function (test) {
			const env = test.props;
			const gun = Gun({ peers: env.config.relayURL });
			window.gun = gun;
		},
		{},
		['/sea.js', '/lib/yson.js']
	);

	it('Alice creates user', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			gun.user().create('alice', 'password', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				gun.user().auth('alice', 'password', function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					test.done();
				});
			});
		}, config);
	});

	it('Bob logs into user', function () {
		return bob.run(function (test) {
			console.log('I AM BOB');
			test.async();
			gun.user().auth('alice', 'password', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				test.done();
			});
		}, config);
	});

	it('Alice pastes', function () {
		return alice.run(function (test) {
			console.log('paste');
			test.async();
			gun
				.user()
				.get('paste')
				.put('hello world!')
				.on(function (data) {
					// only react to the first value
					if (this.stop) {
						return;
					}
					this.stop = 1;
					if (data !== 'hello world!') {
						test.fail('Alice read back: ' + data);
						return;
					}
					setTimeout(function () {
						test.done();
					}, 1000);
				});
		}, config);
	});

	it('Bob reads', function () {
		return bob.run(function (test) {
			console.log('I AM BOB');
			test.async();
			gun.user().once(function (data) {
				console.log('data!', data);
				if (!data || data.paste !== 'hello world!') {
					test.fail('Bob read: ' + (data && data.paste));
					return;
				}
				test.done();
			});
		}, config);
	});

	setup.finish();
});
