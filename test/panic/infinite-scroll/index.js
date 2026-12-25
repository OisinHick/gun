// PANIC test for examples/infinite-scroll: generates config.each posts in the page and scrolls
// until every post has been rendered.
// Run with: mocha test/panic/infinite-scroll/index.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 1,
	each: 1500,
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
		// Long timeout: without puppeteer the browsers have to be opened by hand.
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
								require('gun/lib/fsrm')('', env.i + 'data');
							} catch (e) {}
							const server = require('http').createServer(function (req, res) {
								res.end('I am ' + env.i + '!');
							});
							const Gun = require('gun');
							Gun({ file: env.i + 'data', web: server, localStorage: false });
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
			require('../util/open').web(config.browsers, 'http://' + config.IP + ':' + config.port);
			// Wait until all tabs have connected to the PANIC server.
			return browsers.atLeast(config.browsers);
		});

		it('Data was saved and synced across all browsers!', function () {
			const tests = [];
			let i = 0;
			browsers.each(function (client) {
				tests.push(
					client.run(
						function (test) {
							localStorage.clear(); // Remove the data of an earlier run.
							const env = test.props;
							test.async();
							const peers = [];
							let i = env.config.servers;
							while (i--) {
								// One peer URL per server.
								peers.push('http://' + env.config.IP + ':' + (env.config.port + (i + 1)) + '/gun');
							}
							Gun(peers);
							// All messages that will be sent, according to the configuration.
							let verified = 0;
							const total = env.config.each;
							const check = {};
							const report = $('<div>')
								.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
								.text(verified + ' / ' + total + ' Verified')
								.prependTo('body');

							// Count the posts that are visible for the first time.
							const count = () => {
								$('.post b').each(function () {
									const postDate = $(this).text();
									if (!postDate || check[postDate]) {
										return;
									}
									check[postDate] = true;
									verified += 1;
									report.text(verified + ' / ' + total + ' Verified');
									if (verified === total) {
										clearInterval(scrolling);
										test.done();
									}
								});
							};
							// The page follows the newest post while posts are being added. Start to scroll when it shows
							// the last one, or the posts that are added above the current position are never shown.
							const day = 24 * 60 * 60 * 1000;
							const newest = new Date(40 * 365 * day + (total - 1) * day); // see #generate in index.js
							const newestText = newest.toLocaleDateString() + ' ' + newest.toLocaleTimeString();
							let scrolling;
							window.onRender = () => {
								count();
								if (!scrolling && $('#date0').text() === newestText) {
									scrolling = setInterval(() => {
										$(window).scrollTop($(document).height());
									}, 50);
								}
							};

							$('#number').val(env.config.each);
							$('#generate button').click();
						},
						{ i: (i += 1), config }
					)
				);
			});
			// Go on only when every browser has rendered all posts.
			return Promise.all(tests);
		});

		after('Everything shut down.', function () {
			require('../util/open').cleanup();
			return servers.run(function () {
				process.exit();
			});
		});
	}
);
