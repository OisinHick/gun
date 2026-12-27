/*
Assume we have 5000 peers in a star topology:

 ..______r1______..
 ./.../..|...\...\.
 b1..b2..b3..b4..b5

They are all subscribed to the same data and Alice makes a 1 byte change to it. Even if a save acknowledgement is 1 byte, that would be 5K times the change. This does not scale. So instead, Alice states a sample size of 3/X and then the peers saving data use that ratio to decide whether they ack.

Each time the message gets relayed we modify X to be how many peers this hop sent it to. We also should decrease the sample size by 1.

This test checks that we get fewer acks than (half) the peers connected.
This also tests that custom ACKs get sent back thru AXE to one of the sending peers.
*/
// Run with: mocha test/panic/4putackdedup.js

const setup = require('./util/setup')({ relays: 1, browsers: 9 });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const others = browsers.excluding(alice);

describe('Dedup save acknowledgements', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ rad: false, radisk: false, file: false, localStorage: false }); // note: test with AXE on and off

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		// start with the first peer:
		const env = test.props;
		const gun = Gun({
			peers: env.config.relayURL,
			localStorage: false
		});

		window.gun = gun;
		window.ref = gun.get('test');

		ref.on(function () {});
	});

	it('The others acknowledge in the ratio that the message asks for', function () {
		return setup.runEach(others, function (test) {
			window.ratios = [];
			gun.on('put', function (msg) {
				const wanted = msg.ok['@']; // sample size
				const peers = msg.ok['/']; // out of this many
				window.ratios.push(wanted + '/' + peers);
				// Real peers draw lots. Use their number instead, so that the outcome is always the same.
				if (test.props.i > Math.ceil((test.props.ids.length * wanted) / peers)) {
					return;
				}
				gun.on('out', { '@': msg['#'], ok: { yay: 1 } });
			});
		});
	});

	it('wait...', function (done) {
		setTimeout(function () {
			done();
		}, 2000);
	});

	it('Alice saves data', function () {
		return alice.run(
			function (test) {
				test.async();

				const browserCount = test.props.config.browsers;
				console.log('Alice is saving...');
				test.c = 0;
				ref.put(
					{ hello: 'world' },
					function (ack) {
						if (!ack.ok || !ack.ok.yay) {
							test.fail('ERROR: No custom ack!');
							return;
						}
						test.c++;
						clearTimeout(test.to);
						test.to = setTimeout(function () {
							if (test.c >= browserCount / 2) {
								test.fail('ERROR: Too many acks!');
								return;
							}
							test.done();
						}, 999);
					},
					{ ok: 3, acks: 9999 }
				);
			},
			{ config }
		);
	});

	it('The relay lowered the sample size and counted the peers', async function () {
		const ratios = await setup.runEach(others, function () {
			return window.ratios;
		});
		const expected = '2/' + config.browsers;
		ratios.forEach(function (list) {
			if (list.length !== 1 || list[0] !== expected) {
				throw new Error('Expected one message with ' + expected + ' but got: ' + JSON.stringify(ratios));
			}
		});
	});

	setup.finish();
});
