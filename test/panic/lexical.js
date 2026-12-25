/**
 * RAD Lexical search test
 *
 * What we want here: (1) Superpeer and (n) peers
 *  - The Superpeer have a graph with `key(timestamp)->value(value)`
 *  - The peer will run an amount of queries and the total of results are the 'expected results'.
 *
 * Tip: to run this `mocha test/panic/lexical`
 *
 */
var config = {
	IP: require('ip').address(),
	port: process.env.PORT ? parseInt(process.env.PORT) : 8765,
	servers: 1,
	browsers: 1,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/gun/lib/radix.js': __dirname + '/../../lib/radix.js',
		'/gun/lib/radisk.js': __dirname + '/../../lib/radisk.js',
		'/gun/lib/store.js': __dirname + '/../../lib/store.js',
		'/gun/lib/rindexed.js': __dirname + '/../../lib/rindexed.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	},
	wait_map: 700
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

// Runs a lexical query on every client in the list; each must find exactly `count` different keys.
function expectCount(list, lex, count) {
	return list.run(
		function (test) {
			const env = test.props;
			const keys = {};
			test.async();
			ref
				.get({ '%': 100000, '.': env.lex })
				.map()
				.once(function (value, key) {
					if (key && value) {
						keys[key] = true;
					}
				});
			setTimeout(function () {
				const found = Object.keys(keys).sort();
				if (found.length === env.count) {
					test.done();
				} else {
					test.fail('Got ' + found.length + ' results instead of ' + env.count + ': ' + found.join(', '));
				}
			}, env.wait);
		},
		{ lex, count, wait: config.wait_map }
	);
}

describe('RAD Lexical search', function () {
	this.timeout(5 * 60 * 1000);
	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});
	it('GUN server started!', function () {
		return server.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('gun/lib/fsrm')('', 'radata_test_lexical_' + env.i);
				} catch (e) {}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = (global.Gun = require('gun'));
				global.gun = Gun({
					axe: false,
					multicast: false,
					web: server,
					file: 'radata_test_lexical_' + env.i
				});
				server.listen(port, function () {
					test.done();
				});
			},
			{
				i: 1,
				config
			}
		);
	});
	it('Create graph with all days of year 2020', function () {
		return server.run(function (test) {
			test.async();
			const end = Date.parse('2020-12-31T23:59:59Z');
			const ref = (global.ref = gun.get('timenode'));
			for (let time = Date.parse('2020-01-01T00:00:00Z'); time <= end; time += 24 * 60 * 60 * 1000) {
				const timestamp = new Date(time).toISOString();
				const soul = 'timeline_' + timestamp;
				const record = { msg: ' datetime ' + timestamp };
				const node = gun.get(soul).put(record);
				ref.get(timestamp).put(node);
			}
			setTimeout(function () {
				// wait a while for the .put
				test.done();
			}, 1000);
		});
	});
	it('Query server - Between(< item <)', function () {
		return expectCount(server, { '>': '2020-02-01', '<': '2020-02-26' }, 25);
	});
	it('Query server - Higher(>)', function () {
		return expectCount(server, { '>': '2020-12-01' }, 31);
	});
	it('Query server - Lower(<)', function () {
		return expectCount(server, { '<': '2020-02-06' }, 31 + 5);
	});
	// Skipped: a `=` query gets no reply when the relay already has the field in memory.
	it.skip('Query server - Exact match(=)', function () {
		return expectCount(server, { '=': '2020-03-01T00:00:00.000Z' }, 1);
	});
	it('Query server - Prefix match(*)', function () {
		return expectCount(server, { '*': '2020-10-' }, 31);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		require('./util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
		return browsers.atLeast(config.browsers);
	});
	it('Browsers initialized gun!', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client) {
			tests.push(
				client.run(
					function (test) {
						test.async();
						localStorage.clear();

						const env = test.props;
						const options = {
							peers: ['http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun'],
							localStorage: false
						};
						const pid = location.hash.slice(1);
						if (pid) {
							options.pid = pid;
						}
						Gun.on('opt', function (root) {
							this.to.next(root);
							root.on('hi', function () {
								document.title = 'RAD test PID: ' + this.on.opt.pid;
							});
						});
						setTimeout(function () {
							const gun = (window.gun = Gun(options));
							window.ref = gun.get('timenode');
							test.done();
						}, 1000);
					},
					{
						i: (i += 1),
						config
					}
				)
			);
		});
		return Promise.all(tests);
	});

	it('Query browser - Between(< item <)', function () {
		return expectCount(browsers, { '>': '2020-06-01', '<': '2020-09-01' }, 30 + 31 + 31);
	});
	it('Query browser - Higher(>)', function () {
		return expectCount(browsers, { '>': '2020-11-01' }, 61);
	});
	it('Query browser - Lower(<)', function () {
		return expectCount(browsers, { '<': '2020-02-05' }, 35);
	});
	// Skipped: a `=` query gets no reply when the relay already has the field in memory.
	it.skip('Query browser - Exact match(=)', function () {
		return expectCount(browsers, { '=': '2020-06-01T00:00:00.000Z' }, 1);
	});
	it('Query browser - Prefix match(*)', function () {
		return expectCount(browsers, { '*': '2020-10-' }, 31);
	});

	it('Wait...', function (done) {
		setTimeout(done, 3000);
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
