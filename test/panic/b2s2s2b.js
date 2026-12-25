// PANIC load test: browser to server to server to browser.
// Each browser connects to one server only and saves config.each records, so the records must cross
// between the servers before every browser has verified all of them.
// Run with: mocha test/panic/b2s2s2b.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 2,
	browsers: 2,
	each: 500,
	burst: 50,
	wait: 1,
	notrad: true,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};

var panic = require('panic-server');
panic
	.server()
	.on('request', function (req, res) {
		if (config.route[req.url]) {
			require('fs').createReadStream(config.route[req.url]).pipe(res);
		}
	})
	.listen(config.port);

var clients = panic.clients;
var manager = require('panic-manager')();

manager.start({
	clients: Array(config.servers)
		.fill()
		.map(function (unused, i) {
			return {
				type: 'node',
				port: config.port + (i + 1)
			};
		}),
	panic: 'http://' + config.IP + ':' + config.port
});

var servers = clients.filter('Node.js');
var browsers = clients.excluding(servers);

describe(
	'Load test ' + config.browsers + ' browser(s) across ' + config.servers + ' server(s)!',
	function () {
		this.timeout(10 * 60 * 1000);

		it('Servers have joined!', function () {
			return servers.atLeast(config.servers);
		});

		it('GUN has spawned!', function () {
			const tests = [];
			let i = 0;
			servers.each(function (client) {
				tests.push(
					client.run(
						function (test) {
							const env = test.props;
							test.async();
							try {
								require('gun/lib/fsrm')('', env.i + 'data');
							} catch (e) {}
							const server = require('http').createServer(function (req, res) {
								res.end('I am ' + env.i + '!');
							});
							const port = env.config.port + env.i;
							const Gun = require('gun');
							const peers = [];
							let i = env.config.servers;
							while (i--) {
								const peerPort = env.config.port + (i + 1);
								if (port != peerPort) {
									// ignore ourselves
									peers.push('http://' + env.config.IP + ':' + peerPort + '/gun');
								}
							}
							console.log(port, ' connect to ', peers);
							global.gun = Gun({ file: env.i + 'data', peers, web: server, localStorage: env.config.notrad });
							server.listen(port, function () {
								test.done();
							});
						},
						{ i: (i += 1), config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('Servers connect to each other', function () {
			// They do that only when they have something to send, so read something once all are listening.
			return servers.run(function (test) {
				gun.get('connect').on(function () {});
				setTimeout(test.async(), 1000);
			});
		});

		it(config.browsers + ' browser(s) have joined!', function () {
			require('./util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
			const prepared = browsers.atLeast(1).then(function () {
				return browsers.run(
					function (test) {
						const env = test.props;
						$('body').prepend("<button onclick='allopen()'>Open All Browsers</button>");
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
			return Promise.all([prepared, browsers.atLeast(config.browsers)]);
		});

		it('Data was saved and synced across all browsers!', function () {
			const tests = [];
			const ids = {};
			let i = 0;
			browsers.each(function (client, id) {
				ids[id] = 1;
			});
			browsers.each(function (client, id) {
				tests.push(
					client.run(
						function (test) {
							let wait;
							localStorage.clear();
							const env = test.props;
							test.async();
							const peers = [];
							const i = env.i;
							peers.push('http://' + env.config.IP + ':' + (env.config.port + i) + '/gun');
							console.log('Connect to', peers);
							const gun = Gun(peers);
							let verified = 0;
							let total = 0;
							const check = {};
							Object.keys(env.ids).forEach(function (id) {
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
						},
						{ i: (i += 1), id, ids, config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('All finished!', function (done) {
			console.log('Done! Cleaning things up...');
			setTimeout(function () {
				done();
			}, 1000);
		});

		after('Everything shut down.', function () {
			require('./util/open').cleanup();
			return servers.run(function () {
				process.exit();
			});
		});
	}
);
