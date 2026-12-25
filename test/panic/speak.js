// PANIC stress test: many SEA users who send and read messages at once, over HTTPS.
// Every browser creates an account and saves config.each messages; the test ends when each
// browser has received the messages of all others.
// Run with: mocha test/panic/speak.js (open the browser pages by hand)

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	each: 250,
	burst: 1, // must be at least 1
	wait: 1,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js',
		'/cryptomodules.js': __dirname + '/../../lib/cryptomodules.js',
		'/sea.js': __dirname + '/../../sea.js'
	}
};

var fs = require('fs');
var server = require('https').createServer({
	key: fs.readFileSync(__dirname + '/../https/server.key'),
	cert: fs.readFileSync(__dirname + '/../https/server.crt'),
	ca: fs.readFileSync(__dirname + '/../https/ca.crt'),
	requestCert: true,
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
						try {
							require('fs').unlinkSync(env.i + 'data');
						} catch (e) {
							console.log('!!! WARNING !!!! MUST MANUALLY REMOVE OLD DATA!!!!, e');
						}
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
		console.log(
			'PLEASE OPEN https://' + config.IP + ':' + config.port + ' IN ' + config.browsers + ' BROWSER(S)!'
		);
		return browsers.atLeast(config.browsers);
	});

	it('Browsers load SEA!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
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
		const ids = {};
		let i = 0;
		// Give every browser the IDs of all browsers, so that each can check the data of the others.
		browsers.each(function (client, id) {
			ids[id] = 1;
		});
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						localStorage.clear();
						const env = (window.env = test.props);
						const peers = [];
						let i = env.config.servers;
						while (i--) {
							// One peer URL per server.
							peers.push('https://' + env.config.IP + ':' + (env.config.port + (i + 1)) + '/gun');
						}
						const gun = (window.gun = Gun(peers));
						const user = (window.user = gun.user());
						const go = (window.go = { num: 0, total: 0, users: {}, pub: {} });
						window.ID = env.id;
						go.check = Gun.obj.map(env.ids, function (value, id, add) {
							// Every browser saves `each` messages: these are the keys that must arrive.
							go.users[id] = true; // set an outstanding flag to check against.
							let i = env.config.each;
							while (i--) {
								add(id + (i + 1), 1);
								go.total += 1;
							}
						});

						console.log(peers, go);
					},
					{ i: (i += 1), id, ids, config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('All users created!', function () {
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
						test.async();

						gun.on('secure', function (message) {
							let invalid;
							/* enforce some rules about shared app level data */
							if (!message.put || !message.put.users) {
								return;
							}

							Gun.node.is(message.put.users, function (value, key) {
								Gun.SEA.read(value, false, function (link) {
									if ('alias/' + key === Gun.val.link.is(link)) {
										return;
									}
									invalid = true;
								});
								if (invalid) {
									return invalid;
								}
							});
							if (invalid) {
								return;
							}
							this.to.next(message);
						});

						const unsafepassword = 'asdf' + ID;
						console.log('sign in and up:', ID);
						window.user.create(ID, unsafepassword, function (ack) {
							if (ack.err || !ack.pub) {
								return;
							}
							window.pub = ack.pub;
							gun
								.get('users')
								.get(ID)
								.put(gun.get('alias/' + ID));
							console.log('signed up', ack.pub);
							console.debug.j = 1;
							window.user.auth(ID, unsafepassword, function (ack) {
								console.debug.j = 0;
								console.log('signed in', ack);
								if (ack.err || !ack.pub) {
									return;
								}
								test.done();
							});
						});
					},
					{ i: (i += 1), id, ids, config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Start reading and sending messages!', function () {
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
						let last;
						let $verifiedCount;
						let timer;
						let saidNode;
						test.async();

						gun
							.get('users')
							.map()
							.map()
							.get('who')
							.get('said')
							.map()
							.on(function (msg) {
								check(msg);
							});

						saidNode = user.get('who').get('said');

						// Save message number `i`, tagged with our key and browser ID so that others can check it off.
						function sendMessage(i) {
							const what = i + '|||' + 'Hello world!' + '|||' + pub + '|||' + ID;
							saidNode.set({
								what
							});
						}
						/* TODO: sometimes sign in hangs */
						console.log('<<<<< START >>>>>');
						let i = 0;
						timer = setInterval(function frame(unused, remaining) {
							if (!remaining && (remaining = env.config.burst) >= 2) {
								while (--remaining) {
									frame(i, true);
								}
								return;
							}
							if (env.config.each <= i) {
								clearTimeout(timer);
								return;
							}
							sendMessage((i += 1));
						}, env.config.wait || 1);

						const col = $('<div>').css({
							width: 250,
							position: 'relative',
							float: 'left',
							border: 'solid 1px black'
						});
						const cols = {};
						const report = $('<div>')
							.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
							.text(' / ' + go.total + ' Verified')
							.prependTo('body');
						$verifiedCount = $('<span>').text(0).prependTo(report);
						last = $('<div>').text('Processing: ').css({ border: 'solid 1px black' }).appendTo('body');
						last = $('<span>').text(' ').appendTo(last);

						// Check a received message off the list, and see if everything is in once traffic pauses.
						function check(data) {
							data = data.what.split('|||');
							const msg = { num: data[0], what: data[0] + ' ' + data[1], who: data[2], id: data[3] };
							let who;
							if (!go.pub[msg.who]) {
								go.pub[msg.who] = msg.id;
								go.users[msg.id] = false;
							}
							if (!go.check[msg.id + msg.num]) {
								return;
							}
							go.check[msg.id + msg.num] = false;
							clearTimeout(end.to);
							end.to = setTimeout(end, 9);
							$verifiedCount.text(++go.num);
							last.text(msg.what);
						}

						// Finish when every user has been heard and every expected message has arrived.
						function end() {
							const wait = Gun.obj.map(go.users, function (value) {
								if (value) {
									return true;
								}
							});
							if (wait) {
								return;
							}
							const more = Gun.obj.map(go.check, function (value) {
								if (value) {
									return true;
								}
							});
							if (more) {
								return;
							}
							test.done();
						}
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
		}, 2000);
	});

	after('Everything shut down.', function () {
		require('./util/open').cleanup();
		return servers.run(function () {
			process.exit();
		});
	});
});
