// PANIC load test: every browser saves config.each records and must receive all records of all
// other browsers. Useful options below: `browsers` (how many) and `each` (records per browser).
// Run with: mocha test/panic/load.js

const setup = require('./util/setup')({ relays: 1, browsers: 4, config: { each: 1500, wait: 1 } });
const { config, browsers } = setup;

describe('Load test ' + config.browsers + ' browser(s) across ' + config.relays + ' relay(s)!', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: false });

	setup.openBrowsers();

	it('Data was saved and synced across all browsers!', function () {
		return setup.runEach(browsers, function (test) {
			let timer;
			localStorage.clear(); // Remove the data of an earlier run.
			const env = test.props;
			// test.props holds the browser IDs and the configuration.
			test.async();
			const gun = Gun(env.config.relayURLs);
			// All messages that will be sent, according to the configuration.
			let verified = 0;
			let total = 0;
			const check = {};
			env.ids.forEach(function (id) {
				// Every browser saves `each` messages: these are the keys that must arrive.
				let i = env.config.each;
				while (i--) {
					check[id + (i + 1)] = 1;
					total += 1;
				}
			});
			// `check` now looks like this:
			// {alice1: 1, alice2: 1, alice3: 1, bob1: 1, bob2: 1, bob3: 1}
			const report = $('<div>')
				.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
				.text(verified + ' / ' + total + ' Verified')
				.prependTo('body');
			// Subscribe to every record that is or will be saved in this table.
			gun
				.get('test')
				.map()
				.on(function (data, key) {
					$(log).text(key + ': ' + data); // replaces the last message: one DOM element per message is too slow
					// Check the record off if it is exactly what we expect.
					if ('Hello world, ' + key + '!' === data) {
						if (check[key]) {
							verified += 1;
						}
						check[key] = 0;
						report.text(verified + ' / ' + total + ' Verified');
					}
					if (Object.values(check).some(Boolean)) {
						return;
					}
					// Every expected message has arrived: this browser is done.
					test.done();
				});
			// Save our own messages, one per interval.
			let i = 0;
			timer = setInterval(function saveNext() {
				if (env.config.each <= i) {
					clearTimeout(timer);
					return;
				}
				i += 1;
				const key = env.id + i;
				// Save it as a record in one big 'test' table.
				gun
					.get('test')
					.get(key)
					.put('Hello world, ' + key + '!');
			}, env.config.wait);
		});
	});

	setup.finish();
});
