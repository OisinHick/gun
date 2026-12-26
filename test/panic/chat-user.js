// PANIC load test: like chat.js, but the chat is stored in Carl's SEA account.
// Carl generates the messages, then Alice reads them through the relay and her speed is shown.
// Run with: mocha test/panic/chat-user.js

var config = {
	IP: require('ip').address(),
	port: 8765,
	servers: 1,
	browsers: 2,
	each: 50000,
	size: 1,
	wait: 1,
	route: {
		'/': __dirname + '/index.html',
		'/gun.js': __dirname + '/../../gun.js',
		'/sea.js': __dirname + '/../../sea.js',
		'/jquery.js': __dirname + '/../../examples/jquery.js'
	}
};

/*
Assume we have 3 peers in a star topology,

..B..
./.\.
A...C

And they share a chat room with 10K messages.

A -> GET chat -> B (cache miss) -> C
C hosts the data and streams it back
C -> PUT chat -> B (relay) -> A got.

Using the WebRTC module, C <-> A directly, no need for a relay!
But we're wanting to test the performance of the whole network.
*/

var panic;
try {
	panic = require('panic-server');
} catch (e) {
	console.log('PANIC not installed! `npm install panic-server panic-manager panic-client`');
}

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
var alice = browsers.pluck(1);
var carl = browsers.excluding(alice).pluck(1);

describe(
	'Load test ' + config.browsers + ' browser(s) across ' + config.servers + ' server(s)!',
	function () {
		// Long timeout: the browsers may have to be opened by hand.
		this.timeout(50 * 60 * 1000);

		it('Generate keypair', async function () {
			return (config.pair = await require('gun/sea').pair());
		});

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
							let Gun;
							try {
								Gun = require('gun');
							} catch (e) {
								console.log(
									'GUN not found! You need to link GUN to PANIC. Nesting the `gun` repo inside a `node_modules` parent folder often fixes this.'
								);
							}
							Gun({
								file: env.i + 'data',
								web: server,
								axe: false,
								localStorage: false,
								radisk: false
							});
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
			// SEA needs WebCrypto, which browsers only offer on https or localhost.
			require('./util/open').web(config.browsers, 'http://localhost:' + config.port);
			return browsers.atLeast(config.browsers);
		});

		it('Browsers load SEA!', function () {
			const tests = [];
			let i = 0;
			browsers.each(function (client) {
				tests.push(
					client.run(
						function (test) {
							test.async();
							function load(src, callback) {
								const script = document.createElement('script');
								script.onload = callback;
								script.src = src;
								document.head.appendChild(script);
							}
							load('sea.js', function () {
								test.done();
							});
						},
						{ i: (i += 1), config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('Browsers initialized gun!', function () {
			const tests = [];
			let i = 0;
			browsers.each(function (client) {
				tests.push(
					client.run(
						function (test) {
							try {
								localStorage.clear();
							} catch (e) {}
							try {
								indexedDB.deleteDatabase('radata');
							} catch (e) {}
							const env = test.props;
							const gun = Gun({
								localStorage: false,
								radisk: false,
								peers: 'http://' + env.config.IP + ':' + (env.config.port + 1) + '/gun'
							});
							window.gun = gun;
							window.ref = gun.get('~' + env.config.pair.pub);
						},
						{ i: (i += 1), config }
					)
				);
			});
			return Promise.all(tests);
		});

		it('Carl Create Chats', function () {
			return carl.run(function (test) {
				let padding;
				let i;
				let randomText;
				let mesh;
				console.log('I AM CARL');
				$('body').append(
					"<div>CPU turns stacked: <u></u> <button onclick='this.innerText = Math.random();'>Can you click me?</button><input id='msg' style='width:100%;'><b></b></div>"
				);
				test.async();
				const env = test.props;
				mesh = gun.back('opt.mesh');
				mesh.old = mesh.say;
				mesh.say = function () {};
				randomText = String.random;
				i = test.props.each;
				const status = 'generating ' + i + ' records...';
				console.log(status);
				$('b').text(status);
				padding = randomText(test.props.size || 1);
				// Save the messages in small batches, so that the page stays responsive.
				function generateBatch() {
					let j = 99;
					$('b').text(i + ' left to generate...');
					const data = randomText(100);
					while (--j && i) {
						--i;
						ref.get(i).put(randomText(100) + data + padding, function (ack) {
							// Carl has no network and no storage here, so nobody can acknowledge: `lack` only says that
							// 9 seconds have passed, which happens when the computer is busy.
							if (ack.err && !ack.lack) {
								test.fail(ack.err);
							}
						});
					}
					if (i === 0) {
						ref.get('1').once(function () {
							mesh.say = mesh.old;
							test.done();
							$('b').text('');
						});
						return;
					}
					setTimeout.turn(generateBatch);
				}
				gun.on('auth', function () {
					setTimeout(generateBatch, 9);
				});
				window.ref = gun.user().auth(env.pair);
				setInterval(function () {
					$('u').text(setTimeout.turn.s.length);
				}, 1000);
			}, config);
		});

		it('Alice Asks for Chat', function () {
			return alice.run(function (test) {
				let latestCount;
				let latestValue;
				let summary;
				console.log('I AM ALICE');
				test.async();
				let i = 0;
				const total = test.props.each;
				$('body').append(
					'<div><i></i> / ' +
						total +
						", seconds to first reply: <span></span>, CPU turns stacked: <u></u> <button onclick='this.innerText = Math.random();'>Can you click me?</button><input id='msg' style='width:100%;'><b></b></div>"
				);
				const $latest = $('#msg');
				const $count = $('i');
				let startedAt = Date.now();
				const firstStartedAt = startedAt;
				ref.map().once(function (value) {
					if (startedAt) {
						summary = (Date.now() - startedAt) / 1000;
						console.log('first:', summary);
						$('span').text(summary);
						startedAt = null;
					}
					if (!value) {
						test.fail('Alice got an empty message.');
						return;
					}
					latestValue = value;
					latestCount = ++i;
					if (i === total) {
						console.log(
							(summary =
								'seconds from start to end: ' +
								(summary = (Date.now() - firstStartedAt) / 1000) +
								', roughly ' +
								(total / summary).toFixed(2) +
								'ops/sec.')
						);
						$('b').text(summary);
						setTimeout(function () {
							test.done();
						}, 100);
					}
				});
				window.requestAnimationFrame = window.requestAnimationFrame || setTimeout;
				window.requestAnimationFrame(function frame() {
					window.requestAnimationFrame(frame, 16);
					$latest.val(latestValue);
					$count.text(latestCount);
				}, 16);
				setInterval(function () {
					$('u').text(setTimeout.turn.s.length);
				}, 1000);
			}, config);
		});

		after('Everything shut down.', function () {
			if (!require('./util/open').cleanup()) {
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
	}
);
