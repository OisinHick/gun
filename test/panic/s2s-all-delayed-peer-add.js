// PANIC test: like s2s-all.js, but Bob's server starts without peers and adds Alice afterwards.
// Run with: mocha test/panic/s2s-all-delayed-peer-add.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 2,
	browsers: 0,
	dir: __dirname,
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
var alice = servers.pluck(1);
var bob = clients.excluding(alice).pluck(1);

describe('Sync all data from one server to another one added as peer after initialisation!', function () {
	this.timeout(10 * 60 * 1000);

	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('Alice GUN has spawned!', function () {
		return alice.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('gun/lib/fsrm')('', env.i + 'alldata');
				} catch (e) {}
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const port = env.config.port + env.i;
				const Gun = require('gun');

				const peers = [];
				const gun = Gun({ file: env.i + 'alldata', peers, web: server });

				gun.get('a1').put({ a: 1 });
				gun.get('b2').put({ b: 2 });
				gun.get('c3').put({ c: 3 });
				gun.get('d4').put({ d: 4 });

				server.listen(port, function () {
					setTimeout(function () {
						test.done();
					}, 1000);
				});
			},
			{ i: 1, config }
		);
	});

	it('Bob GUN has spawned!', function () {
		return bob.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('gun/lib/fsrm')('', env.i + 'alldata');
				} catch (e) {}
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const port = env.config.port + env.i;
				const Gun = require('gun');

				// Initialise gun with no peers
				const peers = [];
				const gun = Gun({ file: env.i + 'alldata', peers, web: server });

				server.listen(port);
				// Add the other server as a peer
				let i = env.config.servers;
				while (i--) {
					const peerPort = env.config.port + (i + 1);
					if (port != peerPort) {
						// ignore ourselves
						peers.push('http://' + env.config.IP + ':' + peerPort + '/gun');
					}
				}
				console.log(port, ' connect to ', peers);
				gun.opt({ peers });
				// Ask only now: a request is not sent again to peers that are added later.
				console.log("IGNORE 'invalid' WARNINGS!");
				gun.on('out', { '#': 'loadthemall', get: { '#': { '*': '' }, '%': 100000 } });

				setTimeout(function () {
					test.done();
				}, 2000);
			},
			{ i: 2, config }
		);
	});

	it('Bob checked his file!', function () {
		return bob.run(
			function (test) {
				const env = test.props;
				test.async();
				const fs = require('fs');
				// Read a copy, so that the result cannot come from the memory of the running server.
				const copy = env.i + 'alldatacopy';
				require('gun/lib/fsrm')('', copy);
				fs.cpSync(env.i + 'alldata', copy, { recursive: true });
				const Radisk = require('gun/lib/radisk');
				const disk = Radisk({ file: copy, store: require('gun/lib/rfs')({ file: copy }) });
				const expected = { a1: ['a', 1], b2: ['b', 2], c3: ['c', 3], d4: ['d', 4] };
				const separator = String.fromCharCode(27); // between soul and key
				let left = Object.keys(expected).length;
				Object.keys(expected).forEach(function (soul) {
					const key = expected[soul][0];
					disk(soul + separator + key, function (err, data) {
						if (err || !data || data[':'] !== expected[soul][1]) {
							test.fail(soul + ' was not synced!');
							return;
						}
						if (--left === 0) {
							require('gun/lib/fsrm')('', copy);
							test.done();
						}
					});
				});
			},
			{ i: 2, config }
		);
	});

	it('All finished!', function (done) {
		console.log('Done! Cleaning things up...');
		setTimeout(function () {
			done();
		}, 1000);
	});

	after('Everything shut down.', function () {
		return servers.run(function () {
			process.exit();
		});
	});
});
