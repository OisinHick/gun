// PANIC load test: every browser saves config.each records and must receive all records of all
// other browsers. Useful options below: `browsers` (how many) and `each` (records per browser).
// Run with: mocha test/panic/load.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	relays: 1,
	browsers: 4,
	each: 1500,
	wait: 1,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};

// The PANIC server connects to every device/browser in the test and tells it what to do.
var panic;
try {
	panic = require('panic-server');
} catch (e) {
	console.log('PANIC not installed! `npm install panic-server panic-manager panic-client`');
}

panic
	.server()
	.on('request', function (req, res) {
		// Static server for the files that the browsers load.
		if (config.route[req.url]) {
			require('fs').createReadStream(config.route[req.url]).pipe(res);
		}
	})
	.listen(config.port);

var clients = panic.clients;

// panic-manager starts the server peers as separate processes.
var manager = require('panic-manager')();
manager.start({
	clients: Array(config.relays)
		.fill()
		.map(function (unused, i) {
			return {
				type: 'node',
				port: config.port + (i + 1) // each needs its own port, since they may share one machine
			};
		}),
	panic: 'http://' + config.IP + ':' + config.port // connects to our PANIC server
});

// The Node.js clients are the relays, all others are browsers.
var relays = clients.filter('Node.js');
var browsers = clients.excluding(relays);

describe('Load test ' + config.browsers + ' browser(s) across ' + config.relays + ' server(s)!', function () {
	// Long timeout: the browsers may have to be opened by hand.
	this.timeout(5 * 60 * 1000);

	it('Relays have joined!', function () {
		return relays.atLeast(config.relays);
	});

	it('GUN has spawned!', function () {
		// Start a GUN peer in every server process.
		const tests = [];
		let i = 0;
		relays.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						// This function is sent as text and runs in another process: it can only use test.props.
						const env = test.props;
						test.async();
						// Remove the data of an earlier run.
						try {
							require('gun/lib/fsrm')('', env.i + 'data');
						} catch (e) {}
						const server = require('http').createServer(function (req, res) {
							res.end('I am ' + env.i + '!');
						});
						let Gun;
						try {
							Gun = require('gun');
						} catch (e) {
							console.log(
								'GUN not found! You need to link GUN to PANIC. Nesting the `gun` repo inside a `node_modules` parent folder often fixes this.'
							);
						}
						Gun({ file: env.i + 'data', web: server, localStorage: false });
						server.listen(env.config.port + env.i, function () {
							test.done();
						});
					},
					{ i: (i += 1), config }
				)
			);
		});
		// Go on only when every server has started.
		return Promise.all(tests);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		// One browser has to be opened by hand (or by puppeteer); it can then open the others.
		require('./util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);

		const prepared = browsers.atLeast(1).then(function () {
			return browsers.run(
				function (test) {
					// This function runs in the browser: it can only use test.props.
					const env = test.props;
					$('body').prepend("<button onclick='allopen()'>Open All Browsers</button>");
					// A button that opens the remaining browser tabs.
					window.allopen = function (i) {
						if (env.config.browsers <= i) {
							return;
						}
						i = i || 1;
						const win = window.open(location, '_blank');
						win.focus();
						setTimeout(function () {
							allopen(i + 1);
						}, 0);
					};
				},
				{ config }
			);
		});
		// Wait until all tabs have connected to the PANIC server.
		return Promise.all([prepared, browsers.atLeast(config.browsers)]);
	});

	it('Data was saved and synced across all browsers!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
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
					},
					{ i: (i += 1), id, ids, config }
				)
			);
		});
		// Go on only when every browser has verified the data of every other browser.
		return Promise.all(tests);
	});

	after('Everything shut down.', function () {
		if (!require('./util/open').cleanup()) {
			browsers.run(function () {
				setTimeout(function () {
					location.reload();
				}, 15 * 1000);
			});
		}
		return relays.run(function () {
			process.exit();
		});
	});
});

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
