// Manual test for issue 1243: deploy this repo to a temporary Heroku app and check that it answers over HTTPS.
//
// Needs the Heroku CLI, but not the npm package (its `heroku-cli` does not work here):
//   npm uninstall heroku -g
//   curl https://cli-assets.heroku.com/install.sh | sh
// Then run `heroku login`, followed by `mocha test/bug/1243.js`.
// It creates and destroys a real app, adds a git remote, and force-pushes `master` to it.

const expect = require('../expect');
const path = require('path');
const https = require('https');

// Set to true to echo the output of every command.
const outputData = false;

// GETs https://hostname/ and calls onStatus(statusCode).
function request(hostname, onStatus) {
	https.get(
		'https://' + hostname + '/',
		{
			timeout: 1000 * 60 * 5
		},
		(response) => {
			onStatus(response.statusCode);
		}
	);
}

// Runs a command line (split on spaces, no quoting) and calls onExit(output) with its stdout and stderr combined.
function runCommand(command, onExit) {
	const spawn = require('child_process').spawn;
	const args = command.split(' ');
	command = args.shift();

	const child = spawn(command, args);
	let output = '';

	child.stdout.on('data', (data) => {
		appendOutput(data.toString());
	});

	child.stderr.on('data', (data) => {
		appendOutput(data.toString());
	});

	function appendOutput(chunk) {
		output += chunk.toString();
		if (outputData) {
			console.log(chunk.toString());
		}
	}

	child.on('exit', (exitCode) => {
		onExit(output);
	});
}

// Random lowercase string of the given length, to keep app names unique.
function randomId(length) {
	let result = '';
	const characters = 'abcdefghijklmnopqrstuvwxyz';
	const charactersLength = characters.length;
	for (let i = 0; i < length; i++) {
		result += characters.charAt(Math.floor(Math.random() * charactersLength));
	}
	return result;
}

describe('Heroku deploy', () => {
	const appName = 'test-gun-' + randomId(5);
	const repoRoot = path.join(__dirname, '../..');

	it('create herokuapp ' + appName, function (done) {
		this.timeout(15 * 1000);
		const command = 'heroku create ' + appName;
		runCommand(command, (output) => {
			if (output.indexOf('done') > -1) {
				done();
			}
		});
	});

	it('add git remote', function (done) {
		this.timeout(15 * 1000);
		const command = 'heroku git:remote -a ' + appName;
		runCommand(command, (output) => {
			if (output.indexOf('set git') > -1) {
				done();
			}
		});
	});

	it('git push heroku', function (done) {
		this.timeout(1000 * 60 * 2); // 2 min
		const command = 'git push heroku master --force';
		runCommand(command, (output) => {
			if (output.indexOf('deployed to Heroku') > -1) {
				done();
			}
		});
	});

	it('fetch heroku app https', function (done) {
		this.timeout(1000 * 60 * 5); // 5 min
		request(appName + '.herokuapp.com', (statusCode) => {
			expect(statusCode).to.be(200);
			done();
		});
	});

	it('destroy herokuapp ' + appName, function (done) {
		this.timeout(15 * 1000);

		const command = 'heroku apps:destroy ' + appName + ' --confirm=' + appName;
		runCommand(command, (output) => {
			if (output.indexOf('done') > -1) {
				done();
			}
		});
	});
});
