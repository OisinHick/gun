/*
If WebRTC fails browsers will fallback to using a relay.
A relay may be running on a Raspberry Pi or some low-end cloud VM.
There is a limit to how many peers it can help before it crashes.
It can only handle a "mob" of a certain size.
So what happens then?

It would be useful if it could tell newly connecting peers to connect to someone else.
This will rebalance the load on the network.

Imagine there are 3 relays that can handle 100K peers,
But then 300K peers connect to the 1st one.
We want to then see the peers move to the other relays, such that the 3 have 100K peers each.

(1) To simulate this, we will have 3 peers connect starting like this:
  ..r1-----r2--r3
  ./\.\..........
  b1.b2.b3.......

(2) By the end of the test, the "mob" logic should rebalance the load to look like this:
  ..r1--r2--r3..
  ./....|.....\.
  b1....b2....b3

If it does, the test passes.

(Note: At the end of this test, it uses GUN to sync data about what peers are connected to whom. While this is useful in that it also verifies that sync between b1 <-> b3 works regardless of whether direct or indirect connections, as such it could result in errors: If GUN has a bug, the AXE test may fail even if it is not the fault of AXE, and likewise - the usage of GUN in this test is contrived, it passing has 0 correlation that GUN is correctly handling the sync logic. In fact, assume it is not, make sure you use another test to verify that.)

Thanks @Draeder for helping with these tests!!!!
*/
// Run with: mocha test/panic/axe/5mob.js

const setup = require('../util/setup')({ relays: 3, browsers: 3 });
const { config, browsers } = setup;

describe('Mob test.', function () {
	this.timeout(5 * 60 * 1000);

	// Every relay accepts 3 connections. The relays are told to connect to all relays, themselves included.
	setup.startRelays({ peers: config.relayURLs, mob: 3 }, function () {
		// Connections are lazy: without this read the relays do not know each other, and cannot send a browser on.
		gun.get('a').on(function () {});
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		test.async();

		// start with the first peer:
		const env = test.props;
		const gun = Gun(env.config.relayURL);

		// The "mob" logic that this test needs is in GUN core; AXE may replace it with something more advanced.
		window.gun = gun;
		window.ref = gun.get('test');
		setTimeout(test.done, 3000);
	});

	it('wait...', function (done) {
		setTimeout(function () {
			done();
		}, 3000);
	});

	it('Got Load Balanced to Different Peer', function () {
		return setup.runEach(browsers, function (test) {
			test.async();
			ref.get('b' + test.props.i).put('' + Object.keys(gun.back('opt.peers')));
			// NOTE: Above line was put here as a workaround. Even if this line was in the prior step, this test should still pass. Make sure there is another test that correctly checks for reconnect logic properly restoring sync.

			ref.on(function (data) {
				if (!data.b1 || !data.b2 || !data.b3) {
					return;
				}
				clearTimeout(test.to);
				test.to = setTimeout(function () {
					const sorted = {};
					Object.keys(data)
						.sort()
						.forEach(function (key) {
							sorted[key] = data[key];
						});
					delete sorted._;
					console.log(test.props.i, 'sees', JSON.stringify(sorted));
					const peerUrls = Object.keys(gun.back('opt.peers'));
					if (peerUrls.length > 1) {
						test.fail('Too many connections: ' + peerUrls);
						return;
					}
					const taken = {};
					const wrong = Object.keys(sorted).some(function (key) {
						const urls = sorted[key];
						if (urls.split(',').length > 1 || taken[urls]) {
							return true;
						}
						taken[urls] = 1;
						return false;
					});
					if (wrong) {
						test.fail('The browsers do not each have their own relay: ' + JSON.stringify(sorted));
						return;
					}
					test.done();
				}, 2000);
			});
		});
	});

	setup.finish();
});
