// Old end-to-end test with selenium-webdriver: opens two Firefox windows and checks that data saved
// in one arrives in the other. Also runs holy/grail.js. Has its own package.json.

require('./holy/grail');

describe('PANIC!', function () {
	let clients;
	this.timeout(1000 * 100);

	const Gun = require('../../../');
	const gun = Gun();

	const panic = require('panic-server');

	const server = require('http').createServer(function (req, res) {
		const path = require('path');
		if (req.url === '/') {
			req.url = '/panic.html';
		}
		if (gun.wsp.server(req, res)) {
			return; // filters gun requests!
		}
		require('fs')
			.createReadStream(path.join(__dirname, req.url))
			.on('error', function () {})
			.pipe(res); // stream
	});

	panic.server(server);
	gun.wsp(server);
	server.listen(8765);

	clients = panic.clients;

	const webdriver = require('selenium-webdriver');
	const firefox1 = new webdriver.Builder()
		.forBrowser('firefox')
		.build()
		.get('http://localhost:8765/panic.html');
	const firefox2 = new webdriver.Builder()
		.forBrowser('firefox')
		.build()
		.get('http://localhost:8765/panic.html');

	// Call done() once `list` (default: all clients) has at least `count` members.
	function waitForClients(count, done, list) {
		list = list || clients;
		function ready() {
			if (list.length >= count) {
				done();
				list.removeListener('add', ready);
				return true;
			}
		}
		if (!ready()) {
			list.on('add', ready);
		}
	}

	function gunify(done, context) {
		const script = document.createElement('script');
		script.src = 'gun.js';
		script.onload = done;
		script.onerror = context.fail;
		document.body.appendChild(script);
	}

	describe('Should sync', function () {
		const alice = clients.pluck(1);
		const bob = clients.excluding(alice).pluck(1);

		before(function (done) {
			waitForClients(2, done, clients);
		});

		it('browsers', function (done) {
			alice
				.run(function () {
					const sync = gun.get('sync');
					sync.put({ hello: 'world' });
				})
				.then(function () {
					return bob.run(function (done, context) {
						const sync = gun.get('sync');
						sync.on(function (value) {
							if (value.hello === 'world') {
								done();
							} else {
								context.fail('Wrong data');
							}
						});
					});
				})
				.then(function () {
					done();
				})
				.catch(function (e) {
					done(new Error(e.message));
				});
		});
	});
});
