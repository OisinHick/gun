// The setup that all PANIC tests share: a PANIC server that also serves the files of this repository, relay
// processes, browser pages, and the clean-up of all of them.
//
//   const setup = require('./util/setup')({ relays: 2, browsers: 3 });
//   const alice = setup.browsers.pluck(1);
//
//   describe('Name', function () {
//     this.timeout(60 * 1000);
//     setup.startRelays({ axe: false });       // step: start GUN with these options in every relay
//     setup.openBrowsers();                    // step: open the pages
//     setup.startBrowsers(function (test) {    // step: run this in every page
//       window.gun = Gun(test.props.config.relayURLs);
//     });
//     it('...', () => alice.run(function (test) { ... }, { config: setup.config }));
//     setup.finish();                          // close everything, also after a failed step
//   });
//
// Functions for a relay or page are sent as text: they can only use test.props and the globals over there
// (relay.js in this folder lists those of a relay).
//
// Environment: PANIC_IP is the address to use instead of 127.0.0.1, to take part with other devices in the network.
const { fork } = require('child_process');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const panic = require('panic-server');
const open = require('./open');

const REPO = path.join(__dirname, '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// options:
//   relays, browsers  how many to start, default 0
//   page              the page for '/', default test/panic/index.html
//   files             more files to serve: { '/url': 'path in the repository' }
//   https             serve the PANIC server over HTTPS: { key, cert }
//   config            more settings, added to `config`
//   url               open this address in the browsers, default the page of the PANIC server
module.exports = function (options) {
	const IP = process.env.PANIC_IP || '127.0.0.1';
	const port = 8765;
	const scheme = options.https ? 'https' : 'http';
	const config = Object.assign({}, options.config, {
		IP,
		host: process.env.PANIC_IP ? '0.0.0.0' : IP, // address to listen on
		port,
		relays: options.relays || 0,
		browsers: options.browsers || 0,
		url: scheme + '://' + IP + ':' + port, // the PANIC server
		relayURLs: []
	});
	for (let i = 1; i <= config.relays; i++) {
		config.relayURLs.push('http://' + IP + ':' + (port + i) + '/gun');
	}
	config.relayURL = config.relayURLs[0];
	const files = Object.assign(
		{ '/': options.page || 'test/panic/index.html', '/jquery.js': 'examples/jquery.js' },
		options.files
	);

	// Every file of the repository has its path as address, also below /gun/ like in an app that installed GUN.
	function serveFile(req, res) {
		const url = decodeURIComponent(req.url.split('?')[0]);
		if (url === '/panic.js' || url.startsWith('/socket.io')) {
			return; // the PANIC server answers these
		}
		const file = path.join(REPO, files[url] || url.replace(/^\/gun\//, '/'));
		if (!file.startsWith(REPO + path.sep)) {
			res.writeHead(403).end();
			return;
		}
		fs.readFile(file, (error, data) => {
			if (error) {
				res.writeHead(404).end();
				return;
			}
			res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
			res.end(data);
		});
	}

	const server = options.https ? https.createServer(options.https) : http.createServer();
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-panic-'));
	const processes = [];
	const clients = panic.clients;
	const relays = clients.filter('Node.js');
	const browsers = clients.excluding(relays);

	panic.server(server).on('request', serveFile);
	server.listen(port, config.host, () => {
		for (let i = 0; i < config.relays; i++) {
			processes.push(fork(path.join(__dirname, 'relay.js'), [config.url], { cwd: folder, env: options.env }));
		}
	});

	// Run `job` in every client of `list`, with these props: i (from 1), id (of the client), ids (of all clients
	// in the list), config, and what `props` adds.
	function runEach(list, job, props) {
		const jobs = [];
		const ids = Object.keys(list.clients);
		list.each((client, id) => {
			jobs.push(client.run(job, Object.assign({ i: jobs.length + 1, id, ids, config }, props)));
		});
		return Promise.all(jobs);
	}

	// Step: wait for the relay processes.
	function joinRelays() {
		it(config.relays + ' relay(s) have joined!', () => relays.atLeast(config.relays));
	}

	// Steps: wait for the relay processes and start GUN in each. `then` runs in every relay when all have started.
	function startRelays(gunOptions, then) {
		joinRelays();
		it('Relays started GUN!', async () => {
			await runEach(
				relays,
				function (test) {
					startRelay(test, test.props.options);
				},
				{ options: gunOptions || {} }
			);
			if (then) {
				await runEach(relays, then);
			}
		});
	}

	// Step: open the browser pages and wait until they have joined.
	function openBrowsers() {
		it(config.browsers + ' browser(s) have joined!', async () => {
			await open.web(config.browsers, options.url || config.url + '/', options.open);
			await browsers.atLeast(config.browsers);
		});
	}

	// Step: load `scripts` (addresses, in order) and then run `job` in every page, with empty storage.
	function startBrowsers(job, props, scripts) {
		it('Browsers started GUN!', async () => {
			await runEach(
				browsers,
				async function (test) {
					localStorage.clear();
					sessionStorage.clear();
					indexedDB.deleteDatabase('radata');
					for (const src of test.props.scripts) {
						await new Promise(function (resolve, reject) {
							const script = document.createElement('script');
							script.onload = resolve;
							script.onerror = function () {
								reject(new Error('Could not load ' + src));
							};
							script.src = src;
							document.head.appendChild(script);
						});
					}
				},
				{ scripts: scripts || [] }
			);
			await runEach(browsers, job, props);
		});
	}

	// Close the pages, stop the relays and remove their data, whether or not the test passed.
	function finish() {
		after('Everything shut down.', async () => {
			await open.cleanup();
			await Promise.all(
				processes.map((child) => {
					if (child.exitCode !== null || child.signalCode !== null) {
						return undefined;
					}
					return new Promise((resolve) => {
						child.once('exit', resolve);
						child.kill('SIGKILL');
					});
				})
			);
			server.close();
			fs.rmSync(folder, { recursive: true, force: true });
		});
	}

	return {
		config,
		folder,
		clients,
		relays,
		browsers,
		ClientList: panic.ClientList,
		runEach,
		joinRelays,
		startRelays,
		openBrowsers,
		startBrowsers,
		finish
	};
};
