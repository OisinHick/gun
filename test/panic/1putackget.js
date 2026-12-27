/*
This is the first in a series of basic networking correctness tests.
Each test itself might be dumb and simple, but built up together,
they prove desired end goals for behavior at scale.

1. (this file) When Alice saves data, acks should daisy chain back to her.
2. (this file) When Dave asks for data, Bob & Alice do not need to reply because it would be the same as Carl's reply.

Assume we have a 4 peer federated-like topology,

..B--C..
./....\.
A......D

Alice's data can be saved by more than just Bob.
Dave asking for the data should not flood him with more than necessary responses.
*/
// Run with: mocha test/panic/1putackget.js

const setup = require('./util/setup')({ relays: 2, browsers: 2 });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const dave = browsers.excluding(alice).pluck(1);

describe('Put ACK', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ axe: false }); // note: test with AXE on and off

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;

		const gun = Gun(env.config.relayURL);
		window.ref = gun.get('a');
	});

	it('Put', function () {
		return alice.run(
			function (test) {
				let enough;
				console.log('I AM ALICE');
				test.async();
				let wantedAcks = test.props.acks;
				const acks = {};
				wantedAcks = wantedAcks < 2 ? 2 : wantedAcks; // at least 2 acks.
				ref.put(
					{ hello: 'world' },
					function (ack) {
						acks[ack['#']] = 1; // uniquely list all the ack IDs.
						if (!enough && Object.keys(acks).length >= wantedAcks) {
							enough = true; // only once, or every message would be counted twice
							setTimeout(function () {
								test.done(); // confirm test passes
								countWireMessages(); // start sniffing for future tests
							}, 1000 * 2);
						}
					},
					{ acks: wantedAcks, ok: wantedAcks * 10 }
				);

				function countWireMessages() {
					// for the future tests, track how many wire messages are heard/sent.
					ref.hear = ref.hear || [];
					const mesh = ref.back('opt.mesh');
					const originalHear = mesh.hear;
					mesh.hear = function (raw, peer) {
						originalHear(raw, peer);
						ref.hear.push(raw);
					};

					const peers = ref.back('opt.peers');
					Object.keys(peers).forEach(function (peer) {
						peer = peers[peer];
						peer.say = function (raw) {
							(ref.say || (ref.say = [])).push(raw); // add to count.
							peer.wire.send(raw);
						};
					});
				}
			},
			{ acks: config.relays }
		);
	});

	it('Get', function () {
		/*
			Here is the recursive rule for GET, keep replying while hashes mismatch.
			1. Receive a GET message.
			2. If it has a hash, and if you have a thing matching the GET, then see if the hashes are the same, if they are then don't ACK, don't relay, end. (Tho subscribe them)
			3. If you would have the thing but do not, then ACK that YOU have nothing.
			4. If you have a thing matching the GET or an ACK for the GET's message, add the hash to the GET message, and ACK with the thing or ideally the remaining difference.
			5. Pick ?3? OTHER peers preferably by priority that they have got the thing, send them the GET, plus to all "up" peers.
			6. If no ACKs you are done, end. (Or sample other peers until confident)
			7. If you get ACKs back to the GET with things and different hashes, optionally merge into the thing you have GOT and update the hash.
			8. Go to 4.
			// Deduplicated reply hashes cannot be global, they need to be request specific to avoid other bugs.
		*/
		return dave.run(
			function (test) {
				let timer;
				console.log('I AM DAVE');
				test.async();
				let replyCount = 0;
				ref.hear = ref.hear || [];
				const mesh = ref.back('opt.mesh');
				const originalHear = mesh.hear;
				mesh.hear = function (raw, peer) {
					// hijack listener
					const msg = JSON.parse(raw);
					originalHear(raw, peer);
					ref.hear.push(msg);

					// count how many acks our GET gets.
					if (msg.put) {
						++replyCount;
					}
				};
				ref.get(function (ack) {
					// GET data
					// reject any wrong data.
					if (!ack.put || ack.put.hello !== 'world') {
						return;
					}
					// because the data is the same on all peers,
					// we should only get 1 ack because the others dedup off the 1st ACK's hash.
					if (replyCount > 1) {
						test.fail('Dave got too many acks.');
						return;
					}

					clearTimeout(timer);
					timer = setTimeout(test.done, 1000);
				});
			},
			{ acks: config.relays }
		);
	});

	it('DAM', function () {
		return alice.run(
			function (test) {
				test.async();
				// Alice should hear the GET
				if (ref.hear.length > 1) {
					test.fail('Alice heard too much: ' + ref.hear.length + ' messages.');
					return;
				}
				// But should not reply because their reply hash dedups with an earlier reply that was added to the GET.
				if (ref.say) {
					test.fail('Alice said too much.');
					return;
				}
				test.done();
			},
			{ acks: config.relays }
		);
	});

	setup.finish();
});
