// The program of every relay process of a PANIC test; setup.js starts it. It joins the PANIC server given
// on the command line and then waits for the functions that the test sends.
//
// Those functions are sent as text, so they cannot use the variables of the test file. They can use:
//   test.props             the data sent along: i (number of this relay, from 1), config and more
//   repo                   the folder of this repository, for require(repo + '/lib/...')
//   startRelay(test, ...)  starts GUN, see below
//   gun, server            the GUN instance and HTTP server that startRelay made
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const panic = require('panic-client');
const serveRepository = require('./files');

global.repo = path.join(__dirname, '../../..');

// Start GUN, and a web server with the files of this repository, on port config.port + i and finish the step of `test`. The data goes to the temporary folder of the
// test run, which is the current folder. The relay connects to all other relays, unless options.peers says otherwise.
// With ROD_PATH in the environment, the Rust relay in that place runs instead of GUN, and there is no `gun`.
global.startRelay = function (test, options) {
	const { i, config } = test.props;
	const port = config.port + i;
	const peers = (options && options.peers) || config.relayURLs.filter((url, index) => index + 1 !== i);
	test.async();

	if (process.env.ROD_PATH) {
		startRod(port, peers, test);
		return;
	}
	const Gun = require(repo);
	const server = http.createServer(serveRepository());
	global.server = server;
	// stats: they would be written to a file in this repository.
	global.gun = Gun(
		Object.assign(
			{ file: i + 'data', web: server, multicast: false, service: false, stats: false },
			options,
			{ peers }
		)
	);
	server.on('error', test.fail);
	server.listen(port, config.host, () => test.done());
};

function startRod(port, peers, test) {
	const args = ['start', '--port', port, '--sled-storage=false'];
	if (peers.length) {
		args.push('--peers=' + peers.join(',').replace(/http/g, 'ws'));
	}
	const rod = spawn(process.env.ROD_PATH, args, { stdio: 'inherit' });
	process.on('exit', () => rod.kill());
	rod.on('error', test.fail);
	rod.on('spawn', () => setTimeout(test.done, 1000)); // rod does not report when it is ready
}

// The test is gone (stopped or crashed): do not stay behind.
process.on('disconnect', () => process.exit());
process.on('SIGTERM', () => process.exit());

panic.server(process.argv[2]);
