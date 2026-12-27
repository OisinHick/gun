// Regression test for issue 322: changing the object handed to a map().on() callback must not write to storage.
// Run with `npx mocha --exit test/bug/322.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('../expect');
const Gun = require('../../gun');
require('../../lib/store');
require('../../lib/rfs');

describe('Issue 322', () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-322-'));
	const options = { file: path.join(folder, 'data'), localStorage: false, multicast: false, axe: false };
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	it('saves example data and changes the objects that map().on() gives', (done) => {
		const users = Gun(options).get('users');
		let changed = 0;
		users.set({ u: 1 });
		users.set({ u: 2 });
		users.set({ u: 3 });
		users.map().on((user) => {
			user.index = 'someIndex';
			changed++;
		});
		setTimeout(() => {
			expect(changed).to.be.above(2);
			done();
		}, 200);
	});

	it('does not find the change in storage', (done) => {
		const seen = [];
		Gun(options)
			.get('users')
			.map()
			.once((user) => {
				expect(user.index).to.be(undefined);
				seen.push(user.u);
			});
		setTimeout(() => {
			expect(seen.sort()).to.eql([1, 2, 3]);
			done();
		}, 300);
	});
});
