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
// Run with: mocha test/panic/chat.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { each: 100000, size: 1 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const carl = browsers.excluding(alice).pluck(1);

describe('Load test ' + config.browsers + ' browser(s) across ' + config.relays + ' relay(s)!', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: false, radisk: false });

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;
		const gun = Gun({
			localStorage: false,
			radisk: false,
			peers: env.config.relayURL
		});
		window.gun = gun;
		window.ref = gun.get('chat');
	});

	it('Carl Create Chats', function () {
		return carl.run(function (test) {
			let padding;
			let state;
			let chat;
			let i;
			let randomText;
			console.log('I AM CARL');
			$('body').append(
				"<div>CPU turns stacked: <u></u> <button onclick='this.innerText = Math.random();'>Can you click me?</button><input id='msg' style='width:100%;'><b></b></div>"
			);
			test.async();
			randomText = String.random;
			i = test.props.each;
			chat = {};
			state = Gun.state();
			const status = 'generating ' + i + ' records...';
			console.log(status);
			$('b').text(status);
			padding = randomText(test.props.size || 1);
			// Generate the messages in small batches, so that the page stays responsive.
			function generateBatch() {
				let j = 99;
				$('b').text(i + ' left to generate...');
				const data = randomText(100);
				while (--j && i) {
					--i;
					Gun.state.ify(chat, i, state, randomText(100) + data + padding, 'chat');
				}
				if (i === 0) {
					gun._.graph.chat = chat;
					test.done();
					$('b').text('');
					return;
				}
				setTimeout.turn(generateBatch);
			}
			generateBatch();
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
