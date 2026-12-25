// Radisk recovery test: a data file that was written but never added to the index must still be found.
// Manual, run twice: Radisk must first be patched to honour `Gun.CRASH` (see the console messages), and the second
// run must skip the write test and keep the radatatest folder. Run with mocha under Node, or in a browser page.
let Gun;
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
		indexedDB.deleteDatabase('radatatest');
	} catch (e) {}
	if (root.Gun) {
		root.Gun = root.Gun;
		root.Gun.TESTING = true;
	} else {
		try {
			require('fs').unlinkSync('data.json');
		} catch (e) {}
		try {
			require('../../lib/fsrm')('radatatest');
		} catch (e) {}
		root.Gun = require('../../gun');
		root.Gun.TESTING = true;
		require('../../lib/store');
		require('../../lib/rfs');
	}

	try {
		const expect = (global.expect = require('../expect'));
	} catch (e) {}
})(this);

(function () {
	Gun = root.Gun;

	if (Gun.window && !Gun.window.RindexedDB) {
		return;
	}

	const opt = {};
	opt.file = 'radatatest';
	const Radisk = (Gun.window && Gun.window.Radisk) || require('../../lib/radisk');
	opt.store = ((Gun.window && Gun.window.RindexedDB) || require('../../lib/rfs'))(opt);
	opt.chunk = 170;
	const Radix = Radisk.Radix;
	const rad = Radisk(opt);
	const FIELD_SEPARATOR = String.fromCharCode(27);

	describe('RAD Crashes', () => {
		describe('If No File Added to Index, Recover', () => {
			const gun = Gun({ chunk: opt.chunk });

			it('write initial', (done) => {
				let key;
				const pending = {};
				let timer;
				let startedAt;
				const names = ['al', 'alex', 'alexander', 'alice'];
				names.forEach((name, number) => {
					pending[++number] = true;
					key = name.toLowerCase();
					gun
						.get('names')
						.get(key)
						.put(number, (ack) => {
							expect(ack.err).to.not.be.ok();
							delete pending[number];
							if (Object.keys(pending).length) {
								return;
							}
							done();
						});
				});
			});

			it('write alan', (done) => {
				let key;
				const written = {};
				let timer;
				let startedAt;
				const names = ['alan'];
				console.log('DID YOU ADD `Gun.CRASH` != 1%C to Radisk f.write list.add callback?');
				Gun.CRASH = true; // simulated crash; f.write must check this flag in its list.add callback
				names.forEach((name, number) => {
					written[++number] = true;
					key = name.toLowerCase();
					gun.get('names').get(key).put(number);
				});
				setTimeout(() => {
					Gun.CRASH = false;
					done();
				}, 1000);
			});

			it('write zach', (done) => {
				gun
					.get('names')
					.get('zach')
					.put(9, (ack) => {
						expect(ack.err).to.not.be.ok();
						done();
					});
			});

			it('read names', (done) => {
				console.log('Better to .skip 1st run, .only 2nd run & prevent clearing radatatest.');
				const freshGun = Gun();
				const expected = { al: 1, alex: 2, alexander: 3, alice: 4, zach: 9 };
				freshGun
					.get('names')
					.map()
					.on((value, name) => {
						if (expected[name] === value) {
							delete expected[name];
						}
						if (Object.keys(expected).length) {
							return;
						}
						done();
					});
			});
		});
	});
})();
