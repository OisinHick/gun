// PANIC test: Alice saves one node with thousands of fields and waits for the acknowledgement.
// Then Dave must read the whole node from the server.
// Run with: mocha test/panic/large-nodes.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { each: 25000 } });
const { config, browsers } = setup;
const alice = browsers.pluck(1);
const dave = browsers.excluding(alice).pluck(1);

describe('Large nodes', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ chunk: 1024 * 10 });

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		const env = test.props;
		const gun = Gun(env.config.relayURL);
		window.ref = gun.get('a');
	});

	it('Put', function () {
		return alice.run(
			function (test) {
				console.log('I AM ALICE');
				test.async();
				let i = test.props.each;
				const node = {};
				while (i--) {
					node['field' + i] = i;
				}
				const startedAt = Date.now();
				ref.put(node, function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					console.log('saved in', Date.now() - startedAt, 'ms');
					test.done();
				});
			},
			{ each: config.each }
		);
	});

	it('Get', function () {
		return dave.run(
			function (test) {
				console.log('I AM DAVE');
				test.async();
				const total = test.props.each;
				let timer;
				let found = 0;
				const giveUp = setTimeout(function () {
					clearInterval(timer);
					test.fail('Dave got only ' + found + ' of ' + total + ' fields.');
				}, 60 * 1000);
				ref.on(function () {});
				// A large node arrives in pieces, so look until it is complete.
				timer = setInterval(function () {
					const node = ref._.put || {};
					found = 0;
					for (let i = 0; i < total; i++) {
						if (node['field' + i] === i) {
							found++;
						}
					}
					if (found === total) {
						clearTimeout(giveUp);
						clearInterval(timer);
						test.done();
					}
				}, 500);
			},
			{ each: config.each }
		);
	});

	setup.finish();
});
