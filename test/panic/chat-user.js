// PANIC load test: like chat.js, but the chat is stored in Carl's SEA account.
// Carl generates the messages, then Alice reads them through the relay and her speed is shown.
// Run with: mocha test/panic/chat-user.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { each: 50000, size: 1 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const carl = browsers.excluding(alice).pluck(1);

describe('Load test ' + config.browsers + ' browser(s) across ' + config.relays + ' relay(s)!', function () {
	this.timeout(5 * 60 * 1000);

	it('Generate keypair', async function () {
		return (config.pair = await require('../../sea').pair());
	});

	setup.startRelays({ axe: false, localStorage: false, radisk: false });

	setup.openBrowsers();

	setup.startBrowsers(
		function (test) {
			const env = test.props;
			const gun = Gun({
				localStorage: false,
				radisk: false,
				peers: env.config.relayURL
			});
			window.gun = gun;
			window.ref = gun.get('~' + env.config.pair.pub);
		},
		{},
		['/sea.js']
	);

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

	setup.finish();
});
