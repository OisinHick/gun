// Regression test for issue 686: the string "null" must be stored as a string, not turned into null.
// Run with `npx mocha --exit test/bug/686.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('../expect');
const Gun = require('../../gun');
require('../../lib/store');
require('../../lib/rfs');
require('../../sea');

describe('Issue 686', function () {
	this.timeout(10000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-686-'));
	const options = { file: path.join(folder, 'data'), localStorage: false, multicast: false, axe: false };
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	// Saves the string "null" below `chain` and reads it back.
	function putAndRead(chain, done) {
		const ref = chain.get('test').get('key');
		ref.put('null', (ack) => {
			expect(ack.err).to.not.be.ok();
			ref.once((value) => {
				expect(value).to.be('null');
				done();
			});
		});
	}

	it('put null string', (done) => {
		putAndRead(Gun(options), done);
	});

	it('put null string in user land', (done) => {
		const user = Gun(options).user();
		user.create('usr', 'password', (ack) => {
			expect(ack.err).to.not.be.ok();
			user.auth('usr', 'password', (ack) => {
				expect(ack.err).to.not.be.ok();
				putAndRead(user, done);
			});
		});
	});
});
