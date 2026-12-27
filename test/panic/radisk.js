// PANIC stress test for the RAD storage engine.
// Alice saves config.each records, the first relay is shut down and another one is started with its data;
// Bob and Carl must then read the records back from disk, each one half of them.
// Run with: mocha test/panic/radisk.js

const setup = require('./util/setup')({ relays: 2, browsers: 3, config: { each: 100000, wait: 1 } });
const { config, relays, browsers } = setup;
const relay = relays.pluck(1);
const nextRelay = relays.excluding(relay).pluck(1);
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);
const carl = browsers.excluding([alice, bob]).pluck(1);
// The records are read from the first relay port, by whichever relay runs there.
const options = { localStorage: false, chunk: 1024 * 1024 * 10, peers: [] };

// Read the records first + 1 to last; finish when all of them have been received with the right content.
function readRecords(list, first, last) {
	return list.run(
		function (test) {
			const { first, last, config } = test.props;
			const raw = 'a'.repeat(200);
			const total = last - first;
			let left = total;
			test.async();
			localStorage.clear();
			window.gun = Gun({ peers: config.relayURL, localStorage: false });

			function read(i) {
				let received;
				const ref = gun.get('asdf' + i);
				ref.on(function (data) {
					if (raw + i !== data.hello) {
						test.fail('wrong ' + i);
						return;
					}
					if (received) {
						return;
					}
					received = true;
					ref.off();
					left--;
					if (left % 1000 === 0) {
						console.log(total - left + '/' + total);
					}
					if (left === 0) {
						test.done();
					}
				});
			}
			let next = first;
			const timer = setInterval(function () {
				for (let j = 0; j < 2; j++) {
					if (next === last) {
						clearInterval(timer);
						return;
					}
					read(++next);
				}
			}, config.wait);
		},
		{ first, last, config }
	);
}

describe('Make sure the Radix Storage Engine (RAD) works.', function () {
	this.timeout(30 * 60 * 1000);

	setup.joinRelays();

	it('GUN started!', function () {
		return setup.startGun(relay, options, { i: 1 });
	});

	setup.openBrowsers();

	it('Alice saves the data', function () {
		return alice.run(
			function (test) {
				const config = test.props.config;
				const total = config.each;
				const raw = 'a'.repeat(200);
				let left = total;
				test.async();
				localStorage.clear();
				window.gun = Gun({ peers: config.relayURL, localStorage: false, lack: 1000 * 60 * 60 });

				// Save one record; finish when all of them have been acknowledged.
				function save(i) {
					let acked;
					const ref = gun.get('asdf' + i);
					ref.put({ hello: raw + i }, function (ack) {
						if (ack.err) {
							test.fail(ack.lack ? 'ACK timed out, turn your lack of ack up or thruput down.' : ack.err);
							return;
						}
						if (acked) {
							return;
						}
						acked = true;
						ref.off();
						left--;
						if (left % 1000 === 0) {
							console.log(total - left + '/' + total);
						}
						if (left === 0) {
							test.done();
						}
					});
				}
				let next = 0;
				const timer = setInterval(function () {
					for (let j = 0; j < 2; j++) {
						if (next === total) {
							clearInterval(timer);
							return;
						}
						save(++next);
					}
				}, config.wait);
			},
			{ config }
		);
	});

	it('Shut the relay and Alice down!', async function () {
		await alice.run(function () {
			// Bob must get everything from the disk of the relay, not from her.
			window.gun = null;
			location = 'about:blank';
		});
		await relay.run(function (test) {
			test.async();
			setTimeout(process.exit, 100); // the step ends when the relay disconnects
		});
	});

	it('The next relay started GUN with the same data', async function () {
		await nextRelay.run(function (test) {
			if (!require('fs').existsSync('1data')) {
				test.fail('The data of the first relay could not be found!');
			}
		});
		await setup.startGun(nextRelay, { ...options, lack: 1000 * 60 * 60 }, { i: 1 });
	});

	it('Bob reads the first half', function () {
		return readRecords(bob, 0, config.each / 2);
	});

	it('Carl reads the second half', function () {
		return readRecords(carl, config.each / 2, config.each);
	});

	setup.finish();
});
