// PANIC test: two Express servers with GUN sync with each other. Data that is posted to a route of
// Bob's server must reach Alice's server.
// Needs the express package.
// Run with: mocha test/panic/curl-server.js

const setup = require('./util/setup')({ relays: 2 });
const { config, relays } = setup;
const alice = relays.pluck(1);
const bob = relays.excluding(alice).pluck(1);

// Start an Express server with GUN on port config.port + i, connected to the other one. POST /foo saves its JSON
// body in the node 'bar'.
function startExpress(list, i) {
	return list.run(
		function (test) {
			const { i, config } = test.props;
			const express = require('express');
			const Gun = require(repo);
			test.async();

			const app = express();
			app.use(Gun.serve);
			app.use(express.json());
			app.post('/foo', function (req, res) {
				gun.get('bar').put(req.body);
				res.sendStatus(200);
			});

			const server = app.listen(config.port + i, config.host, function () {
				test.done();
			});
			server.on('error', test.fail);
			global.gun = Gun({
				file: i + 'data',
				peers: config.relayURLs[i === 1 ? 1 : 0],
				web: server,
				multicast: false,
				service: false
			});
			gun.get('bar').on(function (data) {
				global.DATA = data;
			});
		},
		{ i, config }
	);
}

describe('Server to server sync', function () {
	this.timeout(20 * 1000);

	setup.joinRelays();

	it('Bob started an Express server with GUN', function () {
		return startExpress(bob, 2);
	});

	it('Alice started an Express server with GUN', function () {
		return startExpress(alice, 1);
	});

	it('Post to Bob', async function () {
		const response = await fetch('http://' + config.IP + ':' + (config.port + 2) + '/foo', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ bar: 'FOOBAR' })
		});
		if (response.status !== 200) {
			throw new Error('Bob answered ' + response.status + ': ' + (await response.text()));
		}
	});

	it('Alice has the data', function () {
		return alice.run(function (test) {
			test.async();
			const timer = setInterval(function () {
				if (global.DATA && global.DATA.bar === 'FOOBAR') {
					clearInterval(timer);
					clearTimeout(giveUp);
					test.done();
				}
			}, 50);
			const giveUp = setTimeout(function () {
				clearInterval(timer);
				test.fail('Alice has ' + JSON.stringify(global.DATA));
			}, 10 * 1000);
		});
	});

	setup.finish();
});
