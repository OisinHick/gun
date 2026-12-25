// PANIC stress test for the RAD storage engine.
// Alice saves config.each records, the first server is shut down and another one is started;
// Bob and Carl must then read the records back from disk.
// Run with: mocha test/panic/radisk.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 2,
	browsers: 3,
	each: 100000,
	burst: 1,
	wait: 1,
	dir: __dirname,
	chunk: 1024 * 1024 * 10,
	notrad: false,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};
config.gundir = require('path').resolve(config.dir, '../../') + '/';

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
var spawn = servers.excluding(server).pluck(1);
var browsers = clients.excluding(servers);
var alice = browsers.pluck(1);
var bob = browsers.excluding(alice).pluck(1);
var carl = browsers.excluding(new panic.ClientList([alice, bob])).pluck(1);

describe('Make sure the Radix Storage Engine (RAD) works.', function () {
	this.timeout(5 * 60 * 60 * 1000);

	it('Servers have joined!', function () {
		return servers.atLeast(config.servers);
	});

	it('GUN started!', function () {
		return server.run(
			function (test) {
				const env = test.props;
				test.async();
				if (require('fs').existsSync('radata')) {
					console.log('Please delete previous data first!');
					explode;
					return;
				}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				console.log('??? ===', require('gun/package.json').version);
				const Gun = require('gun');
				const gun = Gun({
					web: server,
					localStorage: env.config.notrad,
					chunk: env.config.chunk,
					file: 'radata'
				});
				server.listen(port, function () {
					test.done();
				});
			},
			{ i: 1, config }
		);
	});

	it(config.browsers + ' browser(s) have joined!', function () {
		require('./util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
		return browsers.atLeast(config.browsers);
	});

	it('Alice save data', function () {
		return alice.run(
			function (test) {
				let timer;
				let raw;
				let total;
				let burstSize;
				let savedCount;
				let i;
				test.async();
				console.log('I AM ALICE');
				localStorage.clear();
				const env = test.props;
				const gun = Gun({
					peers: 'http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun',
					localStorage: false,
					lack: 1000 * 60 * 60
				});
				window.gun = gun;

				const unused = Gun.time.is();
				i = 0;
				savedCount = 0;
				burstSize = env.config.burst;
				total = env.config.each;
				raw = Gun.text.random(200, 'a');

				// Save one record; finish when all of them have been acknowledged.
				function save(i) {
					let acked;
					if (i > total) {
						return clearTimeout(timer);
					}

					const ref = window.gun.get('asdf' + i);
					ref.put({ hello: raw + i }, function (ack) {
						if (ack.err) {
							if (ack.lack) {
								console.log('!!!???', i);
								return test.fail('ACK timed out, turn your lack of ack up or thruput down.');
							}
							return test.fail(ack.err);
						}
						if (acked) {
							return;
						}
						acked = true;
						savedCount++;
						if (!(i % (burstSize * 4))) {
							console.log(i + '/' + total);
						}
						ref.off();
						if (savedCount < total) {
							return;
						}
						console.log('DONE!', savedCount + '/' + total);
						setTimeout(function () {
							test.done();
							setTimeout(function () {
								location = 'http://asdf';
							}, 1500);
						}, 1);
					});
				}
				function burst() {
					for (let j = 0; j <= burstSize; j++) {
						save(++i);
					}
				}
				timer = setInterval(burst, env.config.wait);
			},
			{ i: 1, config }
		);
	});

	it('Shut server down!', function () {
		return server.run(function (test) {
			test.async();
			console.log('giving server time to cool down...');
			setTimeout(function () {
				process.exit();
				test.done();
			}, 100);
		});
	});

	it('GUN spawned!', function () {
		return spawn.run(
			function (test) {
				const env = test.props;
				test.async();
				if (!require('fs').existsSync('radata')) {
					console.log('Server data could not be found!');
					explode;
					return;
				}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = require('gun');
				const gun = Gun({
					web: server,
					localStorage: env.config.notrad,
					chunk: env.config.notrad,
					file: 'radata',
					lack: 1000 * 60 * 60
				});
				server.listen(port, function () {
					test.done();
				});
			},
			{ i: 2, config }
		);
	});

	it('Bob read data', function () {
		this.timeout(1000 * 60 * 60 * 5);
		return bob.run(
			function (test) {
				let $log;
				let raw;
				let total;
				let burstSize;
				let readCount;
				let i;
				let env;
				test.async();
				console.log('I AM BOB');
				localStorage.clear();
				env = test.props;
				const gun = Gun({
					peers: 'http://' + env.config.IP + ':' + (env.config.port + 2) + '/gun',
					localStorage: false
				});
				window.gun = gun;

				const unused = Gun.time.is();
				i = 0;
				readCount = 0;
				burstSize = env.config.burst;
				total = env.config.each / 2;
				raw = Gun.text.random(200, 'a');
				$('body').append($("<div id='log'></div>"));
				$log = $('#log');

				// Read one record; finish when all of them have been received with the right content.
				function check(i) {
					let received;
					if (i > total) {
						return;
					}

					const ref = window.gun.get('asdf' + i);
					ref.on(function (data) {
						if (raw + i !== data.hello) {
							return test.fail('wrong ' + i);
						}
						if (received) {
							return;
						}
						received = true;
						readCount++;
						if (!(i % 1000)) {
							console.log(i + '/' + total);
						}
						if (!(i % 1000)) {
							$log.prepend('<p>' + i + '/' + total + '</p>');
						}
						ref.off();
						if (readCount < total) {
							return;
						}
						console.log('DONE!', readCount + '/' + total);
						$log.prepend('<p>DONE! ' + i + '/' + total + '</p>');
						setTimeout(function () {
							test.done();
							setTimeout(function () {
								location = 'http://asdf';
							}, 1500);
						}, 1);
					});
				}
				function burst() {
					if (i > total) {
						return;
					}
					for (let j = 0; j <= burstSize; j++) {
						check(++i);
					}
					setTimeout(burst, env.config.wait);
				}
				burst();
			},
			{ i: 1, config }
		);
	});

	it('Carl read data', function () {
		this.timeout(1000 * 60 * 60 * 5);
		return carl.run(
			function (test) {
				let $log;
				let raw;
				let total;
				let burstSize;
				let readCount;
				let i;
				let env;
				test.async();
				console.log('I AM CARL');
				localStorage.clear();
				env = test.props;
				const gun = Gun({
					peers: 'http://' + env.config.IP + ':' + (env.config.port + 2) + '/gun',
					localStorage: false
				});
				window.gun = gun;
				const unused = Gun.time.is();
				i = env.config.each / 2;
				readCount = 0;
				burstSize = env.config.burst;
				total = env.config.each;
				raw = Gun.text.random(200, 'a');
				$('body').append($("<div id='log'></div>"));
				$log = $('#log');

				// Read one record; finish when all of them have been received with the right content.
				function check(i) {
					let received;
					if (i > total) {
						return;
					}

					const ref = window.gun.get('asdf' + i);
					ref.on(function (data) {
						if (raw + i !== data.hello) {
							return test.fail('wrong ' + i);
						}
						if (received) {
							return;
						}
						received = true;
						readCount++;
						if (!(i % 1000)) {
							console.log(i + '/' + total);
						}
						if (!(i % 1000)) {
							$log.prepend('<p>' + i + '/' + total + '</p>');
						}
						ref.off();
						if (readCount < total / 2) {
							return;
						}
						console.log('DONE!', readCount + '/' + total);
						$log.prepend('<p>DONE! ' + i + '/' + total + '</p>');
						test.done();
					});
				}
				function burst() {
					if (i > total) {
						return;
					}
					for (let j = 0; j <= burstSize; j++) {
						check(++i);
					}
					setTimeout(burst, env.config.wait);
				}
				burst();
			},
			{ i: 1, config }
		);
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
