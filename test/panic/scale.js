// PANIC stress test: drives the UI of examples/contact in many browsers.
// Every browser signs up through the page, waits for the login and types a new user name.
// Run with: mocha test/panic/scale.js

const setup = require('./util/setup')({
	relays: 1,
	browsers: 2,
	url: 'http://' + (process.env.PANIC_IP || '127.0.0.1') + ':8766/examples/contact/index.html' // served by the relay
});
const { browsers } = setup;

describe('Many users of examples/contact', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: false });

	setup.openBrowsers();

	it('Use UI to create user.', function () {
		return setup.runEach(browsers, function (test) {
			const env = test.props;
			test.async();
			localStorage.clear();
			sessionStorage.clear();
			$('#sign').find('input').first().val(env.id);
			setTimeout(function () {
				$('#sign')
					.find('input')
					.last()
					.val('pass' + env.id + 'phrase');
			}, 750 * 1);
			setTimeout(function () {
				$('#sign').find('button').last().trigger('click');
			}, 750 * 2);
			setTimeout(function () {
				test.done();
			}, 750 * 3);
		});
	});

	it('Load user UI once logged in.', function () {
		return setup.runEach(browsers, function (test) {
			test.async();
			setTimeout(function waitForLogin() {
				if (!user.is) {
					return setTimeout(waitForLogin, 500);
				}
				test.done();
			}, 750);
		});
	});

	it("Update user's name!", function () {
		return setup.runEach(browsers, function (test) {
			const env = test.props;
			test.async();
			setTimeout(function () {
				location.hash = 'person/' + user.is.pub;
				const $name = $('#person').find('h2').first();
				const pause = 250;
				setTimeout(function () {
					$name.text(env.id.slice(0, 1));
					$name.trigger('keyup');
				}, pause * 1);
				setTimeout(function () {
					$name.text(env.id.slice(0, 2));
					$name.trigger('keyup');
				}, pause * 2);
				setTimeout(function () {
					$name.text(env.id.slice(0, 3));
					$name.trigger('keyup');
				}, pause * 3);
				setTimeout(function () {
					$name.text(env.id.slice(0, 4));
					$name.trigger('keyup');
				}, pause * 4);
				setTimeout(function () {
					$name.text(env.id.slice(0, 5));
					$name.trigger('keyup');
				}, pause * 5);
				setTimeout(function () {
					user
						.get('who')
						.get('name')
						.once(function (name) {
							location.hash = 'people';
							if (name !== env.id.slice(0, 5)) {
								test.fail('The new name was not saved: ' + name);
								return;
							}
							test.done();
						});
				}, 2000);
			}, 3000 * env.i);
		});
	});

	setup.finish();
});
