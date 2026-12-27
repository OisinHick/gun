// examples/install.sh: only the part after the system packages, with a local repository in place of GitHub,
// and with `npm` and `node` replaced by scripts that write down how they were called.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const describeOnUnix = process.platform === 'win32' ? describe.skip : describe;

describeOnUnix('examples/install.sh', function () {
	this.timeout(20000);
	let dir;
	let script;

	const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
	function makeRepo(folder, file, text) {
		fs.mkdirSync(folder);
		git(folder, 'init', '-q', '-b', 'master');
		fs.writeFileSync(path.join(folder, file), text);
		git(folder, 'add', '.');
		git(folder, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'first');
	}
	function install(cwd, env) {
		const log = path.join(dir, 'npm.log');
		fs.writeFileSync(log, '');
		spawnSync('sh', ['-c', script], {
			cwd,
			env: Object.assign(
				{},
				process.env,
				{ PATH: path.join(dir, 'bin') + ':' + process.env.PATH, LOG: log, VERSION: 'master', EXIT: '' },
				env
			),
			timeout: 15000
		});
		return fs.readFileSync(log, 'utf8');
	}

	before(function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-install-'));
		fs.mkdirSync(path.join(dir, 'github'));
		makeRepo(path.join(dir, 'github', 'gun'), 'gun.js', '// gun');
		fs.mkdirSync(path.join(dir, 'bin'));
		fs.writeFileSync(path.join(dir, 'bin', 'npm'), '#!/bin/sh\necho "$PWD $*" >> "$LOG"\n', { mode: 0o755 });
		fs.writeFileSync(path.join(dir, 'bin', 'node'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
		const source = fs.readFileSync(path.join(__dirname, '../../examples/install.sh'), 'utf8');
		const start = source.indexOf('# gun!');
		assert(start > 0);
		script = source
			.slice(start)
			.split('https://github.com/amark/gun')
			.join(path.join(dir, 'github', 'gun'));
		assert(!/https?:\/\/github\.com\/amark/.test(script));
	});
	after(function () {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('leaves the relay to lib/service.js when that runs an update', function () {
		const cwd = path.join(dir, 'update');
		fs.mkdirSync(cwd);
		const calls = install(cwd, { EXIT: '1' });
		assert(/ install \./.test(calls), calls);
		assert(!/ start/.test(calls), calls);
	});

	it('keeps the changes in another repository', function () {
		const cwd = path.join(dir, 'other');
		makeRepo(cwd, 'work.txt', 'committed');
		fs.writeFileSync(path.join(cwd, 'work.txt'), 'not committed yet');
		const calls = install(cwd, { EXIT: '1' });
		assert.strictEqual(fs.readFileSync(path.join(cwd, 'work.txt'), 'utf8'), 'not committed yet');
		assert(calls.includes(path.join(cwd, 'gun') + ' install .'), calls);
	});
});
