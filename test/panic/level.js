// PANIC test: the LevelDB storage adapter (lib/level.js).
// Alice saves data, a relay stores it in LevelDB and both are closed; a new relay (Bob) must then read the data
// from the database.
// Needs the leveldown, levelup and encoding-down packages.
// Run with: mocha test/panic/level.js

const setup = require('./util/setup')({ relays: 3 });
const { config, relays } = setup;
const relay = relays.pluck(1);
const alice = relays.excluding(relay).pluck(1);
const bob = relays.excluding([relay, alice]).pluck(1);
// Without AXE, because with it Alice would only send her data to a server that has asked for it.
const options = {
	radisk: false,
	localStorage: false,
	file: false,
	axe: false,
	multicast: false,
	service: false
};

// Start GUN on the first relay port, with the database in the folder of this test run.
function startLevel(list) {
	return list.run(
		function (test) {
			const leveldown = require('leveldown');
			const encode = require('encoding-down');
			const levelup = require('levelup');
			global.level = levelup(encode(leveldown('./lvldata'), { valueEncoding: 'json' }));

			require(repo); // before lib/level.js, which adds itself to it
			// Count the writes, to know when the data is stored.
			global.writes = 0;
			require(repo + '/lib/level').on('put', () => global.writes++);

			startRelay(test, Object.assign({ level, peers: [] }, test.props.options));
		},
		{ i: 1, config, options }
	);
}

// Read the data that Alice saves; a relay gets it from her or from the database.
function read(list) {
	return list.run(function (test) {
		test.async();
		const ref = gun.get('asdf');
		ref.on((data) => {
			if (data.hello !== 'world') {
				test.fail('Invalid data returned');
				return;
			}
			ref.off();
			test.done();
		});
	});
}

describe('Make sure the leveldb storage engine works', function () {
	this.timeout(60 * 1000);

	setup.joinRelays();

	it('GUN started!', function () {
		return startLevel(relay);
	});

	it('Alice saves data', function () {
		return alice.run(
			function (test) {
				const Gun = require(repo);
				const gun = Gun({ ...test.props.options, peers: test.props.config.relayURL, lack: 1000 * 60 * 60 });
				gun.get('asdf').put({ hello: 'world' });
			},
			{ config, options }
		);
	});

	it('Relay reads the data', function () {
		return read(relay);
	});

	it('Wait for the relay to store it', function () {
		return relay.run(function (test) {
			test.async();
			setTimeout(function awaitWrites() {
				if (writes < 2) {
					setTimeout(awaitWrites, 50);
					return;
				}
				test.done();
			}, 50);
		});
	});

	it('Close the relay and Alice', function () {
		return new setup.ClientList([relay, alice]).run(function (test) {
			test.async(); // the step ends when the process does
			if (global.level) {
				global.level.close(() => process.exit());
			} else {
				process.exit();
			}
		});
	});

	it('Start Bob', function () {
		return startLevel(bob);
	});

	it('Bob reads the data', function () {
		return read(bob);
	});

	setup.finish();
});
