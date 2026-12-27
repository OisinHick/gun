// PANIC test: a relay that starts later gets all data from its peer.
// Alice's relay has data. Bob's relay starts with Alice as its peer and asks for everything; Carl's relay starts
// without peers and adds Alice afterwards. The data must then be in the files of both on disk.
// Run with: mocha test/panic/s2s-all.js

const setup = require('./util/setup')({ relays: 3 });
const { config, relays } = setup;
const alice = relays.pluck(1);
const bob = relays.excluding(alice).pluck(1);
const carl = relays.excluding([alice, bob]).pluck(1);

// Ask the peers of a relay for all data, and give it time to arrive and be written.
function askForAll(list) {
	return list.run(function (test) {
		console.log("IGNORE 'invalid' WARNINGS!");
		// The id must be new: Alice ignores a message whose id she has seen, and Bob and Carl both ask her.
		gun.on('out', { '#': String.random(9), get: { '#': { '*': '' }, '%': 100000 } });
		setTimeout(test.async(), 2000);
	});
}

function checkFile(list, i) {
	return list.run(
		function (test) {
			const env = test.props;
			test.async();
			const fs = require('fs');
			// Read a copy, so that the result cannot come from the memory of the running server.
			const copy = env.i + 'datacopy';
			fs.cpSync(env.i + 'data', copy, { recursive: true });
			const Radisk = require(repo + '/lib/radisk');
			const disk = Radisk({ file: copy, store: require(repo + '/lib/rfs')({ file: copy }) });
			const expected = { a1: ['a', 1], b2: ['b', 2], c3: ['c', 3], d4: ['d', 4] };
			const separator = String.fromCharCode(27); // between soul and key
			let left = Object.keys(expected).length;
			Object.keys(expected).forEach(function (soul) {
				const key = expected[soul][0];
				disk(soul + separator + key, function (err, data) {
					if (err || !data || data[':'] !== expected[soul][1]) {
						test.fail(soul + ' was not synced!');
						return;
					}
					if (--left === 0) {
						test.done();
					}
				});
			});
		},
		{ i }
	);
}

describe('Sync all data from one server to another!', function () {
	this.timeout(60 * 1000);

	setup.joinRelays();

	it('Alice started GUN with data', async function () {
		await setup.startGun(alice, { peers: [] }, { i: 1 });
		await alice.run(function (test) {
			gun.get('a1').put({ a: 1 });
			gun.get('b2').put({ b: 2 });
			gun.get('c3').put({ c: 3 });
			gun.get('d4').put({ d: 4 });
			setTimeout(test.async(), 1000);
		});
	});

	it('Bob started GUN with Alice as peer', async function () {
		await setup.startGun(bob, { peers: [config.relayURL] }, { i: 2 });
		await askForAll(bob);
	});

	it('Bob has the data in his file', function () {
		return checkFile(bob, 2);
	});

	it('Carl started GUN and added Alice as peer afterwards', async function () {
		await setup.startGun(carl, { peers: [] }, { i: 3 });
		await carl.run(
			function (test) {
				gun.opt({ peers: [test.props.config.relayURL] });
			},
			{ config }
		);
		// Ask only now: a request is not sent again to peers that are added later.
		await askForAll(carl);
	});

	it('Carl has the data in his file', function () {
		return checkFile(carl, 3);
	});

	setup.finish();
});
