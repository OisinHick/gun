// Regression test for issue 322: changing the object handed to a map().on() callback must not write to storage.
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
			require('../../lib/fsrm')('radatatest');
		} catch (e) {}
		try {
			const expect = (global.expect = require('../expect'));
		} catch (e) {}

		if (root.Gun) {
			root.Gun = root.Gun;
			root.Gun.TESTING = true;
		} else {
			root.Gun = require('../../gun');
			root.Gun.TESTING = true;
			Gun.serve = require('../../lib/serve');
			require('../../lib/store');
			require('../../lib/rfs');
		}
	})(this);

	const opt = { file: 'radatatest' };

	describe('API - map', () => {
		it('Save example data', (done) => {
			const gun = Gun(opt);
			gun.get('users').set({ u: 1 });
			gun.get('users').set({ u: 2 });
			gun.get('users').set({ u: 2 });
			gun
				.get('users')
				.map()
				.on((user) => {
					user.index = 'someIndex';
				});
			setTimeout(() => {
				done();
			}, 200);
		});
		it('Make sure the value "someIndex" not be saved in storage', (done) => {
			const gun = Gun(opt);
			const values = [];
			gun
				.get('users')
				.map()
				.once((user) => {
					values.push(user.index);
				});
			setTimeout(() => {
				expect(values.indexOf('someIndex') === -1).to.be(true);
				done();
			}, 200);
		});
	});
});
