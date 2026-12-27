// Regression test for issue 121: writing through map().get(field) must update that field on every item.
// Run with `npx mocha --exit test/bug/121.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const expect = require('../expect');
const Gun = require('../../gun');
require('../../lib/store');
require('../../lib/rfs');

describe('Issue 121', function () {
	this.timeout(10000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-121-'));
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	it('map and put', (done) => {
		const gun = Gun({ file: path.join(folder, 'data'), localStorage: false, multicast: false, axe: false });
		const collection = gun.get('test');
		const items = { 1: { v: 11 }, 2: { v: 22 }, 3: { v: 33 }, 4: { v: 44 }, 5: { v: 55 } };
		collection.put(items, (ack) => {
			expect(ack.err).to.not.be.ok();
			const newValue = 100;
			collection.map().get('v').put(newValue);
			let matched = 0;
			setTimeout(() => {
				collection
					.map()
					.get('v')
					.once((fieldValue) => {
						expect(fieldValue).to.be(newValue);
						if (++matched === 5) {
							done();
						}
					});
			}, 1000);
		});
	});
});
