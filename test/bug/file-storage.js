// lib/file.js and lib/memdisk.js must work with the full server build, which has its own storage.
// Run with `npx mocha --exit test/bug/file-storage.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const expect = require('../expect');

describe('JSON file storage', function () {
	this.timeout(20 * 1000);

	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-file-'));
	const root = path.resolve(__dirname, '../..');
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	// Each step runs in a new process, so that the data has to come from the file.
	function run(plugin, code) {
		return execFileSync(
			process.execPath,
			[
				'-e',
				`const Gun = require(${JSON.stringify(root)});
				require(${JSON.stringify(path.join(root, 'lib', plugin))});
				const gun = Gun({ file: '${plugin}.json', localStorage: ${plugin === 'file'}, axe: false, multicast: false });
				${code}`
			],
			{ cwd: folder, encoding: 'utf8' }
		);
	}

	['file', 'memdisk'].forEach((plugin) => {
		it(`lib/${plugin}.js saves and loads`, () => {
			run(plugin, "gun.get('a').get('b').put('hello', (ack) => process.exit(ack.err ? 1 : 0));");
			expect(fs.statSync(path.join(folder, plugin + '.json')).isFile()).to.be(true);
			const output = run(
				plugin,
				"gun.get('a').get('b').once((data) => { console.log('read ' + data); process.exit(); });"
			);
			expect(output).to.contain('read hello');
		});
	});
});
