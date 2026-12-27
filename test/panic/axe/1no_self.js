/*
It is possible to connect to yourself, which just wastes bandwidth, so this test checks that we disconnect from ourselves.
*/
// Run with: mocha test/panic/axe/1no_self.js

const setup = require('../util/setup')({ relays: 1 });
const { config, relays } = setup;

describe('Do not connect to self', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ peers: config.relayURLs });

	it('Drop self', function () {
		return setup.runEach(relays, function (test) {
			test.async();
			const peers = gun.back('opt.peers');
			const self = test.props.config.relayURL;
			const peer = peers[self];

			gun.get('test').on(function () {});

			setTimeout(function () {
				if (peers[self] || (peer && peer.wire)) {
					test.fail('Still connected to itself.');
					return;
				}
				test.done();
			}, 99);
		});
	});

	setup.finish();
});
