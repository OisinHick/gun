// Regression test for issue 783: a plain string that starts with "SEA{" must round-trip while SEA is loaded.
// Run with `npx mocha --exit test/bug/783.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('../expect');
const Gun = require('../../gun');
require('../../lib/store');
require('../../lib/rfs');
require('../../sea');

describe('Issue 783', () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-783-'));
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	it('stores a string that looks like SEA data', (done) => {
		const gun = Gun({ file: path.join(folder, 'data'), localStorage: false, multicast: false, axe: false });
		const ref = gun.get('test').get('1');
		ref.put('SEA{}', (ack) => {
			expect(ack.err).to.not.be.ok();
			ref.once((value) => {
				expect(value).to.be('SEA{}');
				done();
			});
		});
	});
});
