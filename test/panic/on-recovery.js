// Gun is supposed to be able to gracefully handle peers going offline and then
// coming back online. If a client has subscribed to some piece of data via the
// gun.on() API method, the subscription should continue to work if a peer goes
// offline briefly and then comes back online. This test confirms that such is
// the case, or fails otherwise.
// Run with: mocha test/panic/on-recovery.js

// Every variant uses up two relays: the one that crashes and the one that replaces it.
const setup = require('./util/setup')({ relays: 4, browsers: 2 });
const { relays, browsers } = setup;
const variants = [
	{ name: 'default', scripts: [], options: {} },
	{
		name: 'radisk',
		scripts: ['/lib/radix.js', '/lib/radisk.js', '/lib/store.js', '/lib/rindexed.js'],
		options: { localStorage: false }
	}
];

// The relay in use. When its process ends, this list moves on to the next one.
const relay = relays.pluck(1);
/** The "sending" browser */
const alice = browsers.pluck(1);
/** The "receiving" browser */
const dave = browsers.excluding(alice).pluck(1);

// Starts a relay on the first relay port with an empty store.
function startRelay() {
	return setup.startGun(relay, { peers: [] }, { i: 1 });
}
function killRelay() {
	return relay.run(function () {
		require('fs').rmSync('1data', { recursive: true, force: true });
		process.exit();
	});
}

describe('gun.on should receive updates after crashed relay peer comes back online', function () {
	this.timeout(70 * 1000); // longer than the longest wait of a step
	setup.joinRelays();

	variants.forEach((variant) => {
		describe(`with ${variant.name} plugin configuration`, function () {
			it('GUN started!', function () {
				return startRelay();
			});

			setup.openBrowsers();

			setup.startBrowsers(
				function (test) {
					const options = { peers: [test.props.config.relayURL], ...test.props.options };
					console.log('using constructor options: ', JSON.stringify(options));
					window.ref = Gun(options).get('a');
				},
				{ options: variant.options },
				variant.scripts
			);

			it('Dave subscribed to updates using gun.on()', function () {
				return dave.run(function (test) {
					console.log('I AM DAVE');
					test.async();
					ref.on(function (data) {
						console.log('Just received data: ', JSON.stringify(data));
						if (data.hello === 'world') {
							window.receivedFirst = true;
						}
						if (data.foo === 'bar') {
							window.receivedSecond = true;
						}
					});
					test.done();
				});
			});

			it('Alice put first data', function () {
				return alice.run(function (test) {
					console.log('I AM ALICE');
					test.async();
					ref.put({ hello: 'world' }, function (ack) {
						if (!ack.err) {
							test.done();
						} else {
							test.fail('Alice was unable to put data: ' + ack.err);
						}
					});
				});
			});

			it('Dave received first data', function () {
				return dave.run(function (test) {
					let poll;
					test.async();

					poll = setInterval(function () {
						if (window.receivedFirst) {
							clearInterval(poll);
							test.done();
						}
					}, 10);
				});
			});

			it('Killed relay peer', killRelay);

			it('Waited 1 second', function (done) {
				setTimeout(done, 1000);
			});

			it('Alice put second data', function () {
				return alice.run(function (test) {
					test.async();
					ref.put({ foo: 'bar' }, function (ack) {
						if (ack.err) {
							test.fail(ack.err);
							return;
						}
						test.done();
					});
				});
			});

			it('Restored relay peer', function () {
				return startRelay();
			});

			it('Browsers reconnected', function () {
				return setup.runEach(browsers, function (test) {
					test.async();
					const config = test.props.config;
					const seconds = 15;
					const timeout = Date.now() + seconds * 1000;
					const url = config.relayURL;
					const peers = ref.back(1)._.opt.peers;

					const timer = setInterval(function () {
						if (((peers[url] || '').wire || '').readyState === 1) {
							clearInterval(timer);
							test.done();
							return;
						}
						if (Date.now() >= timeout) {
							clearInterval(timer);
							test.fail('Timed out after ' + seconds + ' seconds');
						}
					}, 10);
				});
			});

			it('Dave received second data', function () {
				return dave.run(function (test) {
					test.async();
					const seconds = 60;
					const timeout = Date.now() + seconds * 1000;

					const timer = setInterval(function () {
						if (window.receivedSecond) {
							clearInterval(timer);
							test.done();
							return;
						}
						if (Date.now() >= timeout) {
							clearInterval(timer);
							test.fail('Timed out after ' + seconds + ' seconds');
						}
					}, 10);
				});
			});

			it('Closed browsers & relay', async function () {
				await setup.closeBrowsers();
				await killRelay();
			});
		});
	});

	setup.finish();
});
