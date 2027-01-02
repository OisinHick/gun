// AXE test: the relay spreads requests. When a browser asks for data, the relay passes the request on to at most 3
// other browsers, because their answers have the same hash. Six browsers ask in turn, so without that limit the
// later requests would reach 4 or 5 browsers. (If the answers differ, the relay goes on asking: not tested here.)
// Run with: mocha test/panic/axe/load_balance.js

const setup = require('../util/setup')({ relays: 1, browsers: 6, page: 'test/panic/axe/index.html' });
const { relays, browsers } = setup;

describe('AXE Test: LOADBALANCE', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ pid: 'Relay_pid' }, function () {
		gun.get('ref_soul').put({ hi: 'value_' + String.random(3) });
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		let gun;
		localStorage.clear();
		// Without a list of its own, gun/axe.js gets one of public relays, and the test would talk to them.
		localStorage.peers = test.props.config.relayURL;
		window.uuid = function (length) {
			return new Date(Gun.state()).toISOString() + '/' + String.random(length || 3);
		};
		const env = test.props;
		const options = {
			peers: [env.config.relayURL],
			uuid
		};

		Gun.on('create', function (root) {
			this.to.next(root);
			root.on('in', function (msg) {
				this.to.next(msg);
				// Report the GETs for the test data that come from the relay, not those of this browser itself.
				// WebRTC announcements ("/RTC/...") are GETs too, but they are meant for every browser.
				// The relay is the peer with an address: browsers that found each other over WebRTC pass
				// requests on as well, and those are not what the relay limits.
				if (msg.get && msg.get['#'] === 'ref_soul' && msg._.via && msg._.via.url) {
					gun.get('balance').set(gun._.opt.pid + ' ' + msg['#']);
				}
			});
		});
		gun = window.gun = Gun(options);
	});

	it('Peers subscribe', function () {
		return setup.runEach(browsers, function (test) {
			test.async();
			gun.get('ref_soul').once(function () {
				test.done();
			});
		});
	});

	it('Check balance!', function () {
		return relays.run(function (test) {
			test.async();
			gun.get('balance').once(function (balance) {
				if (!balance) {
					test.fail('No browser reported a GET.');
					return;
				}
				// Every entry is '<peer id> <message id>': collect which peers got each message.
				const table = {};
				Object.keys(balance._['>']).forEach(function (soul) {
					const parts = balance[soul].split(' ');
					(table[parts[1]] = table[parts[1]] || []).push(parts[0]);
				});
				console.log(table);
				const tooMany = Object.keys(table).filter(function (messageId) {
					return table[messageId].length > 3;
				});
				if (tooMany.length) {
					test.fail('Requests that went to more than 3 browsers: ' + tooMany.join(', '));
					return;
				}
				setTimeout(test.done, 1000);
			});
		});
	});

	setup.finish();
});
