// PANIC test: end-to-end encrypted private messages.
// Alice and Bob log in with fixed key pairs, derive a shared secret and send each other one
// message; both must be able to decrypt both messages.
// Run with: mocha test/panic/thread.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js',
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

describe('Private Message Threading', function () {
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

	it('Browsers initiate user!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						let fromThem;
						let toThem;
						let secret;
						let them;
						let me;
						let gun;
						test.async();
						localStorage.clear();
						const env = test.props;
						console.log('I AM!!!!', env.i);
						gun = window.gun = Gun('http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
						const alice = (window.alice = {
							pub: 'iYIONCL4rq6-SqmXHjDBoWBJIuhReIHy7MtzBp0zEiw.OXqW4c-FnmcbG2K9IM4avl8WyULHvZxQIyvgTH25PSo',
							priv: '5xIKfcjHSrPPr9u80YVJjDITMsif-MHYQyKY7xH-474',
							epub: '4Goj7wufxhuyc7IdIMInEOqXgNHaZi8mCWgDGrQIikI.2oTovqZJb8Ez-GB4VEIVU4ixWlshPwt-99hcZk9i63E',
							epriv: '6ut8nfxpGSBbyBoZso7QU7jyhiYGRgZZ4LPAtJvWQsQ'
						});
						const bob = (window.bob = {
							pub: 'xDAF7JiabamDhUiUFuh4dI8cjRM-yIZwYInzoKoOLlQ.qyBHHKvFhNs0BesfWmpkkg-AyBslWgQ5NtIjZjtzpRM',
							priv: 'skNy4i4FGFZudqxgkPYMjnggylMu_fZnl-vLref1Hl0',
							epub: 'ZiCAyWdAixUxYr0I4KRI2raWDXwj0dQltMvdR0_Eld8.Vjz_pGf2LE6i1Qi-8je9U42mnjoPyB50S2dmXZpnC_E',
							epriv: 'JdGqj9E_VzfjgLdi0fpj1VjeP5tKPYfstpd1n9DQklg'
						});
						me = window.me = env.i - 1 ? bob : alice; // the browsers run the same code; only their account differs
						them = window.them = env.i - 1 ? alice : bob;
						window.count = 0;
						window.check = {};
						// Show and record every message of one conversation node, each message once.
						window.thread = function thread(node) {
							node.on((msgs) => {
								for (const time in msgs) {
									// don't load ones already loaded
									if (thread[time]) {
										continue;
									}
									thread[time] = 1;
									node.get(time).on(async function (chat) {
										if (!chat.msg) {
											return;
										}
										const msg = await SEA.decrypt(chat.msg, secret);
										console.log('chat:::::::::::::::::', msg);
										window.check[chat.pub + chat.count] = msg;
										$('<li>').text(msg).appendTo('#chats');
									});
								}
							});
						};

						gun.user().auth(me, null, function () {
							console.log('logged in');
							start();
							setTimeout(function () {
								test.done();
							}, 2000);
						});
						// Derive the shared secret, then listen to both sides: our messages to them and theirs to us.
						async function start() {
							secret = await SEA.secret(me.epub, them);
							toThem = gun.user().get('pchat').get(them.pub);
							fromThem = gun.user(them.pub).get('pchat').get(me.pub);
							// TODO: GUN should do this threading itself; for now it is done by hand.
							thread(toThem);
							thread(fromThem);
						}
						// Encrypt `text` and save it in our conversation node, keyed by time.
						window.send = async function send(text, callback) {
							const time = Date.now();
							const encrypted = await SEA.encrypt(text, secret);
							const msg = {
								msg: encrypted,
								pub: me.pub,
								time,
								count: ++window.count,
								only_for_test: text
							};
							console.log('send', msg);
							toThem.get(time).put(msg, callback);
						};
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Alice send PM', function () {
		return alice.run(function (test) {
			test.async();
			console.log('I AM ALICE');
			send('I am Alice!', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				setTimeout(function () {
					test.done();
				}, 2000);
			});
		});
	});

	it('Bob send PM', function () {
		return bob.run(function (test) {
			test.async();
			console.log('I AM BOB');
			send('I am Bob!', function (ack) {
				if (ack.err) {
					test.fail(ack.err);
					return;
				}
				setTimeout(function () {
					test.done();
				}, 2000);
			});
		});
	});

	it('Wait...', function (done) {
		setTimeout(done, 2000);
	});

	it('Alice & Bob both got each other PM', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						if (Object.keys(window.check).length !== 2) {
							test.fail('Expected 2 messages, got ' + Object.keys(window.check).length);
							return;
						}
						if (!window.check[window.me.pub + 1]) {
							test.fail('My own message is missing.');
							return;
						}
						if (!window.check[window.them.pub + 1]) {
							test.fail('Their message is missing.');
							return;
						}
						test.done();
					},
					{ i: (i += 1), config }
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
});
