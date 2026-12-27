/*
Assume we have 6 peers in a star topology,

 ..______r1______..
 ./.../..|...\...\.
 b1..b2..b3..b4..b5

 Alice, Bob, Carl, Dave, Ed using 1 relay. Alice joins later, asks for data all the others are subscribed to. The GET should be load balanced to ?3? other peers at a time. If ack hashes are not the same, keep asking. If they do match, stop asking other peers - this test checks that.
*/
// Run with: mocha test/panic/axe/3get_turns.js

const setup = require('../util/setup')({ relays: 1, browsers: 5 });
const { config, browsers } = setup;
const browser1 = browsers.pluck(1);
const browser2 = browsers.excluding(browser1).pluck(1);
const browser3 = browsers.excluding([browser1, browser2]).pluck(1);

describe('Dedup load balancing GETs', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays();

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		// start with the first peer:
		const env = test.props;
		const gun = Gun(env.config.relayURL);

		window.gun = gun;
		window.ref = gun.get('test');
		window.ID = test.props.i;

		// everyone BUT NOT alice yet.
		if (window.ID === 1) {
			return;
		}
		test.async();

		gun.get('test').on(function () {
			if (window.C) {
				return;
			}
			window.C = 1;
			setTimeout(function () {
				const mesh = ref.back('opt.mesh');
				const originalHear = mesh.hear;
				mesh.hear = function (raw, peer) {
					window.HEARD = 1;
					originalHear(raw, peer);
				};
			}, 1000);
			test.done();
		});
		if (window.ID == 2) {
			setTimeout(function () {
				gun.get('test').put({ hello: 'world' });
			}, 1000);
		}
	});

	it('wait...', function (done) {
		setTimeout(function () {
			done();
		}, 2000);
	});

	it('Carl already has the data.', function () {
		return browser3.run(
			function (test) {
				// Look in the graph itself: reading through the API would ask for the data.
				if ((gun._.graph.test || '').hello !== 'world') {
					test.fail('Carl does not have the data.');
				}
			},
			{ acks: config.relays }
		);
	});

	it('Alice does not have the data, needs to ask for it.', function () {
		return browser1.run(
			function (test) {
				if (window.ID !== 1) {
					test.fail('This browser is not Alice.');
					return;
				}
				if (gun._.graph.test) {
					test.fail(
						'Alice got synced data she was not subscribed to. This may mean a more basic feature (pub/sub) of AXE is broken.'
					);
					return;
				}
				test.async();

				ref.once(function (data) {
					if (data.hello === 'world') {
						test.done();
					}
				});
			},
			{ acks: config.relays }
		);
	});

	it('How many heard?', async function () {
		const answers = await setup.runEach(browsers, function () {
			return Boolean(window.HEARD);
		});
		const heard = answers.filter(Boolean).length;
		const missed = answers.length - heard;
		console.log('heard:', heard, 'missed:', missed);
		// AXE asks at most 3 peers per turn. If that number changes, this test has to change too.
		if (missed < 2 || heard > 3) {
			throw new Error('GET was heard by too many peers!');
		}
	});

	setup.finish();
});
