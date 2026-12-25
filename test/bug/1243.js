// Manual test for issue 1243: deploy this repo to a temporary Heroku app and check that it answers over HTTPS.
//
// Needs a Heroku account and the Heroku CLI, but not the npm package (its `heroku-cli` does not work here):
//   npm uninstall heroku -g
//   curl https://cli-assets.heroku.com/install.sh | sh
// Then run `heroku login`, followed by `mocha test/bug/1243.js`.
// It creates and destroys a real app, adds a git remote, and force-pushes the current commit to it.
const expect = require('../expect');
const path = require('path');
const https = require('https');
const spawn = require('child_process').spawn;

const repoRoot = path.join(__dirname, '../..');

// Runs a command line (split on spaces, no quoting) in the repo and calls onExit(output) with stdout and stderr.
function runCommand(command, onExit) {
	const args = command.split(' ');
	const child = spawn(args.shift(), args, { cwd: repoRoot });
	let output = '';
	const append = (data) => {
		output += data;
	};
	child.stdout.on('data', append);
	child.stderr.on('data', append);
	// For example when the program is not installed. 'close' follows.
	child.on('error', (error) => append(error.message));
	child.on('close', () => {
		onExit(output);
	});
}

// Runs a command and ends the test: it passes if the output contains `expected`, and shows the output otherwise.
function expectOutput(command, expected, done) {
	runCommand(command, (output) => {
		done(output.indexOf(expected) > -1 ? undefined : new Error(output));
	});
}

describe('Heroku deploy', () => {
	const appName = 'test-gun-' + Math.random().toString(36).slice(2, 7);
	let url;
	let isStarted = false;

	// Without an app there is nothing to push to or to destroy.
	beforeEach(function () {
		if (isStarted && !url) {
			this.skip();
		}
		isStarted = true;
	});

	it('create herokuapp ' + appName, function (done) {
		this.timeout(15 * 1000);
		runCommand('heroku create ' + appName, (output) => {
			// Heroku adds a random suffix to the host name, so take the address from its answer.
			url = (output.match(/https:\/\/\S+\.herokuapp\.com\//) || [])[0];
			done(url ? undefined : new Error(output));
		});
	});

	it('add git remote', function (done) {
		this.timeout(15 * 1000);
		// Its own remote, so that an existing one called `heroku` is left alone.
		expectOutput('heroku git:remote -a ' + appName + ' -r ' + appName, 'set git', done);
	});

	it('git push to heroku', function (done) {
		this.timeout(1000 * 60 * 2);
		expectOutput('git push ' + appName + ' HEAD:refs/heads/main --force', 'deployed to Heroku', done);
	});

	it('fetch heroku app via https', function (done) {
		this.timeout(1000 * 60 * 5);
		https
			.get(url, (response) => {
				response.resume();
				expect(response.statusCode).to.be(200);
				done();
			})
			.on('error', done);
	});

	it('destroy herokuapp ' + appName, function (done) {
		this.timeout(15 * 1000);
		expectOutput('heroku apps:destroy ' + appName + ' --confirm=' + appName, 'done', done);
	});
});
