// PANIC demo: Alice measures the latency of her reads while the other browsers flood the relay
// with updates. The latency is printed in her console; the last step has no pass condition.
// Run with: mocha test/panic/latency.js (open the browser pages by hand)

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	each: 10000,
	burst: 10,
	wait: 1,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js',
		'/sea.js': __dirname + '/../../sea.js',
		'/yson.js': __dirname + '/../../lib/yson.js'
	},
	dir: __dirname
};

var panic = require('panic-server');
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
	clients: Array(config.servers)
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
var servers = clients.filter('Node.js');
var browsers = clients.excluding(servers);
var alice = browsers.pluck(1);
var others = browsers.excluding(alice);

describe(
	'Test vanishing property ' + config.browsers + ' browser(s) across ' + config.servers + ' server(s)!',
	function () {
		// Long timeout: the browsers may have to be opened by hand.
		this.timeout(5 * 60 * 1000);

		it('Servers have joined!', function () {
			return servers.atLeast(config.servers);
		});

		it('GUN has spawned!', function () {
			// Start a GUN peer in every server process.
			const tests = [];
			let i = 0;
			servers.each(function (client) {
				tests.push(
					client.run(
						function (test) {
							// This function is sent as text and runs in another process: it can only use test.props.
							const env = test.props;
							test.async();
							// Remove the data of an earlier run.
							try {
								require('fs').unlinkSync(env.i + 'data.json');
							} catch (e) {}
							const server = require('http').createServer(function (req, res) {
								res.end('I am ' + env.i + '!');
							});
							const Gun = require(env.config.dir + '/../../');
							const gun = Gun({ file: env.i + 'data', web: server, rad: false, localStorage: false });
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
			console.log(
				'PLEASE OPEN http://' + config.IP + ':' + config.port + ' IN ' + config.browsers + ' BROWSER(S)!'
			);
			return browsers.atLeast(config.browsers);
		});

		it('Browsers initialized gun!', function () {
			const tests = [];
			let i = 0;
			browsers.each(function (client, id) {
				tests.push(
					client.run(
						function (test) {
							try {
								localStorage.clear();
							} catch (e) {}
							try {
								indexedDB.deleteDatabase('radata');
							} catch (e) {}
							const env = test.props;
							const gun = Gun({
								retry: 2,
								peers: 'http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun'
							});
							window.gun = gun;
						},
						{ i: (i += 1), config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('Start flooding', function () {
			const tests = [];
			let i = 0;
			others.each(function (client, id) {
				tests.push(
					client.run(
						function (test) {
							console.log('I SHALL FLOOD');
							test.async();
							const config = test.props.config;

							gun.get('test').get('latency').put('hello world');

							const flood = setInterval(function () {
								let burst = config.burst;
								while (--burst) {
									console.log(burst);
									gun
										.get(String.random(Math.random() * 100))
										.get(String.random(Math.random() * 10))
										.put(String.random(Math.random() * 1000));
								}
							}, config.wait);

							setTimeout(function () {
								test.done();
								setTimeout(function () {
									clearInterval(flood);
								}, 2000);
							}, 1000 * 10);
						},
						{ i: (i += 1), config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('Alice reads during flood', function () {
			return alice.run(function (test) {
				console.log('I AM ALICE', gun.back('opt.pid'));
				$('body').css('background', 'red');
				test.async();
				const startedAt = Date.now();
				gun
					.get('test')
					.get('latency')
					.on(function (data) {
						const latency = Date.now() - startedAt;
						console.log(latency, data);
						if (!data) {
						}
					});
			}, config);
		});

		after('Everything shut down.', function () {
			browsers.run(function () {
				setTimeout(function () {
					return;
					location.reload();
				}, 15 * 1000);
			});
			return servers.run(function () {
				process.exit();
			});
		});
	}
);
