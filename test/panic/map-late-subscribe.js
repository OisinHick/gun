// Regression test for existing collection membership discovered through map().on().
//
// Two browser peers connect through one relay. Alice writes item records and their
// dynamic index fields before Bob initializes GUN and subscribes. Bob must discover
// every existing item; a browser reload or a second explicit get must not be required.
// Run with: mocha test/panic/map-late-subscribe.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { items: 250 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);
const run = Date.now();

describe('map().on() discovers existing dynamic index entries without reload', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: false });

	setup.openBrowsers();

	it('Alice initialized GUN', function () {
		return alice.run(
			function (test) {
				localStorage.clear();
				const env = test.props;
				window.testRun = 'map-live-sync-' + env.run;
				window.gun = Gun({
					localStorage: false,
					peers: [env.config.relayURL]
				});
			},
			{ config, run }
		);
	});

	it('Alice wrote records and dynamic index fields', function () {
		return alice.run(
			function (test) {
				test.async();
				const env = test.props;
				const root = gun.get(testRun);
				let pending = env.config.items;
				let failed = false;
				const done = function (ack) {
					if (failed) {
						return;
					}
					if (ack && ack.err) {
						failed = true;
						return test.fail(ack.err);
					}
					pending -= 1;
					if (!pending) {
						test.done();
					}
				};
				let i = env.config.items;
				while (i--) {
					(function (index) {
						const id = 'item-' + index;
						root
							.get('items')
							.get(id)
							.put(
								{
									id,
									value: 'value-' + index
								},
								function (itemAck) {
									if (itemAck && itemAck.err) {
										return done(itemAck);
									}
									const update = {};
									update[id] = true;
									root.get('item-index').put(update, done);
								}
							);
					})(i);
				}
			},
			{ config }
		);
	});

	it('Bob joined and subscribed after the writes', function () {
		return bob.run(
			function (test) {
				test.async();
				localStorage.clear();
				const env = test.props;
				window.testRun = 'map-live-sync-' + env.run;
				window.gun = Gun({
					localStorage: false,
					peers: [env.config.relayURL]
				});
				window.seen = {};
				window.seenCount = 0;
				const root = gun.get(testRun);
				root
					.get('item-index')
					.map()
					.on(function (enabled, id) {
						if (enabled !== true || seen[id]) {
							return;
						}
						root
							.get('items')
							.get(id)
							.once(function (item) {
								if (!item || item.id !== id || seen[id]) {
									return;
								}
								seen[id] = true;
								seenCount += 1;
							});
					});
				test.done();
			},
			{ config, run }
		);
	});

	it('Bob discovered every existing indexed record without reload', function () {
		return bob.run(
			function (test) {
				let timeout;
				test.async();
				const env = test.props;
				const started = Date.now();
				timeout = setInterval(function () {
					if (seenCount === env.config.items) {
						clearInterval(timeout);
						console.log('Received ' + seenCount + ' items live in ' + (Date.now() - started) + 'ms.');
						return test.done();
					}
					if (Date.now() - started > 30 * 1000) {
						clearInterval(timeout);
						return test.fail(
							'Only received ' + seenCount + ' of ' + env.config.items + ' items without reload.'
						);
					}
				}, 50);
			},
			{ config }
		);
	});

	setup.finish();
});
