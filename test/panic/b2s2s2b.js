// PANIC load test: browser to server to server to browser.
// Each browser connects to one server only and saves config.each records, so the records must cross
// between the servers before every browser has verified all of them.
// Run with: mocha test/panic/b2s2s2b.js

const setup = require('./util/setup')({ relays: 2, browsers: 2, config: { each: 500, burst: 50, wait: 1 } });
const { config, relays, browsers } = setup;

describe('Load test ' + config.browsers + ' browser(s) across ' + config.relays + ' relay(s)!', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: true });

	it('Relays connect to each other', function () {
		// They do that only when they have something to send, so read something once all are listening.
		return relays.run(function (test) {
			gun.get('connect').on(function () {});
			setTimeout(test.async(), 1000);
		});
	});

	setup.openBrowsers();

	it('Data was saved and synced across all browsers!', function () {
		return setup.runEach(browsers, function (test) {
			let wait;
			localStorage.clear();
			const env = test.props;
			test.async();
			const gun = Gun(env.config.relayURLs[env.i - 1]);
			let verified = 0;
			let total = 0;
			const check = {};
			env.ids.forEach(function (id) {
				let i = env.config.each;
				while (i--) {
					check[id + (i + 1)] = 1;
					total += 1;
				}
			});
			const report = $('<div>')
				.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
				.text(verified + ' / ' + total + ' Verified')
				.prependTo('body');

			gun
				.get('test')
				.map()
				.on(function (data, key) {
					if ('Hello world, ' + key + '!' === data) {
						if (check[key]) {
							verified += 1;
						}
						check[key] = 0;
						report.text(verified + ' / ' + total + ' Verified');
					}
					if (wait) {
						return;
					}
					wait = setTimeout(function () {
						wait = false;
						if (Object.values(check).some(Boolean)) {
							return;
						}
						console.log('SUCCESS');
						test.done();
					}, 10);
				});
			setTimeout(function () {
				let timer;
				console.log('<<<<< START >>>>>');
				let i = 0;
				let burst = false;
				timer = setInterval(function saveNext() {
					if (!burst) {
						burst = env.config.burst;
						while (--burst) {
							saveNext();
						}
						burst = false;
						return;
					}
					if (env.config.each <= i) {
						clearTimeout(timer);
						return;
					}
					i += 1;
					const key = env.id + i;
					gun
						.get('test')
						.get(key)
						.put('Hello world, ' + key + '!');
				}, env.config.wait);
			}, 500);
		});
	});

	setup.finish();
});
