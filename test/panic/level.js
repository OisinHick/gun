// PANIC test: the LevelDB storage adapter (lib/level.js).
// Alice saves data, a server stores it in LevelDB and all of them are closed; a new server (Bob)
// must then read the data from the database.
// Needs the leveldown, levelup and encoding-down packages.
// Run with: mocha test/panic/level.js

const panic = require('panic-server');
const clients = panic.clients;
const manager = require('panic-manager')();
// Without AXE, because with it Alice would only send her data to a server that has asked for it.
const opts = { radisk: false, localStorage: false, file: false, axe: false };

require('events').EventEmitter.defaultMaxListeners = Infinity;

const config = {
	ip: require('ip').address(),
	port: 8765,
	servers: 3,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};

const panicServer = panic.server();
panicServer
	.on('request', (req, res) => {
		if (config.route[req.url]) {
			require('fs').createReadStream(config.route[req.url]).pipe(res);
		}
	})
	.listen(config.port);

manager.start({
	clients: Array(config.servers)
		.fill()
		.map((unused, i) => ({
			type: 'node',
			port: config.port + i + 1
		})),
	panic: `http://${config.ip}:${config.port}`
});

const servers = clients.filter('Node.js');
const server = servers.pluck(1);
const alice = servers.excluding(server).pluck(1);
const bob = servers.excluding(server).excluding(alice).pluck(1);

describe('Make sure the leveldb storage engine works', function () {
	this.timeout(5 * 60 * 60 * 1000);

	it('servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('GUN started!', function () {
		return server.run(
			function (test) {
				test.async();
				const { config, opts } = test.props;

				const leveldown = require('leveldown');
				const encode = require('encoding-down');
				const levelup = require('levelup');

				if (require('fs').existsSync('./lvldata')) {
					test.fail('Please delete the folder lvldata of an earlier run first!');
					return;
				}

				// Initialize leveldb
				const level = (global.level = levelup(encode(leveldown('./lvldata'), { valueEncoding: 'json' })));

				// Load the libraries under test
				const Gun = require('gun');
				const debug = require('gun/lib/level');

				// Track state (so we can wait on put, it's called late by radisk)
				global.state = 0;
				debug.on('put', () => global.state++);

				// Create server
				opts.web = require('http').createServer(function (req, res) {
					res.end('Number five is alive!');
				});

				// Initialize gun & start server
				global.gun = Gun({ ...opts, level });
				opts.web.listen(config.port + 1, function () {
					test.done();
				});
			},
			{ config, opts }
		);
	});

	it('Alice saves data', function () {
		return alice.run(
			function (test) {
				test.async();
				const { config, opts } = test.props;
				const Gun = require('gun');

				// Start gun
				const gun = Gun({
					...opts,
					peers: 'http://' + config.ip + ':' + (config.port + 1) + '/gun',
					lack: 1000 * 60 * 60
				});

				// Save data
				// Timeout allows callbacks to fire before server read
				const ref = gun.get('asdf');
				ref.put({ hello: 'world' });
				setTimeout(() => {
					test.done();
				}, 1);
			},
			{ config, opts }
		);
	});

	it('Server read data', function () {
		return server.run(function (test) {
			test.async();

			// Read data (triggers fetch from alice + write to disk)
			const ref = gun.get('asdf');
			ref.on((data) => {
				if (data.hello !== 'world') {
					return test.fail('Invalid data returned');
				}
				ref.off();
				test.done();
			});
		});
	});

	it('Wait for server to store', function () {
		return server.run(function (test) {
			test.async();
			setTimeout(function awaitState() {
				if (global.state < 2) {
					return setTimeout(awaitState, 50);
				}
				test.done();
			}, 50);
		});
	});

	it('Close all original running nodes', function () {
		return new panic.ClientList([server, alice]).run(function () {
			if (global.level) {
				global.level.close(function () {
					process.exit();
				});
			} else {
				process.exit();
			}
		});
	});

	it('Start bob', function () {
		return bob.run(
			function (test) {
				test.async();
				const { config, opts } = test.props;

				const leveldown = require('leveldown');
				const encode = require('encoding-down');
				const levelup = require('levelup');

				// Initialize gun opts
				const level = (global.level = levelup(encode(leveldown('./lvldata'), { valueEncoding: 'json' })));

				// Load the libraries under test
				const Gun = require('gun');
				require('gun/lib/level');

				// Create server
				opts.web = require('http').createServer((req, res) => {
					res.end('Number five is alive!');
				});

				// Initialize gun & start server
				global.gun = Gun({ ...opts, level });
				opts.web.listen(config.port + 1, () => {
					test.done();
				});
			},
			{ config, opts }
		);
	});

	it('Bob read', function () {
		return bob.run(function (test) {
			test.async();

			// Read data
			const ref = gun.get('asdf');
			ref.on((data) => {
				if (data.hello !== 'world') {
					return test.fail('Invalid data returned');
				}
				ref.off();
				test.done();
			});
		});
	});

	it('Shutdown bob', function () {
		return clients.run(function () {
			process.exit();
		});
	});

	it('All finished!', function (done) {
		panicServer.close();
		done();
	});
});
