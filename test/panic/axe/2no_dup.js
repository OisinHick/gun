/*
If Alice calls Bob and Bob calls Alice, 2 connections will be formed, which wastes bandwidth. This test checks for that and deduplicates the connections.
*/
// Run with: mocha test/panic/axe/2no_dup.js

const setup = require('../util/setup')({ relays: 3 });
const { config, relays } = setup;

describe('Do not connect twice', function () {
	this.timeout(5 * 60 * 1000);

	// Every relay is told to connect to all relays, itself included.
	setup.startRelays({ peers: config.relayURLs });

	it('Drop duplicates', function () {
		return setup.runEach(relays, function (test) {
			test.async();
			// Connections are lazy, so trigger a read.
			gun.get('test').on(function () {});

			setTimeout(function () {
				const pids = Object.values(gun.back('opt.peers')).map(function (peer) {
					return peer.pid;
				});
				console.log('Relay', test.props.i, 'connected to:', pids);
				if (pids.length > 2 || new Set(pids).size !== pids.length) {
					test.fail('Relay ' + test.props.i + ' has too many connections: ' + pids);
					return;
				}
				test.done();
			}, 2000);
		});
	});

	setup.finish();
});
