/*
Make sure that our writes are all saved by the other browser.
// Note: This test has many manual adjustments: Many features disabled, etc. consider some variations.
// The relay does not store anything, so the acks have to come from Carl's localStorage.
*/
// Run with: mocha test/panic/3puts.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { puts: 1000 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);

describe('Put ACK', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ rad: false, localStorage: false, axe: false });

	setup.openBrowsers();

	it('Alice', function () {
		return alice.run(
			function () {
				window.ALICE = 1;
			},
			{ puts: config.puts }
		);
	});

	setup.startBrowsers(function (test) {
		const env = test.props;
		const gun = Gun({
			peers: env.config.relayURL,
			localStorage: !window.ALICE
		});
		// Wait for the connection: Carl can only acknowledge writes that reach him as they happen.
		test.async();
		gun.on('hi', function (peer) {
			this.to.next(peer);
			test.done();
		});
		window.ref = gun.get('test');
		// A browser only stores and acknowledges nodes it listens to, so listen to every item.
		ref.map().on(function () {});
	});

	it('Puts', function () {
		return alice.run(
			function (test) {
				let ackedCount;
				console.log('I AM ALICE');
				test.async();
				let i = test.props.puts;
				ackedCount = 0;
				while (i--) {
					save(i);
				}
				function save(i) {
					ref.get(i).put({ hello: 'world' }, function (ack) {
						if (ack.err) {
							test.fail(ack.err);
							return;
						}
						if (++ackedCount !== test.props.puts) {
							return;
						}
						console.log('all success', ackedCount);
						test.done();
					});
				}
			},
			{ puts: config.puts }
		);
	});

	setup.finish();
});
