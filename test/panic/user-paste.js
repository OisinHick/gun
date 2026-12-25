// PANIC test: one SEA account used in two browsers.
// Alice creates an account and saves a "paste" in it; Bob logs in to the same account and must
// read that paste.
// Run with: mocha test/panic/user-paste.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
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
var bob = browsers.excluding(alice).pluck(1);

describe(
	'User paste, ' + config.browsers + ' browser(s) across ' + config.servers + ' server(s)!',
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
								require('gun/lib/fsrm')('', env.i + 'data');
							} catch (e) {}
							const server = require('http').createServer(function (req, res) {
								res.end('I am ' + env.i + '!');
							});
							const Gun = require(env.config.dir + '/../../');
							Gun({ file: env.i + 'data', web: server, rad: false, localStorage: false });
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
								load('yson.js', function () {
									test.done();
								});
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
							try {
								localStorage.clear();
							} catch (e) {}
							try {
								indexedDB.deleteDatabase('radata');
							} catch (e) {}
							const env = test.props;
							const gun = Gun({ peers: 'http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun' });
							window.gun = gun;
						},
						{ i: (i += 1), config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('Alice creates user', function () {
			return alice.run(function (test) {
				console.log('I AM ALICE');
				test.async();
				gun.user().create('alice', 'password', function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					gun.user().auth('alice', 'password', function (ack) {
						if (ack.err) {
							test.fail(ack.err);
							return;
						}
						test.done();
					});
				});
			}, config);
		});

		it('Bob logs into user', function () {
			return bob.run(function (test) {
				console.log('I AM BOB');
				test.async();
				gun.user().auth('alice', 'password', function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					test.done();
				});
			}, config);
		});

		it('Alice pastes', function () {
			return alice.run(function (test) {
				console.log('paste');
				test.async();
				gun
					.user()
					.get('paste')
					.put('hello world!')
					.on(function (data) {
						// only react to the first value
						if (this.stop) {
							return;
						}
						this.stop = 1;
						if (data !== 'hello world!') {
							test.fail('Alice read back: ' + data);
							return;
						}
						setTimeout(function () {
							test.done();
						}, 1000);
					});
			}, config);
		});

		it('Bob reads', function () {
			return bob.run(function (test) {
				console.log('I AM BOB');
				test.async();
				gun.user().once(function (data) {
					console.log('data!', data);
					if (!data || data.paste !== 'hello world!') {
						test.fail('Bob read: ' + (data && data.paste));
						return;
					}
					test.done();
				});
			}, config);
		});

		after('Everything shut down.', function () {
			require('./util/open').cleanup();
			return servers.run(function () {
				process.exit();
			});
		});
	}
);
