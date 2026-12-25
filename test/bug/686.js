// Regression test for issue 686: the string "null" must be stored as a string, not turned into null.
// Run with mocha under Node, or in a browser page that already loaded Gun and SEA.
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
			require('../../sea.js');
		}
	})(this);
	const opt = { file: 'radatatest' };
	describe('SEA', () => {
		it('put null string', (done) => {
			const gun = Gun(opt);
			gun
				.get('test')
				.get('key')
				.put('null', (ack) => {
					if (ack.err) {
						expect(!ack.err).to.be(true);
						done();
					}
					gun
						.get('test')
						.get('key')
						.once((storedValue) => {
							expect(storedValue === 'null').to.be(true);
							done();
						});
				});
		});
		it('put null string in user land', (done) => {
			const gun = Gun(opt);
			const user = gun.user();
			const credentials = { a: 'usr', p: 'pass' };
			const value = 'null';
			user.create(credentials.a, credentials.p, (ack) => {
				usr = user.auth(credentials.a, credentials.p, () => {
					usr
						.get('test')
						.get('key')
						.put(value, (ack) => {
							if (ack.err) {
								expect(!ack.err).to.be(true);
								done();
							}
							usr
								.get('test')
								.get('key')
								.once((storedValue) => {
									expect(storedValue === value).to.be(true); // must stay the string "null"
									done();
								});
						});
				});
			});
		});
	});
});
