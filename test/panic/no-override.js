// PANIC test: writing one field must not hide the fields that are already on the server.
// The server has x and y; after Alice writes z, once() must give her x, y and z.
// Run with: mocha test/panic/no-override.js

const setup = require('./util/setup')({ relays: 1, browsers: 1 });
const { relays, browsers } = setup;
const alice = browsers.pluck(1);

describe('No Empty Object on .Once', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({}, function () {
		global.node = gun.get('survey').get('231119');
		node.get('x').put({ z: 1 });
		node.get('y').put({ z: 1 });
	});

	it('Server reads x and y', function () {
		return relays.run(function (test) {
			test.async();
			node.once(function (data) {
				if (!data || !data.x || !data.y) {
					test.fail('x or y is missing.');
					return;
				}
				test.done();
			});
		});
	});

	it('Server reads x and y right after writing them', function () {
		return relays.run(function (test) {
			test.async();
			node.get('x').put({ z: 2 });
			node.get('y').put({ z: 2 });
			node.once(function (data) {
				if (!data || !data.x || !data.y) {
					test.fail('x or y is missing.');
					return;
				}
				test.done();
			});
		});
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		localStorage.clear();
		const env = test.props;
		const gun = Gun(env.config.relayURL);
		window.ref = gun.get('survey').get('231119');
	});

	it('Write initial value', function () {
		return alice.run(function (test) {
			test.async();
			console.log('I AM ALICE');
			ref.get('z').put({ z: 1 });
			setTimeout(function () {
				ref.once(function (data) {
					console.log('DOES X Y & Z EXIST?', data);
					if (!data || !data.x || !data.y || !data.z) {
						test.fail('overwrote old object!');
						return;
					}
					test.done();
				});
			}, 500);
		});
	});

	setup.finish();
});
