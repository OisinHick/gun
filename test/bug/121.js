// Regression test for issue 121: writing through map().get(field) must update that field on every item.
// Run with mocha under Node, or in a browser page that already loaded Gun.
describe('Gun', function () {
	let root;

	// Wipe storage left by earlier runs, then load Gun (an already loaded browser build is reused).
	// Each step may fail in one of the environments (Node or browser), so errors are ignored.
	(function () {
		let env;
		if (typeof global !== 'undefined') {
			env = global;
		}
		if (typeof window !== 'undefined') {
			env = window;
		}
		root = env.window ? env.window : global;
		try {
			if (env.window && root.localStorage) {
				root.localStorage.clear();
			}
		} catch (e) {}
		try {
			localStorage.clear();
		} catch (e) {}
		try {
			indexedDB.deleteDatabase('radatatest');
		} catch (e) {}
		try {
			require('fs').unlinkSync('data.json');
		} catch (e) {}
		try {
			require('../../lib/fsrm')('', 'radatatest');
		} catch (e) {}
		try {
			global.expect = require('../expect');
		} catch (e) {}

		if (root.Gun) {
			root.Gun.TESTING = true;
		} else {
			root.Gun = require('../../gun');
			root.Gun.TESTING = true;
			Gun.serve = require('../../lib/serve');
			require('../../lib/store');
			require('../../lib/rfs');
		}
	})(this);

	describe('API - map', () => {
		// Skipped: issue 121 is still open: put() after map().get(field) does not change the items.
		it.skip('map and put', (done) => {
			const gun = Gun();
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
							expect(fieldValue === newValue).to.be(true);
							if (++matched === 5) {
								done();
							}
						});
				}, 1000);
			});
		});
	});
});
