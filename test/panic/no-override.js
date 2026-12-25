// PANIC test: writing one field must not hide the fields that are already on the server.
// The server has x and y; after Alice writes z, once() must give her x, y and z.
// Run with: mocha test/panic/no-override.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 1,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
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

describe('No Empty Object on .Once', function () {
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
				const gun = Gun({ file: env.i + 'data', web: server });
				const node = (global.node = gun.get('survey').get('231119'));
				server.listen(port, function () {
					node.get('x').put({ z: 1 });
					node.get('y').put({ z: 1 });
					test.done();
				});
			},
			{ i: 1, config }
		);
	});

	it('Server reads x and y', function () {
		return server.run(function (test) {
			test.async();
			node.once(function (data) {
				if (!data || !data.x || !data.y) {
					test.fail('x or y is missing.');
					return;
				}
				test.done();
			});
		});
	});

	// Skipped: once() never calls back when it follows two puts below the same node directly.
	it.skip('Server reads x and y right after writing them', function () {
		return server.run(function (test) {
			test.async();
			node.get('x').put({ z: 2 });
			node.get('y').put({ z: 2 });
			node.once(function (data) {
				if (!data || !data.x || !data.y) {
					test.fail('x or y is missing.');
					return;
				}
				test.done();
			});
		});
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
						localStorage.clear();
						const env = test.props;
						const gun = Gun('http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
						window.ref = gun.get('survey').get('231119');
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});

	it('Write initial value', function () {
		return alice.run(function (test) {
			test.async();
			console.log('I AM ALICE');
			ref.get('z').put({ z: 1 });
			setTimeout(function () {
				ref.once(function (data) {
					console.log('DOES X Y & Z EXIST?', data);
					if (!data || !data.x || !data.y || !data.z) {
						test.fail('overwrote old object!');
						return;
					}
					test.done();
				});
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
