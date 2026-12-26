/**
 * AXE test loadbalance
 *
 * Bob, Carl, Dave, Ed, subscribed to Zebra(relay).
 *
 * Test case 3) Bob Carl Dave Ed browser peers, all subscribed to Zebra(Relay). Alice joins, gets Zebra. Relay should only load balance GET to 3 other peers, as acks will have matching hashes and therefore stop propagating. (if acks are inconsistent, it will keep propagating, but we're not testing that here). The tricky thing is you'll have to hijack requests to make sure the 4th peer doesn't get the GET.
 */

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 4,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../../gun.js',
		'/gun/axe.js': __dirname + '/../../../axe.js',
		'/gun/lib/radix.js': __dirname + '/../../../lib/radix.js',
		'/gun/lib/webrtc.js': __dirname + '/../../../lib/webrtc.js',
		'/jquery.js': __dirname + '/../../../examples/jquery.js'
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
			return { type: 'node', port: config.port + (i + 1) };
		}),
	panic: 'http://' + config.IP + ':' + config.port
});

var servers = clients.filter('Node.js');
var server = servers.pluck(1);
var browsers = clients.excluding(servers);

describe('AXE Test: LOADBALANCE', function () {
	this.timeout(5 * 60 * 1000);

	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('GUN started!', function () {
		return server.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('gun/lib/fsrm')('', env.i + 'dataaxe');
				} catch (e) {}
				try {
					require('gun/lib/fsrm')('', env.i + 1 + 'dataaxe');
				} catch (e) {}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = require('gun');
				const gun = (global.gun = Gun({ file: env.i + 'dataaxe', web: server, pid: 'Relay_pid' }));
				console.log('		 [ RELAY PID ] ' + gun._.opt.pid);
				server.listen(port, function () {
					test.done();
				});
				gun.get('ref_soul').put({ hi: 'value_' + String.random(3) });
			},
			{ i: 1, config }
		);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		require('../util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
		return browsers.atLeast(config.browsers);
	});

	it('Browsers initialized gun!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						let gun;
						localStorage.clear();
						// Without a list of its own, gun/axe.js gets one of public relays, and the test would talk to them.
						localStorage.peers =
							'http://' + test.props.config.IP + ':' + (test.props.config.port + 1) + '/gun';
						window.uuid = function (length) {
							return new Date(Gun.state()).toISOString() + '/' + String.random(length || 3);
						};
						const env = test.props;
						const options = {
							peers: ['http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun'],
							uuid
						};

						Gun.on('create', function (root) {
							this.to.next(root);
							root.on('in', function (msg) {
								this.to.next(msg);
								if (msg.get && msg.get['#'] && msg.get['#'] !== 'balance') {
									++gun.total_gets; // count the GETs that this peer receives
									gun.get('balance').set(gun._.opt.pid + ' ' + (msg['#'] ? '_msg_id_' + msg['#'] : ''));
								}
							});
						});
						gun = window.gun = Gun(options);
						gun.total_gets = 0;
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Peers subscribe', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						test.async();
						gun.get('ref_soul').once(function () {
							test.done();
						});
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Check balance!', function () {
		return server.run(function (test) {
			test.async();
			gun.get('balance').once(function (balance) {
				if (!balance) {
					test.fail('No browser reported a GET.');
					return;
				}
				// Every entry is '<peer id> <message id>': collect which peers got each message.
				const table = {};
				Object.keys(balance._['>']).forEach(function (soul) {
					const parts = balance[soul].split(' ');
					(table[parts[1]] = table[parts[1]] || []).push(parts[0]);
				});
				console.log(table);
				const tooMany = Object.keys(table).filter(function (messageId) {
					return table[messageId].length > 4;
				});
				if (tooMany.length) {
					test.fail('Messages with more than 4 requests: ' + tooMany.join(', '));
					return;
				}
				setTimeout(test.done, 1000);
			});
		});
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(done, 2000);
	});

	after('Everything shut down.', function () {
		if (!require('../util/open').cleanup()) {
			browsers.run(function () {
				setTimeout(function () {
					location.reload();
				}, 15 * 1000);
			});
		}
		return servers.run(function () {
			process.exit();
		});
	});
});
