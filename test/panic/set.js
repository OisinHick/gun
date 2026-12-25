// PANIC test: Bob keeps receiving items of a set() while Alice reloads and writes again.
// Run with: mocha test/panic/set.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js',
		'/cryptomodules.js': __dirname + '/../../lib/cryptomodules.js',
		'/sea.js': __dirname + '/../../sea.js'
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
var server = servers.pluck(1);
var browsers = clients.excluding(servers);
var alice = browsers.pluck(1);
var bob = browsers.excluding(alice).pluck(1);
var again = {};

describe('Make sure SEA syncs correctly', function () {
	this.timeout(10 * 60 * 1000);

	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('GUN started!', function () {
		return server.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('gun/lib/fsrm')('', env.i + 'data');
				} catch (e) {}
				try {
					require('gun/lib/fsrm')('', env.i + 1 + 'data');
				} catch (e) {}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = require('gun');
				Gun({ file: env.i + 'data', web: server });
				server.listen(port, function () {
					test.done();
				});
			},
			{ i: 1, config }
		);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		// SEA needs WebCrypto, which browsers only offer on https or localhost.
		require('./util/open').web(config.browsers, 'http://localhost:' + config.port);
		return browsers.atLeast(config.browsers);
	});

	it('Browsers load SEA!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						test.async();
						function load(src, callback) {
							const script = document.createElement('script');
							script.onload = callback;
							script.src = src;
							document.head.appendChild(script);
						}
						load('sea.js', function () {
							test.done();
						});
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Browsers initialized gun!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						localStorage.clear();
						const env = test.props;
						const gun = Gun('http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
						window.gun = gun;
						window.user = gun.get('pub/alice');
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Create Alice', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			test.async();
			user.put({ pub: 'alice' }, function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				console.log('write...');
				user
					.get('who')
					.get('said')
					.set(
						{
							what: 'Hello world!'
						},
						function (ack) {
							if (ack.err) {
								test.fail(ack.err);
								return;
							}
							test.done();
						}
					);
			});
		});
	});

	it('Have Bob listen', function () {
		return bob.run(function (test) {
			test.async();
			window.count = [];
			user
				.get('who')
				.get('said')
				.map()
				.once(function (data) {
					console.log('read...', data);
					window.count.push(data);
					if (window.count.length - 1) {
						return;
					}
					test.done();
				});
		});
	});

	it('Alice reloading.', function () {
		return alice.run(function () {
			location.reload();
		});
	});

	it('Got Alice.', function () {
		again.alice = browsers.excluding(new panic.ClientList([alice, bob])).pluck(1);
		return again.alice.atLeast(1);
	});

	it('Alice reloaded.', function () {
		return again.alice.run(
			function (test) {
				const env = test.props;
				const gun = Gun('http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
				window.gun = gun;
				window.user = gun.get('pub/alice');
			},
			{ i: 1, config }
		);
	});

	it('Alice write.', function () {
		return again.alice.run(function (test) {
			test.async();
			console.log('write...');
			user
				.get('who')
				.get('said')
				.set(
					{
						what: 'AAA'
					},
					function (ack) {
						if (ack.err) {
							test.fail(ack.err);
							return;
						}
						test.done();
					}
				);
		});
	});

	it('Bob got', function () {
		return bob.run(function (test) {
			test.async();
			setTimeout(function () {
				if ((window.count[1] || '').what !== 'AAA') {
					test.fail("Bob did not get Alice's second message.");
					return;
				}
				test.done();
			}, 500);
		});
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
});
