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
	i: 0,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../../gun.js',
		'/gun/axe.js': __dirname + '/../../../axe.js',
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
					require('fs').unlinkSync(env.i + 'dataaxe');
				} catch (e) {}
				try {
					require('fs').unlinkSync(env.i + 1 + 'dataaxe');
				} catch (e) {}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = require('gun');
				const gun = (global.gun = Gun({ file: env.i + 'dataaxe', web: server, pid: 'Relay_pid' }));
				console.log('		 [ RELAY PID ] ' + gun._.opt.pid);
				Gun.on('create', function (root) {
					this.to.next(root);
					root.on('in', function (msg) {
						console.log('[ GET RELAY ]* PID:' + gun._.opt.pid + ' RELAY MESSAGE: ', msg);
						this.to.next(msg);
					});
					root.on('out', function (msg) {
						console.log('[ OUT RELAY ]* ', msg);
						this.to.next(msg);
					});
				});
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
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						let gun;
						localStorage.clear();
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
									const hash = (msg['#'] ? '_' + msg['#'] : '') + (msg['><'] ? '_O ' : '');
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
			++config.i;
		});
		return Promise.all(tests);
	});

	it('Peers subscribe', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						test.async();
						function done(value, key) {
							test.done();
						}
						gun.get('ref_soul').once(done);
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Check balance!', function () {
		return server.run(function (test) {
			// Array filter that keeps the first of equal values.
			function onlyUnique(value, index, list) {
				return list.indexOf(value) === index;
			}
			console.log('RELAY PID:' + gun._.opt.pid);
			test.async();
			gun.get('balance').once(function (balance, key) {
				const unused = [];
				let i = 0;
				const participants = [];
				const keys = Object.keys(balance._).sort();
				for (i = 0; i < keys.length; ++i) {
					participants.push(balance[keys[i]]);
				}
				participants.sort();
				const pids = Object.keys(balance).sort();
				const sortedPids = Object.keys(balance._['>'])
					.map((soul) => balance[soul].split(' ')[0])
					.filter(onlyUnique)
					.sort();
				const messageIds = Object.keys(balance._['>'])
					.map((soul) => balance[soul].split(' ')[1])
					.filter(onlyUnique);
				const soulsByTime = Object.keys(balance._['>']).sort();
				const table = {};

				for (i = 0; i < soulsByTime.length; ++i) {
					const parts = balance[soulsByTime[i]].split(' ');
					const peerId = parts[0];
					const messageId = parts[1];
					if (!table[messageId]) {
						table[messageId] = [];
					}
					table[messageId].push(peerId);
					if (table[messageId].length > 4) {
						console.log('Ouch!!!!', table);
						test.fail('Msg (' + messageId + ') with more then 4 requests.');
						return;
					}
				}
				for (i = 0; i < sortedPids.length; ++i) {
					if (typeof sortedPids[i] !== 'string') {
						continue;
					}
					const pid = sortedPids[i];
				}
				for (i = 0; i < pids.length; ++i) {
					const previousPid = pids[i - 1];
					const currentPid = pids[i];
					if (!balance[previousPid] || !balance[currentPid]) {
						continue;
					}
					if (typeof balance[previousPid] !== 'string') {
						balance[previousPid] = 'relay';
					}
					if (typeof balance[currentPid] !== 'string') {
						balance[currentPid] = 'relay';
					}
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
