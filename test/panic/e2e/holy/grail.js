// Old selenium-webdriver version of the "holy grail" test (see ../../holy-grail.js): the server
// loses its data and crashes while two Firefox windows write conflicting values; after a restart
// both windows must have the same value.

/*
  This file should be one
  folder deeper than every
  other file. It requires
  mocha to run.
*/
var panic = require('panic-server');
var spawn = require('child_process').spawn;
var path = require('path');
var http = require('http');
var fs = require('fs');
var ports = require('./ports');

var webdriver = require('selenium-webdriver');

// Open `url` in a new Firefox window.
function open(url) {
	const driver = new webdriver.Builder().forBrowser('firefox').build();

	driver.get(url);

	return driver;
}

open('http://localhost:' + ports.panic + '/index.html');
open('http://localhost:' + ports.panic + '/index.html');

var staticServer = new http.Server(function (req, resolve) {
	if (req.url === '/') {
		req.url = '/index.html';
	}
	const file = path.join(__dirname, req.url);
	try {
		const page = fs.readFileSync(file, 'utf8');
		resolve.end(page);
	} catch (e) {
		// Unknown file: the request is never answered.
	}
});

var server = panic.clients.filter('Node.js').pluck(1);
var browsers = panic.clients.excluding(server);

var alice = browsers.pluck(1);
var bob = browsers.excluding(alice).pluck(1);

var serverPath = path.join(__dirname, 'gun-server.js');

// start the server on :8765
spawn('node', [serverPath]);

// Promise that resolves when `list` has at least `count` clients.
function waitFor(count, list) {
	return new Promise(function (resolve) {
		function ready() {
			if (list.length < count) {
				return;
			}

			resolve();
			list.removeListener('add', ready);

			return true;
		}

		if (!ready()) {
			list.on('add', ready);
		}
	});
}

before(function () {
	this.timeout(1500000);

	// start the panic server
	panic.server(staticServer).listen(ports.panic);

	return waitFor(2, browsers).then(function () {
		return waitFor(1, server);
	});
});

var scope = {
	uniqueKey: Math.random().toString(16).slice(2),
	file: path.join(process.cwd(), 'delete-me.json'),
	'@scope': true
};

describe('The holy grail', function () {
	it('should allow full recovery', function () {
		this.timeout(1500000);

		return browsers
			.run(function () {
				localStorage.clear();
			})
			.then(function () {
				return browsers.run(function () {
					window.ref = gun.get(uniqueKey).put({
						text: 'ignore'
					});
				}, scope);
			})
			.then(function () {
				return alice.run(function (done) {
					// alice saves some data
					// TODO: pass `done` to put() instead of guessing with a timeout.
					ref.path('text').put('Initial text');
					setTimeout(done, 50);
				});
			})
			.then(function () {
				return bob.run(function (done) {
					const context = this;
					ref.path('text').on(function (data) {
						if (data === 'ignore') {
							return;
						}
						// bob sees alice's data
						if (data !== 'Initial text') {
							context.fail('Wrong data showed up: ' + JSON.stringify(data));
						}
						done();
					});
				});
			})
			.then(function () {
				return server.run(function () {
					const fs = require('fs');

					// destroy the data
					fs.unlinkSync(file);

					// crash the server
					process.exit(0);
				}, scope);
			})
			.then(function () {
				return alice.run(function (done) {
					ref.path('text').put('A conflicting update');
					setTimeout(done, 50);
				});
			})
			.then(function () {
				return bob.run(function () {
					ref.path('text').put('B conflicting update');
				});
			})
			.then(function () {
				spawn('node', [serverPath]);
				return waitFor(1, server);
			})
			.then(function () {
				return browsers.run(function (done) {
					const context = this;
					ref.path('text').on(function (value) {
						if (value === 'B conflicting update') {
							done();
						}
					});
				});
			});
	});
});

after(function () {
	if (server.length) {
		return server.run(function () {
			process.exit(0);
		});
	}
});
