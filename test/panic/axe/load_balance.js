/**
 * AXE test loadbalance
 *
 * Bob, Carl, Dave, Ed, subscribed to Zebra(relay).
 *
 * Test case 3) Bob Carl Dave Ed browser peers, all subscribed to Zebra(Relay). Alice joins, gets Zebra. Relay should only load balance GET to 3 other peers, as acks will have matching hashes and therefore stop propagating. (if acks are inconsistent, it will keep propagating, but we're not testing that here). The tricky thing is you'll have to hijack requests to make sure the 4th peer doesn't get the GET.
 */
// Run with: mocha test/panic/axe/load_balance.js

const setup = require('../util/setup')({ relays: 1, browsers: 4, page: 'test/panic/axe/index.html' });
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
				if (msg.get && msg.get['#'] && msg.get['#'] !== 'balance') {
					++gun.total_gets; // count the GETs that this peer receives
					gun.get('balance').set(gun._.opt.pid + ' ' + (msg['#'] ? '_msg_id_' + msg['#'] : ''));
				}
			});
		});
		gun = window.gun = Gun(options);
		gun.total_gets = 0;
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
					return table[messageId].length > 4;
				});
				if (tooMany.length) {
					test.fail('Messages with more than 4 requests: ' + tooMany.join(', '));
					return;
				}
				setTimeout(test.done, 1000);
			});
		});
	});

	setup.finish();
});
