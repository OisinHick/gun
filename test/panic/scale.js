// PANIC stress test: drives the UI of examples/contact in many browsers, over HTTPS.
// Every browser signs up through the page, waits for the login and types a new user name.
// Run with: mocha test/panic/scale.js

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

var fs = require('fs');
var server = require('https').createServer({
	key: fs.readFileSync(__dirname + '/../https/server.key'),
	cert: fs.readFileSync(__dirname + '/../https/server.crt'),
	ca: fs.readFileSync(__dirname + '/../https/ca.crt'),
	rejectUnauthorized: false
});

var panic = require('panic-server');
panic
	.server(server)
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
	panic: 'https://' + config.IP + ':' + config.port
});

// The Node.js clients are the relays, all others are browsers.
var servers = clients.filter('Node.js');
var browsers = clients.excluding(servers);

describe('Stress test GUN with SEA users causing PANIC!', function () {
	this.timeout(10 * 60 * 1000);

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
						require('gun/lib/fsrm')('', env.i + 'data');
						const panicUrl = 'https://' + env.config.IP + ':' + env.config.port;
						require('gun/test/https/test')(
							env.config.port + env.i,
							env.i + 'data',
							function () {
								test.done();
							},
							function (file) {
								file = file.toString();
								if (file.indexOf('<script src="/gun.js"></script>') <= 0) {
									return;
								}
								file = file.replace(
									'<script src="/gun.js"></script>',
									"<script src='" +
										panicUrl +
										"/panic.js'></script><script>panic.server('" +
										panicUrl +
										"')</script><script src='/gun.js'></script><script>localStorage.clear();sessionStorage.clear();</script>"
								);
								return file;
							}
						);
					},
					{ i: (i += 1), config }
				)
			);
		});
		// Go on only when every server has started.
		return Promise.all(tests);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		require('./util/open').web(
			config.browsers,
			'https://' + config.IP + ':' + (config.port + 1) + '/contact/index.html',
			{ ignoreHTTPSErrors: true } // the test certificate is self-signed
		);
		return browsers.atLeast(config.browsers);
	});

	it('Use UI to create user.', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						test.async();
						localStorage.clear();
						sessionStorage.clear();
						$('#sign').find('input').first().val(env.id);
						setTimeout(function () {
							$('#sign')
								.find('input')
								.last()
								.val('pass' + env.id + 'phrase');
						}, 750 * 1);
						setTimeout(function () {
							$('#sign').find('button').last().trigger('click');
						}, 750 * 2);
						setTimeout(function () {
							test.done();
						}, 750 * 3);
					},
					{ i: (i += 1), id, config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Load user UI once logged in.', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						test.async();
						setTimeout(function waitForLogin() {
							if (!user.is) {
								return setTimeout(waitForLogin, 500);
							}
							test.done();
						}, 750);
					},
					{ i: (i += 1), id, config }
				)
			);
		});
		return Promise.all(tests);
	});

	it("Update user's name!", function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						test.async();
						setTimeout(function () {
							location.hash = 'person/' + user.is.pub;
							const $name = $('#person').find('h2').first();
							const pause = 250;
							setTimeout(function () {
								$name.text(env.id.slice(0, 1));
								$name.trigger('keyup');
							}, pause * 1);
							setTimeout(function () {
								$name.text(env.id.slice(0, 2));
								$name.trigger('keyup');
							}, pause * 2);
							setTimeout(function () {
								$name.text(env.id.slice(0, 3));
								$name.trigger('keyup');
							}, pause * 3);
							setTimeout(function () {
								$name.text(env.id.slice(0, 4));
								$name.trigger('keyup');
							}, pause * 4);
							setTimeout(function () {
								$name.text(env.id.slice(0, 5));
								$name.trigger('keyup');
							}, pause * 5);
							setTimeout(function () {
								user
									.get('who')
									.get('name')
									.once(function (name) {
										location.hash = 'people';
										if (name !== env.id.slice(0, 5)) {
											test.fail('The new name was not saved: ' + name);
											return;
										}
										test.done();
									});
							}, 2000);
						}, 3000 * env.i);
					},
					{ i: (i += 1), id, config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(function () {
			done();
		}, 2000);
	});

	after('Everything shut down.', function () {
		require('./util/open').cleanup();
		return servers.run(function () {
			process.exit();
		});
	});
});
