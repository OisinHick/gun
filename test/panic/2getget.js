/*
This test is almost the opposite of the first test.
1. Alice saves data ""offline"" so nobody knows it exists.
2. Then Carl & Dave simultaneously ask for it, even tho they are not connected to Alice and Bob does not know where it is.
3. They must receive the data, and their requests must not conflict or cause the other's to drop.
4. Optionally: Then Ed comes along and asks for the data again, he must receive it from the closest cached peer.
*/
// Run with: mocha test/panic/2getget.js

const setup = require('./util/setup')({ relays: 1, browsers: 4 });
const { relays, browsers } = setup;
const alice = browsers.pluck(1);
const carl = browsers.excluding(alice).pluck(1);
const dave = browsers.excluding([alice, carl]).pluck(1);
const carlAndDave = new setup.ClientList([carl, dave]);
const ed = browsers.excluding([alice, carl, dave]).pluck(1);

describe('GET GET', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({}, function () {
		// Not normal use: change the data in the relay's memory, to see later that a reply comes from there.
		setInterval(function () {
			const cachedNode = gun._.graph.a;
			if (cachedNode && cachedNode.hello) {
				cachedNode.hello = 'bob_cache';
			}
		}, 1);
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;
		const gun = Gun({
			peers: env.config.relayURL,
			localStorage: false
		});
		window.gun = gun;
		window.ref = gun.get('a');
	});

	it('connect', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			gun.get('random').get(function () {
				setTimeout(function () {
					test.done();
				}, 1000);
			});
		});
	});

	it('Put', function () {
		return alice.run(function (test) {
			test.async();

			const mesh = ref.back('opt.mesh');
			const originalSay = mesh.say;
			// prevent from syncing
			mesh.say = function () {};

			let ackCount = 0;
			// count acks, which should be none because disconnected
			ref.put({ hello: 'world' }, function () {
				++ackCount;
			});
			setTimeout(function () {
				// make sure there were none.
				if (ackCount) {
					test.fail('Alice got an ack while disconnected.');
					return;
				}
				mesh.say = originalSay; // restore normal code
				test.done();
			}, 1000);
		});
	});

	it('Get', function () {
		return carlAndDave.run(function (test) {
			test.async();
			console.log('I am Carl or Dave');
			ref.get(function (ack) {
				// this makes sure data was found p2p, even without subscription knowledge.
				if (ack.put) {
					test.done();
				}
			});
		});
	});

	it('Get Cached', function () {
		return ed.run(function (test) {
			test.async();

			ref.get(function (ack) {
				// the data should reply from a cache in the daisy chain now.
				if (test.c) {
					return;
				}
				test.c = 1;
				if (!ack.put || ack.put.hello !== 'bob_cache') {
					test.fail("Ed did not get the data from Bob's cache.");
					return;
				}
				test.done();
			});
		});
	});

	setup.finish();
});
