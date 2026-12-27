// PANIC test: Alice saves config.puts small nodes at once; every one must be acknowledged.
// Run with: mocha test/panic/bulkimport.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { puts: 1000 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);

describe('Put ACK', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;
		const gun = Gun(env.config.relayURL);
		window.ref = gun.get('test');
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
