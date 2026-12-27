// PANIC stress test: many SEA users who send and read messages at once.
// Every browser creates an account and saves config.each messages; the test ends when each
// browser has received the messages of all others.
// Run with: mocha test/panic/speak.js

const setup = require('./util/setup')({ relays: 1, browsers: 2, config: { each: 250, burst: 1, wait: 1 } });
const { browsers } = setup;

describe('Many SEA users who speak at once', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ localStorage: false });

	setup.openBrowsers();

	setup.startBrowsers(
		function (test) {
			localStorage.clear();
			const env = (window.env = test.props);
			const gun = (window.gun = Gun(env.config.relayURLs));
			window.user = gun.user();
			const go = (window.go = { num: 0, total: 0, users: {}, pub: {} });
			window.ID = env.id;
			go.check = {};
			env.ids.forEach(function (id) {
				// Every browser saves `each` messages: these are the keys that must arrive.
				go.users[id] = true; // set an outstanding flag to check against.
				let i = env.config.each;
				while (i--) {
					go.check[id + (i + 1)] = 1;
					go.total += 1;
				}
			});

			console.log(go);
		},
		{},
		['/sea.js']
	);

	it('All users created!', function () {
		return setup.runEach(browsers, function (test) {
			test.async();

			const unsafepassword = 'asdf' + ID;
			console.log('sign in and up:', ID);
			user.create(ID, unsafepassword, function (ack) {
				if (ack.err || !ack.pub) {
					test.fail(ack.err || 'No public key.');
					return;
				}
				window.pub = ack.pub;
				gun
					.get('users')
					.get(ID)
					.put(gun.get('~@' + ID));
				console.log('signed up', ack.pub);
				user.auth(ID, unsafepassword, function (ack) {
					if (ack.err) {
						test.fail(ack.err);
						return;
					}
					test.done();
				});
			});
		});
	});

	it('Start reading and sending messages!', function () {
		return setup.runEach(browsers, function (test) {
			let last;
			let $verifiedCount;
			let timer;
			let saidNode;
			test.async();

			gun
				.get('users')
				.map()
				.map()
				.get('who')
				.get('said')
				.map()
				.on(function (msg) {
					check(msg);
				});

			saidNode = user.get('who').get('said');

			// Save message number `i`, tagged with our key and browser ID so that others can check it off.
			function sendMessage(i) {
				const what = i + '|||' + 'Hello world!' + '|||' + pub + '|||' + ID;
				saidNode.set({
					what
				});
			}
			console.log('<<<<< START >>>>>');
			let i = 0;
			timer = setInterval(function () {
				for (let j = 0; j < env.config.burst && i < env.config.each; j++) {
					sendMessage((i += 1));
				}
				if (i >= env.config.each) {
					clearInterval(timer);
				}
			}, env.config.wait || 1);

			const report = $('<div>')
				.css({ position: 'fixed', top: 0, right: 0, background: 'white', padding: 10 })
				.text(' / ' + go.total + ' Verified')
				.prependTo('body');
			$verifiedCount = $('<span>').text(0).prependTo(report);
			const processing = $('<div>').text('Processing: ').css({ border: 'solid 1px black' }).appendTo('body');
			last = $('<span>').text(' ').appendTo(processing);

			// Check a received message off the list, and see if everything is in once traffic pauses.
			function check(data) {
				data = data.what.split('|||');
				const msg = { num: data[0], what: data[0] + ' ' + data[1], who: data[2], id: data[3] };
				if (!go.pub[msg.who]) {
					go.pub[msg.who] = msg.id;
					go.users[msg.id] = false;
				}
				if (!go.check[msg.id + msg.num]) {
					return;
				}
				go.check[msg.id + msg.num] = false;
				clearTimeout(end.to);
				end.to = setTimeout(end, 9);
				$verifiedCount.text(++go.num);
				last.text(msg.what);
			}

			// Finish when every user has been heard and every expected message has arrived.
			function end() {
				if (Object.values(go.users).some(Boolean) || Object.values(go.check).some(Boolean)) {
					return;
				}
				test.done();
			}
		});
	});

	setup.finish();
});
