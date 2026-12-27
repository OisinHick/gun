/*
This test is similar to GUN/2getget test, but we add in routing & subscriptions:
1. Alice saves data ""offline"" so nobody knows it exists.
2. Then Carl & Dave simultaneously ask for it, even tho they are not connected to Alice and Bob does not know where it is.
3. They must receive the data, and their requests must not conflict or cause the other's to drop, and they must be subscribed to the data.
4. Ed must not get pushed the data or be subscribed.

..F--Bob--E
./...|\....
A....C.D...
*/
// Run with: mocha test/panic/axe/4get_subs.js

const setup = require('../util/setup')({ relays: 3, browsers: 3 });
const { clients, relays, browsers } = setup;
const bob = relays.pluck(1);
const fred = relays.excluding(bob).pluck(1);
const ed = relays.excluding([bob, fred]).pluck(1);
const alice = browsers.pluck(1);
const carl = browsers.excluding(alice).pluck(1);
const dave = browsers.excluding([alice, carl]).pluck(1);
const carlAndDave = new setup.ClientList([carl, dave]);

describe('GET GET', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({}, function (test) {
		global.WHO = 'Relay ' + test.props.i;
	});

	it('Relays connect to each other', function () {
		// They do that only when they have something to send, so read something once all are listening.
		return relays.run(function (test) {
			gun.get('connect').on(function () {});
			setTimeout(test.async(), 1000);
		});
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;
		window.ID = test.props.i;

		const gun = Gun({
			peers: 'http://' + env.config.IP + ':' + (env.config.port + (ID === 1 ? 2 : 1)) + '/gun',
			localStorage: false
		});
		window.gun = gun;
		window.ref = gun.get('a');
	});

	it('connect', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			window.WHO = 'Alice';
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

				gun.get('a').on(function () {});
			}, 1000);
		});
	});

	it('Get', function () {
		return carlAndDave.run(function (test) {
			test.async();
			console.log('I am Carl or Dave');
			window.WHO = 'Carl';
			ref.get(function (ack) {
				// this makes sure data was found p2p, even without subscription knowledge.
				if (ack.put) {
					test.done();
				}
			});
		});
	});

	it('Dave pushes changes', function () {
		return dave.run(function (test) {
			window.WHO = 'Dave';
			test.async();
			ref.put({ hello: 'dave' });
			setTimeout(test.done, 2 * 1000);
		});
	});

	it('All updated, but not Ed.', function () {
		return clients.excluding(ed).run(function (test) {
			console.log(WHO, 'cache:', JSON.stringify(gun._.graph.a));
			if ((gun._.graph.a || '').hello !== 'dave') {
				test.fail(WHO + ' was not updated.');
			}
		});
	});

	it('Ed NOT subscribed', function () {
		return ed.run(function (test) {
			test.async();

			console.log("Ed's cache:", JSON.stringify(gun._.graph.a));
			if (gun._.graph.a) {
				test.fail('Ed got data nobody there asked for.');
				return;
			}
			test.done();
		});
	});

	setup.finish();
});
