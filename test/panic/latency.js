// PANIC demo: Alice measures the latency of her reads while the other browsers flood the relay
// with updates. The latency is printed in her console.
// Run with: mocha test/panic/latency.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { burst: 10, wait: 1 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const others = browsers.excluding(alice);

describe(
	'Read latency, ' + config.browsers + ' browser(s) across ' + config.relays + ' relay(s)!',
	function () {
		this.timeout(5 * 60 * 1000);

		setup.startRelays({ rad: false, localStorage: false });

		setup.openBrowsers();

		setup.startBrowsers(
			function (test) {
				const env = test.props;
				const gun = Gun({
					retry: 2,
					peers: env.config.relayURL
				});
				window.gun = gun;
			},
			{},
			['/sea.js', '/lib/yson.js']
		);

		it('Start flooding', function () {
			return setup.runEach(others, function (test) {
				console.log('I SHALL FLOOD');
				test.async();
				const config = test.props.config;

				gun.get('test').get('latency').put('hello world');

				const flood = setInterval(function () {
					let burst = config.burst;
					while (--burst) {
						gun
							.get(String.random(Math.random() * 100))
							.get(String.random(Math.random() * 10))
							.put(String.random(Math.random() * 1000));
					}
				}, config.wait);

				setTimeout(function () {
					test.done();
					setTimeout(function () {
						clearInterval(flood);
					}, 2000);
				}, 1000 * 10);
			});
		});

		it('Alice reads during flood', function () {
			return alice.run(function (test) {
				console.log('I AM ALICE', gun.back('opt.pid'));
				$('body').css('background', 'red');
				test.async();
				const startedAt = Date.now();
				gun
					.get('test')
					.get('latency')
					.on(function (data) {
						const latency = Date.now() - startedAt;
						console.log(latency, data);
						if (data === 'hello world' && !test.c) {
							test.c = 1; // later updates may call this again
							test.done();
						}
					});
			}, config);
		});

		setup.finish();
	}
);
