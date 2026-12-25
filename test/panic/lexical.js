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
var server = (global.server = servers.pluck(1));
var server2 = servers.excluding(server).pluck(1);
var browsers = clients.excluding(servers);
var alice = browsers.pluck(1);
var bob = browsers.excluding(alice).pluck(1);
var john = browsers.excluding(alice).excluding(bob).pluck(1);

describe('RAD Lexical search Test!           ', function () {
	this.timeout(5 * 60 * 1000);
	it('Servers have joined!                   ', function () {
		return servers.atLeast(config.servers);
	});
	it('GUN server started!                    ', function () {
		return server.run(
			function (test) {
				const env = test.props;
				test.async();
				try {
					require('fs').unlinkSync('radata_test_lexical_' + env.i);
				} catch (e) {}
				try {
					require('fs').unlinkSync('radata_test_lexical_' + (env.i + 1));
				} catch (e) {}
				const port = env.config.port + env.i;
				const server = require('http').createServer(function (req, res) {
					res.end('I am ' + env.i + '!');
				});
				const Gun = (global.Gun = require('gun'));
				const gun = (global.gun = Gun({
					axe: false,
					multicast: false,
					web: server,
					file: 'radata_test_lexical_' + env.i
				}));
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
			const unused = 0;
			graph = gun._.graph;
			timenode = {};
			start = new Date('2020-01-01T00:00:00Z');
			end = new Date('2020-12-31T23:59:59Z');
			startt = start.getTime();
			endt = end.getTime();
			p = startt;
			const ref = (global.ref = gun.get('timenode'));
			while (p <= endt) {
				const date = new Date(p);
				const timestamp = date.toISOString();
				const soul = 'timeline_' + timestamp;
				const record = { msg: ' datetime ' + timestamp };
				const node = gun.get(soul).put(record);
				ref.get(timestamp).put(node);

				p = p + 24 * 60 * 60 * 1000; // one day
			}
			setTimeout(function () {
				// wait a while for the .put
				test.done();
			}, 1000);
		});
	});
	it('Query server - Between(< item <)      ', function () {
		let i = 0;
		return server.run(
			function (test) {
				const env = test.props;
				const failTimer = setTimeout(function () {
					test.fail('Error: No response.');
				}, 5000);
				const results = [];
				const query = { '%': 100000, '.': { '>': '2020-02-01', '<': '2020-02-26' } };
				test.async();
				ref
					.get(query)
					.map()
					.once(function (value, key) {
						if (key && value) {
							results.push(key);
						}
					});
				const checkTimer = setTimeout(function () {
					const expectedCount = 25;
					const uniqueResults = results
						.filter(function (value, i, list) {
							return list.indexOf(value) === i;
						})
						.sort();
					clearTimeout(failTimer);
					if (uniqueResults.length === expectedCount) {
						test.done();
					} else {
						console.log(
							'RESULTS Query server - Between(< item <): ',
							uniqueResults.length,
							uniqueResults.join(', ')
						);
						test.fail('Error: get ' + uniqueResults.length + ' attributes.');
					}
				}, env.config.wait_map);
			},
			{
				i: (i += 1),
				config
			}
		);
	});
	it('Query server - Higher(>)               ', function () {
		let i = 0;
		return server.run(
			function (test) {
				const env = test.props;
				const failTimer = setTimeout(function () {
					test.fail('Error: No response.');
				}, 5000);
				const results = [];
				const query = { '%': 100000, '.': { '>': '2020-12-01' } };
				test.async();
				ref
					.get(query)
					.map()
					.once(function (value, key) {
						if (key && value) {
							results.push(key);
						}
					});
				const checkTimer = setTimeout(function () {
					const expectedCount = 31;
					const uniqueResults = results
						.filter(function (value, i, list) {
							return list.indexOf(value) === i;
						})
						.sort();
					clearTimeout(failTimer);
					if (uniqueResults.length === expectedCount) {
						test.done();
					} else {
						console.log('RESULTS Query server - Higher(>): ', uniqueResults.length, uniqueResults.join(', '));
						test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
					}
				}, env.config.wait_map);
			},
			{
				i: (i += 1),
				config
			}
		);
	});
	it('Query server - Lower(<)                ', function () {
		let i = 0;
		return server.run(
			function (test) {
				test.async();
				const env = test.props;
				const failTimer = setTimeout(function () {
					test.fail('Error: No response.');
				}, 5000);
				const results = [];
				const query = { '%': 100000, '.': { '<': '2020-02-06' } };
				ref
					.get(query)
					.map()
					.once(function (value, key) {
						if (key && value) {
							results.push(key);
						}
					});
				const checkTimer = setTimeout(function () {
					const expectedCount = 37;
					const uniqueResults = results
						.filter(function (value, i, list) {
							return list.indexOf(value) === i;
						})
						.sort();
					clearTimeout(failTimer);
					if (uniqueResults.length === expectedCount) {
						test.done();
					} else {
						console.log('RESULTS Query server - Lower(<): ', uniqueResults.length, uniqueResults.join(', '));
						test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
					}
				}, env.config.wait_map);
			},
			{
				i: (i += 1),
				config
			}
		);
	});
	it('Query server - Exact match(=)          ', function () {
		let i = 0;
		return server.run(
			function (test) {
				const env = test.props;
				const failTimer = setTimeout(function () {
					test.fail('Error: No response.');
				}, 5000);
				const results = [];
				const query = { '%': 100000, '.': { '=': '2020-03-01T00:00:00.000Z' } };
				test.async();
				ref
					.get(query)
					.map()
					.once(function (value, key) {
						if (key && value) {
							results.push(key);
						}
					});
				const checkTimer = setTimeout(function () {
					const expectedCount = 1;
					const uniqueResults = results
						.filter(function (value, i, list) {
							return list.indexOf(value) === i;
						})
						.sort();
					clearTimeout(failTimer);
					if (uniqueResults.length === expectedCount) {
						test.done();
					} else {
						console.log(
							'RESULTS Query server - Exact match(=): ',
							uniqueResults.length,
							uniqueResults.join(', ')
						);
						test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
					}
				}, env.config.wait_map);
			},
			{
				i: (i += 1),
				config
			}
		);
	});
	it('Query server - Prefix match(*)         ', function () {
		let i = 0;
		return server.run(
			function (test) {
				const env = test.props;
				const failTimer = setTimeout(function () {
					test.fail('Error: No response.');
				}, 5000);
				const results = [];
				const query = { '%': 100000, '.': { '*': '2020-10-' } };
				test.async();
				ref
					.get(query)
					.map()
					.once(function (value, key) {
						if (key && value) {
							results.push(key);
						}
					});
				const checkTimer = setTimeout(function () {
					const expectedCount = 31;
					const uniqueResults = results
						.filter(function (value, i, list) {
							return list.indexOf(value) === i;
						})
						.sort();
					clearTimeout(failTimer);
					if (uniqueResults.length === expectedCount) {
						test.done();
					} else {
						console.log('RESULTS Query server - Prefix match(*): ', uniqueResults.length, uniqueResults);
						test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
					}
				}, env.config.wait_map);
			},
			{
				i: (i += 1),
				config
			}
		);
	});

	it(config.browsers + ' browser(s) have joined!              ', function () {
		console.log(
			'PLEASE OPEN http://' + config.IP + ':' + config.port + ' IN ' + config.browsers + ' BROWSER(S)!'
		);
		return browsers.atLeast(config.browsers);
	});
	it('Browsers initialized gun!              ', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						test.async();
						localStorage.clear();
						console.log('Clear localStorage!!!');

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
							root.on('hi', function (peer) {
								document.title = 'RAD test PID: ' + this.on.opt.pid;
							});
						});
						setTimeout(function () {
							const gun = (window.gun = Gun(options));
							const ref = (window.ref = gun.get('timenode'));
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

	it('Query browser - Between(< item <)     ', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						const failTimer = setTimeout(function () {
							test.fail('Error: No response.');
						}, 6000);
						const results = [];
						const query = { '%': 100000, '.': { '>': '2020-06-01', '<': '2020-09-01' } };
						test.async();
						ref
							.get(query)
							.map()
							.once(function (value, key) {
								if (key && value) {
									results.push(key);
								}
							});
						const checkTimer = setTimeout(function () {
							const expectedCount = 30 + 31 + 31;
							const uniqueResults = results
								.filter(function (value, i, list) {
									return list.indexOf(value) === i;
								})
								.sort();
							clearTimeout(failTimer);
							if (uniqueResults.length === expectedCount) {
								test.done();
							} else {
								console.log(
									'RESULTS Query browser - Between(< item <): ',
									uniqueResults.length,
									uniqueResults.join(', ')
								);
								test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
							}
						}, env.config.wait_map);
					},
					{ i: (i += 1), config }
				)
			);
		});
		return Promise.all(tests);
	});
	it('Query browser - Higher(>)              ', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						const failTimer = setTimeout(function () {
							test.fail('Error: No response.');
						}, 5000);
						const results = [];
						const query = { '%': 100000, '.': { '>': '2020-11-01' } };
						test.async();
						ref
							.get(query)
							.map()
							.once(function (value, key) {
								if (key && value) {
									results.push(key);
								}
							});
						const checkTimer = setTimeout(function () {
							const expectedCount = 61;
							const uniqueResults = results
								.filter(function (value, i, list) {
									return list.indexOf(value) === i;
								})
								.sort();
							clearTimeout(failTimer);
							if (uniqueResults.length === expectedCount) {
								test.done();
							} else {
								console.log(
									'RESULTS Query browser - Higher(>): ',
									uniqueResults.length,
									uniqueResults.join(', ')
								);
								test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
							}
						}, env.config.wait_map);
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
	it('Query browser - Lower(<)               ', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						const failTimer = setTimeout(function () {
							test.fail('Error: No response.');
						}, 5000);
						const results = [];
						const query = { '%': 100000, '.': { '<': '2020-02-05' } };
						test.async();
						ref
							.get(query)
							.map()
							.once(function (value, key) {
								if (key && value) {
									results.push(key);
								}
							});
						const checkTimer = setTimeout(function () {
							const uniqueResults = results
								.filter(function (value, i, list) {
									return list.indexOf(value) === i;
								})
								.sort();
							const expectedCount = 35;
							clearTimeout(failTimer);
							if (uniqueResults.length === expectedCount) {
								test.done();
							} else {
								console.log(
									'RESULTS Query browser - Lower(<): ',
									uniqueResults.length,
									uniqueResults.join(', ')
								);
								test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
							}
						}, env.config.wait_map);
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
	it('Query browser - Exact match(=)         ', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						const failTimer = setTimeout(function () {
							test.fail('Error: No response.');
						}, 5000);
						const results = [];
						const query = { '%': 100000, '.': { '=': '2020-06-01T00:00:00.000Z' } };
						test.async();
						ref
							.get(query)
							.map()
							.once(function (value, key) {
								if (key && value) {
									results.push(key);
								}
							});
						const checkTimer = setTimeout(function () {
							const expectedCount = 1;
							const uniqueResults = results
								.filter(function (value, i, list) {
									return list.indexOf(value) === i;
								})
								.sort();
							clearTimeout(failTimer);
							if (uniqueResults.length === expectedCount) {
								test.done();
							} else {
								console.log(
									'RESULTS Query browser - Exact match(=): ',
									uniqueResults.length,
									uniqueResults.join(', ')
								);
								test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
							}
						}, env.config.wait_map);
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
	it('Query browser - Prefix match(*)        ', function () {
		const tests = [];
		let i = 0;
		browsers.each(function (client, id) {
			tests.push(
				client.run(
					function (test) {
						const env = test.props;
						const failTimer = setTimeout(function () {
							test.fail('Error: No response.');
						}, 5000);
						const results = [];
						const query = { '%': 100000, '.': { '*': '2020-10-' } };
						test.async();
						ref
							.get(query)
							.map()
							.once(function (value, key) {
								if (key && value) {
									results.push(key);
								}
							});
						const checkTimer = setTimeout(function () {
							const expectedCount = 31;
							const uniqueResults = results
								.filter(function (value, i, list) {
									return list.indexOf(value) === i;
								})
								.sort();
							clearTimeout(failTimer);
							if (uniqueResults.length === expectedCount) {
								test.done();
							} else {
								console.log('RESULTS Query browser - Prefix match(*): ', uniqueResults.length, uniqueResults);
								test.fail('Error: get ' + uniqueResults.length + ' attributes instead of ' + expectedCount);
							}
						}, env.config.wait_map);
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
		browsers.run(function () {});
		return servers.run(function () {
			process.exit();
		});
	});
});
