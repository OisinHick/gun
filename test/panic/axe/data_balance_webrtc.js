/**
 * AXE test data balance webrtc
 * What we want here: (1) Superpeer and (n) peers
 *  - The peers receives only the requested data.
 *  - If the Superpeer crash, after restart, must recreate all subscriptions and update the peers.
 *  - If some peer crash or go offline, must receive the changes via RTC.
 */
// Run with: mocha test/panic/axe/data_balance_webrtc.js

const setup = require('../util/setup')({ relays: 2, browsers: 3, page: 'test/panic/axe/index.html' });
const { config, relays, browsers } = setup;
const relay = relays.pluck(1);
const relay2 = relays.excluding(relay).pluck(1);
const alice = browsers.pluck(1);
const bob = browsers.excluding(alice).pluck(1);
const john = browsers.excluding([alice, bob]).pluck(1);

describe('Data sync AXE Test with WebRTC!', function () {
	this.timeout(5 * 60 * 1000);

	setup.joinRelays();

	it('GUN started!', function () {
		return setup.startGun(relay, { peers: [] }, { i: 1 });
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		localStorage.clear();
		// Without a list of its own, gun/axe.js gets one of public relays, and the test would talk to them.
		localStorage.peers = test.props.config.relayURL;
		const env = test.props;
		const options = {
			peers: [env.config.relayURL],
			// The tabs may share one localStorage, so every browser needs its own file.
			file: (window.file = 'browser' + env.i),
			wait: 1000
		};
		const pid = location.hash.slice(1);
		if (pid) {
			options.pid = pid;
		}
		Gun.on('opt', function (root) {
			this.to.next(root);
			root.on('hi', function () {
				document.getElementById('pid').innerHTML =
					(document.getElementById('pid').innerHTML || '-') + ', ' + this.on.opt.pid;
			});
		});
		const gun = (window.gun = Gun(options));
		window.ref = gun.get('holy').get('grail');
	});

	it('Wait for Alice, Bob and John...', function (done) {
		setTimeout(done, 1000);
	});

	it('Alice Write: Hi Bob!', function () {
		return alice.run(function (test) {
			console.log('I AM ALICE');
			$('#name').text('Alice');
			test.async();
			ref.once(function () {
				// once() comes first because it subscribes. Without it, Alice would later read her own old value from
				// localStorage after Bob has changed it.
				ref.put('Hi Bob!', function (ack) {
					console.log(ack);
					setTimeout(test.done, 2000);
				});
			});
		});
	});

	it('Bob receive ONCE from Alice: Hi Bob!', function () {
		return bob.run(function (test) {
			console.log('I AM BOB');
			$('#name').text('Bob');
			test.async();
			ref.once(function (data) {
				if (data === 'Hi Bob!') {
					console.log('[OK] Bob receive the question: ', data);
					return test.done();
				} else {
					const err =
						'[FAIL] Bob MUST receive: Hi Bob! but receive: ' +
						data +
						' Storage: ' +
						localStorage.getItem(file);
					return test.fail(err);
				}
			});
		});
	});

	it('Bob Write response: Hi Alice!', function () {
		return bob.run(function (test) {
			test.async();
			ref.put('Hi Alice!', function (ack) {
				console.log('[OK] Bob Write response: Hi Alice!', ack);
				setTimeout(test.done, 2000);
			});
		});
	});

	it('Alice Read response from Bob: Hi Alice!', function () {
		return alice.run(function (test) {
			test.async();
			ref.once(function (data) {
				if (data === 'Hi Alice!') {
					console.log('[OK] Alice receive the response: ', data);
					return test.done();
				} else {
					// The old value can also come from Alice's localStorage, when Bob's change has not reached her.
					const err = '[FAIL] Alice receive wrong response: "' + data + '" and must be "Hi Alice!"';
					return test.fail(err);
				}
			});
		});
	});

	it('John Read what Bob say to Alice: Hi Alice!', function () {
		return john.run(function (test) {
			test.async();
			console.log('I AM JOHN');
			$('#name').text('John');
			// Not once(): with a WebRTC connection to Alice only, John may still have what Alice wrote before.
			ref.on(function (data, key, msg, listener) {
				if (data === 'Hi Alice!') {
					console.log('[OK] John receive the data: ', data);
					listener.off();
					test.done();
				}
			});
		});
	});

	it('Bob Write in some data, Alice not subscribed', function () {
		return bob.run(function (test) {
			test.async();
			gun
				.get('bob')
				.get('mine')
				.put('Alice dont want this data now!', function () {
					setTimeout(test.done, 2000);
				});
		});
	});

	it('Alice not subscribed. Must NOT receive data from Bob', function () {
		return alice.run(function (test) {
			test.async();
			// Must be empty, because Alice has no subscription to this node.
			const bobData = (JSON.parse(localStorage.getItem(file)) || '').bob;
			if (bobData) {
				const err = '[FAIL] Alice receive not subscribed data in localStorage: ' + JSON.stringify(bobData);
				return test.fail(err);
			}
			if (gun._.graph.bob) {
				const err =
					'[FAIL] Alice receive not subscribed data in in graph: ' + JSON.stringify(gun._.graph.bob);
				return test.fail(err);
			}
			console.log('[OK] Alice Read must NOT receive data from Bob: ', bobData);
			return test.done();
		});
	});

	it('Alice subscription Bob data with ONCE, MUST receive', function () {
		return alice.run(function (test) {
			test.async();
			gun.get('bob').once(function (data) {
				if (data) {
					console.log('[OK] Alice receive the value: ', data);
					return test.done();
				} else {
					const err = '[FAIL] Alice receive the value: ' + data;
					return test.fail(err);
				}
			});
		});
	});

	it('Bob Write in some data. Now Alice is subscribed.', function () {
		return bob.run(function (test) {
			test.async();
			gun
				.get('bob')
				.get('mine')
				.put('Alice WANT this data now!', function () {
					setTimeout(test.done, 5000);
				});
		});
	});

	it("Alice must receive 'Alice WANT this data now!' from Bob node", function () {
		return alice.run(function (test) {
			test.async();
			if (gun._.graph.bob && gun._.graph.bob.mine === 'Alice WANT this data now!') {
				console.log('[OK] GRAPH: ', gun._.graph.bob);
				test.done();
			} else {
				const err = '[FAIL] GRAPH: ' + JSON.stringify(gun._.graph.bob);
				test.fail(err);
			}
		});
	});

	it('Server has crashed!', function () {
		return relay.run(function () {
			process.exit(0);
		});
	});

	it('Wait...', function (done) {
		setTimeout(done, 2000);
	});

	it('Alice change the data (superpeer crashed yet).', function () {
		return alice.run(
			function (test) {
				const env = test.props;
				test.async();
				// Nobody may answer on the port of the crashed server.
				const socket = new WebSocket('ws://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
				socket.onopen = function () {
					test.fail('Server did not crash.');
				};
				socket.onerror = function () {
					ref.put('Superpeer? Where are you?', function () {
						setTimeout(test.done, 1000);
					});
				};
			},
			{ config }
		);
	});

	it('Bob receive what Alice change via WebRTC.', function () {
		return bob.run(function (test) {
			test.async();
			// Not once(): the browsers send in batches of a second (the `wait` option), so the write can still be
			// on its way when this step starts.
			let last;
			ref.on(function (data, key, msg, listener) {
				last = data;
				if (data !== 'Superpeer? Where are you?') {
					return;
				}
				clearTimeout(test.to);
				listener.off();
				console.log('[OK] Bob received data via WebRTC: ', data);
				test.done();
			});
			test.to = setTimeout(function () {
				const rtc = Object.values(gun.back('opt.peers')).filter((peer) => !peer.url && peer.wire).length;
				test.fail(
					'[FAIL] Bob MUST receive: "Superpeer? Where are you?", but receive: ' +
						last +
						' (WebRTC connections: ' +
						rtc +
						')'
				);
			}, 4000);
		});
	});

	it('Bob change the data again (superpeer crashed yet).', function () {
		return bob.run(
			function (test) {
				const env = test.props;
				test.async();
				// Nobody may answer on the port of the crashed server.
				const socket = new WebSocket('ws://' + env.config.IP + ':' + (env.config.port + 1) + '/gun');
				socket.onopen = function () {
					test.fail('Server did not crash.');
				};
				socket.onerror = function () {
					ref.put('Alice, can you hear me?', function () {
						setTimeout(test.done, 1000);
					});
				};
			},
			{ config }
		);
	});

	it("Alice MUST receive 'Alice, can you hear me?' via WebRTC.", function () {
		return alice.run(function (test) {
			test.async();
			// Not once(): the browsers send in batches of a second (the `wait` option), so the write can still be
			// on its way when this step starts.
			let last;
			ref.on(function (data, key, msg, listener) {
				last = data;
				if (data !== 'Alice, can you hear me?') {
					return;
				}
				clearTimeout(test.to);
				listener.off();
				console.log('[OK] Alice received data via WebRTC: ', data);
				test.done();
			});
			test.to = setTimeout(function () {
				const rtc = Object.values(gun.back('opt.peers')).filter((peer) => !peer.url && peer.wire).length;
				test.fail(
					'[FAIL] Alice MUST receive: "Alice, can you hear me?", but receive: ' +
						last +
						' (WebRTC connections: ' +
						rtc +
						')'
				);
			}, 4000);
		});
	});

	it('Superpeer come started again!', function () {
		// On the same port and with the same data.
		return setup.startGun(relay2, { peers: [] }, { i: 1 });
	});

	it('Wait sync...', function (done) {
		setTimeout(done, 5000);
	});

	it('Alice change the data again (superpeer is UP!).', function () {
		return alice.run(
			function (test) {
				test.async();
				ref.put('Yes Bob! Thanks for asking!', function () {
					setTimeout(test.done, 1000);
				});
			},
			{ config }
		);
	});

	it("Bob MUST receive 'Yes Bob! Thanks for asking!'", function () {
		return bob.run(function (test) {
			test.async();
			// Not once(): the browsers send in batches of a second (the `wait` option), so the write can still be
			// on its way when this step starts.
			let last;
			ref.on(function (data, key, msg, listener) {
				last = data;
				if (data !== 'Yes Bob! Thanks for asking!') {
					return;
				}
				clearTimeout(test.to);
				listener.off();
				console.log('[OK] Bob received the data change: ', data);
				test.done();
			});
			test.to = setTimeout(function () {
				test.fail('[FAIL] Bob MUST receive: "Yes Bob! Thanks for asking!", but receive: ' + last);
			}, 4000);
		});
	});

	it('John dont want to know what Bob say in his node!', function () {
		return john.run(function (test) {
			test.async();
			// Must be empty, because John has no subscription to this node.
			const bobData = (JSON.parse(localStorage.getItem(file)) || '').bob;
			if (bobData) {
				const err = '[FAIL] John receive not subscribed data: ' + JSON.stringify(bobData);
				return test.fail(err);
			}
			if (gun._.graph.bob) {
				const err = '[FAIL] John receive not subscribed data in in graph: ' + JSON.stringify(gun._.graph.bob);
				return test.fail(err);
			}
			console.log('[OK] John Read must NOT receive data from Bob: ', bobData, gun._.graph.bob);
			return test.done();
		});
	});

	setup.finish();
});
