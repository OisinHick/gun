// Regression test for issue 783: a plain string that starts with "SEA{" must round-trip while SEA is loaded.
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

	describe('erro sea', () => {
		it('verbose console.log debugging', (done) => {
			const gun = Gun({ multicast: false, axe: false });
			const ref = gun.get('test').get('1');
			const writtenValue = 'SEA{}';
			ref.put(writtenValue, (ack, yay) => {
				console.log('ACK: ', ack);
				ref.once((readValue, key) => {
					console.log('SALVOU k:%s, v:', key, readValue);
					expect(readValue === writtenValue).to.be(true);
					done();
				});
			});
		});
	});
});
