// PANIC test for examples/infinite-scroll: generates config.each posts in the page and scrolls
// until every post has been rendered.
// Run with: mocha test/panic/infinite-scroll/index.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 1,
	each: 1500,
	wait: 1,
	route: {
		'/': __dirname + '/index.html',
		'/ScrollWindow.js': __dirname + '/../../../examples/infinite-scroll/ScrollWindow.js',
		'/index.js': __dirname + '/../../../examples/infinite-scroll/index.js',
		'/style.css': __dirname + '/../../../examples/infinite-scroll/style.css',
		'/gun.js': __dirname + '/../../../gun.js',
		'/jquery.js': __dirname + '/../../../examples/jquery.js'
	}
};

// The PANIC server connects to every device/browser in the test and tells it what to do.
var panic = require('panic-server');
panic
	.server()
	.on('request', function (req, res) {
		// Static server for the files that the browsers load.
		if (config.route[req.url]) {
			require('fs').createReadStream(config.route[req.url]).pipe(res);
		}
	})
	.listen(config.port);

var clients = panic.clients;

// panic-manager starts the server peers as separate processes.
var manager = require('panic-manager')();
manager.start({
	clients: Array(config.servers)
		.fill()
		.map(function (unused, i) {
			return {
				type: 'node',
				port: config.port + (i + 1) // each needs its own port, since they may share one machine
			};
		}),
	panic: 'http://' + config.IP + ':' + config.port // connects to our PANIC server
});

// The Node.js clients are the relays, all others are browsers.
var servers = clients.filter('Node.js');
var browsers = clients.excluding(servers);

describe(
	'Load test ' + config.browsers + ' browser(s) across ' + config.servers + ' server(s)!',
	function () {
		// Long timeout: the browsers may have to be opened by hand.
		this.timeout(5 * 60 * 1000);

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
								require('fs').unlinkSync(env.i + 'data.json');
							} catch (e) {}
							const server = require('http').createServer(function (req, res) {
								res.end('I am ' + env.i + '!');
							});
							const Gun = require('gun');
							const gun = Gun({ file: env.i + 'data', web: server, localStorage: false });
							server.listen(env.config.port + env.i, function () {
								test.done();
							});
						},
						{ i: (i += 1), config }
					)
				);
			});
			// Go on only when every server has started.
			return Promise.all(tests);
		});

		it(config.browsers + ' browser(s) have joined!', function () {
			// The browsers have to be opened by hand.
			console.log(
				'PLEASE OPEN http://' + config.IP + ':' + config.port + ' IN ' + config.browsers + ' BROWSER(S)!'
			);

			browsers.atLeast(1).then(function () {
				browsers.run(
					function (test) {
						// This function runs in the browser: it can only use test.props.
						const env = test.props;
					},
					{ config }
				);
			});
			// Wait until all tabs have connected to the PANIC server.
			return browsers.atLeast(config.browsers);
		});

		it('Data was saved and synced across all browsers!', function () {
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
							localStorage.clear(); // Remove the data of an earlier run.
							const env = test.props;
							// test.props holds the browser IDs and the configuration.
							test.async();
							const peers = [];
							let i = env.config.servers;
							while (i--) {
								// One peer URL per server.
								peers.push('http://' + env.config.IP + ':' + (env.config.port + (i + 1)) + '/gun');
							}
							const gun = Gun(peers);
							// All messages that will be sent, according to the configuration.
							let verified = 0;
							const total = env.config.each;
							const check = {};
							const report = $('<div>')
								.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
								.text(verified + ' / ' + total + ' Verified')
								.prependTo('body');

							// Count the posts that are visible for the first time, then scroll on to load more.
							const countAndScroll = () => {
								$('.post b').each(function () {
									const postDate = $(this).text();
									if (check[postDate]) {
										return;
									}
									verified += 1;
									report.text(verified + ' / ' + total + ' Verified');
									if (verified === total) {
										test.done();
									}
									check[postDate] = true;
								});
								$(window).scrollTop($(window).height());
							};
							window.onRender = (elements) => {
								countAndScroll();
							};

							$('#number').val(env.config.each);
							$('#generate button').click();
							countAndScroll();
						},
						{ i: (i += 1), id, ids, config }
					)
				);
			});
			// Go on only when every browser has verified the data of every other browser.
			return Promise.all(tests);
		});

		after('Everything shut down.', function () {
			browsers.run(function () {
				setTimeout(function () {
					location.reload();
				}, 15 * 1000);
			});
			return servers.run(function () {
				process.exit();
			});
		});
	}
);
