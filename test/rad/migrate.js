// Upgrade and corruption recovery tests for RAD storage: data written by old GUN releases, damaged files, crashes in
// the middle of writes, and the temporary migration code in lib/radmigtmp.js.
// Run with `mocha --exit test/rad/migrate.js`, or in a browser page that already loaded Gun and RAD.
//
// Fixtures come from test/rad/old/ and test/rad/old2020json/ (see generate-migrate-test.js); tests that need them
// pass without checking anything when snapshots.js is missing. Data for the 'current' era is written by this run.
// Terms: '%1C' is the file that lists all data files; a "tombstoned" file is listed there with a falsy value;
// "mislocated" keys are stored in a file they do not belong in; "orphans" are files missing from the list.
let Gun;
let root;

(function () {
	let env;
	if (typeof global !== 'undefined') {
		env = global;
	}
	if (typeof window !== 'undefined') {
		env = window;
	}
	root = env.window ? env.window : global;
	if (root.Gun) {
		root.Gun = root.Gun;
		root.Gun.TESTING = true;
	} else {
		root.Gun = require('../../gun');
		root.Gun.TESTING = true;
		require('../../lib/store');
		require('../../lib/rfs');
		require('../../lib/radmigtmp');
	}

	try {
		const expect = (global.expect = require('../expect'));
	} catch (e) {}
})(this);

(function () {
	let currentSnapPromise;
	let CURRENT_SNAP;
	let storeSeq;
	let spawnProcess;
	let execFileProcess;
	let rfsModule;
	let osModule;
	let pathModule;
	let fsModule;
	let SNAPSHOTS;
	let isBrowser;
	Gun = root.Gun;

	const Radix = (Gun.window && Gun.window.Radix) || require('../../lib/radix');
	const Radisk = (Gun.window && Gun.window.Radisk) || require('../../lib/radisk');

	describe('Upgrade & corruption recovery (0.2020.1241)', function () {
		this.timeout(1000 * 15);
		let testSeq = 0;

		it('rebuilds corrupted %1C directory (truncated JSON & non-object root) without crashing', (done) => {
			function runCase(badDirRaw, next) {
				const rawFiles = {};
				const dirKey = encodeURIComponent(String.fromCharCode(28));
				rawFiles[dirKey] = badDirRaw;
				rawFiles['!'] = JSON.stringify({ a_1: { '': 'alpha' } });
				rawFiles.p500 = JSON.stringify({ p501: { '': 'bravo' } });
				const dir = 'rad_mig_bad_dir_' + ++testSeq;
				const store = {
					get: function (file, callback) {
						setTimeout(() => {
							callback(null, rawFiles[file]);
						}, 2);
					},
					put: function (file, content, callback) {
						setTimeout(() => {
							rawFiles[file] = content;
							callback(null, 1);
						}, 2);
					},
					list: function (onFile) {
						Object.keys(rawFiles).forEach((file) => {
							onFile(file);
						});
						onFile();
					}
				};
				const rad = Radisk({ file: dir, chunk: 500, until: 1, store, corruptedFile: false });
				rad('a_1', (err1, value1) => {
					rad('p501', (err2, value2) => {
						expect(err1).to.not.be.ok();
						expect(err2).to.not.be.ok();
						expect(value1).to.be('alpha');
						expect(value2).to.be('bravo');
						expect(rad.corrupted).to.be.ok();
						expect(rad.corrupted.totalCorrupted).to.be.above(0);
						expect(rad.corrupted.repaired[String.fromCharCode(28)]).to.be.ok();
						expect(JSON.parse(rawFiles[dirKey]).p500).to.be.ok();
						next();
					});
				});
			}

			runCase('{broken', () => {
				runCase('null', done);
			});
		});

		it('quarantines corrupt chunks and persists old_<name>_corrupted across restarts', (done) => {
			let quarantineDir;
			let corruptPath;
			let fs;
			let rad1;
			let dirKey;
			let dir;
			if (Gun.window) {
				const rawFiles = {};
				dir = 'rad_mig_browser_persist_' + ++testSeq;
				const storageKey = 'old_' + dir + '_corrupted';
				try {
					if (Gun.window.localStorage) {
						Gun.window.localStorage.removeItem(storageKey);
					}
				} catch (e) {}
				dirKey = encodeURIComponent(String.fromCharCode(28));
				rawFiles[dirKey] = JSON.stringify({ '!': { '': 1 }, p500: { '': 1 }, p800: { '': 1 } });
				rawFiles['!'] = JSON.stringify({ a_1: { '': 'ok_a' } });
				rawFiles.p500 = '{bad_json';
				rawFiles.p800 = JSON.stringify({ p801: { '': 'ok_p801' } });
				const store = {
					get: function (file, callback) {
						setTimeout(() => {
							callback(null, rawFiles[file]);
						}, 2);
					},
					put: function (file, content, callback) {
						setTimeout(() => {
							rawFiles[file] = content;
							callback(null, 1);
						}, 2);
					},
					list: function (onFile) {
						Object.keys(rawFiles).forEach((file) => {
							onFile(file);
						});
						onFile();
					}
				};
				rad1 = Radisk({ file: dir, chunk: 500, until: 1, store });
				rad1('a_1', (err1, value1) => {
					expect(value1).to.be('ok_a');
					rad1('p501', (err2, value2) => {
						expect(err2).to.not.be.ok();
						expect(value2).to.be(undefined);
						rad1('p801', (err3, value3) => {
							expect(value3).to.be('ok_p801');
							expect(rad1.corrupted.restarts).to.be(1);
							expect(rad1.corrupted.corrupted.p500).to.be.ok();

							delete Radisk.has[dir];
							const currentDir = JSON.parse(rawFiles[dirKey]);
							currentDir.p900 = { '': 1 };
							rawFiles[dirKey] = JSON.stringify(currentDir);
							rawFiles.p900 = '{bad_900';

							const rad2 = Radisk({ file: dir, chunk: 500, until: 1, store });
							rad2('p901', (err4, value4) => {
								expect(err4).to.not.be.ok();
								expect(value4).to.be(undefined);
								expect(rad2.corrupted.restarts).to.be(2);
								expect(rad2.corrupted.corrupted.p500).to.be.ok();
								expect(rad2.corrupted.corrupted.p900).to.be.ok();
								try {
									if (Gun.window.localStorage) {
										Gun.window.localStorage.removeItem(storageKey);
									}
								} catch (e) {}
								done();
							});
						});
					});
				});
				return;
			}

			fs = require('fs');
			const path = require('path');
			const osModule = require('os');
			const RFS = require('../../lib/rfs');

			dir = fs.mkdtempSync(path.join(osModule.tmpdir(), 'rad-corrupt-persist-'));
			corruptPath = path.join(path.dirname(dir), 'old_' + path.basename(dir) + '_corrupted');
			quarantineDir = corruptPath + '.files';
			function cleanUp() {
				delete Radisk.has[dir];
				try {
					fs.rmSync(dir, { recursive: true, force: true });
				} catch (e) {}
				try {
					fs.rmSync(quarantineDir, { recursive: true, force: true });
				} catch (e) {}
				try {
					if (fs.existsSync(corruptPath)) {
						fs.unlinkSync(corruptPath);
					}
				} catch (e) {}
			}

			try {
				dirKey = encodeURIComponent(String.fromCharCode(28));
				const dirTree = { '!': { '': 1 }, p500: { '': 1 }, p600: { '': 1 }, p800: { '': 1 } };
				fs.writeFileSync(path.join(dir, dirKey), JSON.stringify(dirTree));
				fs.writeFileSync(path.join(dir, '!'), JSON.stringify({ a_1: { '': 'ok_a' } }));
				fs.writeFileSync(path.join(dir, 'p500'), '{bad_json');
				fs.writeFileSync(
					path.join(dir, 'p600'),
					String.fromCharCode(31) + '#broken' + String.fromCharCode(31)
				);
				fs.writeFileSync(path.join(dir, 'p800'), JSON.stringify({ p801: { '': 'ok_p801' } }));

				const options1 = { file: dir, chunk: 500, until: 1 };
				options1.store = RFS(options1);
				rad1 = Radisk(options1);

				rad1('a_1', (err1, value1) => {
					expect(err1).to.not.be.ok();
					expect(value1).to.be('ok_a');
					rad1('p501', (err2, value2) => {
						expect(err2).to.not.be.ok();
						expect(value2).to.be(undefined);
						rad1('p601', (err3, value3) => {
							expect(err3).to.not.be.ok();
							expect(value3).to.be(undefined);
							rad1('p801', (err4, value4) => {
								expect(err4).to.not.be.ok();
								expect(value4).to.be('ok_p801');
								rad1('p550', 'new_ok', (err5) => {
									expect(err5).to.not.be.ok();
									expect(fs.existsSync(corruptPath)).to.be(true);
									const report1 = JSON.parse(fs.readFileSync(corruptPath, 'utf8'));
									expect(report1.restarts).to.be(1);
									expect(report1.totalCorrupted >= 1).to.be(true);
									expect(report1.corrupted.p500).to.be.ok();
									expect(report1.corrupted.p500.quarantined).to.be.ok();
									expect(fs.existsSync(report1.corrupted.p500.quarantined)).to.be(true);

									// Restart #2: inject another corrupt chunk 'p900'
									delete Radisk.has[dir];
									const currentDir = JSON.parse(fs.readFileSync(path.join(dir, dirKey), 'utf8'));
									currentDir.p900 = { '': 1 };
									fs.writeFileSync(path.join(dir, dirKey), JSON.stringify(currentDir));
									fs.writeFileSync(path.join(dir, 'p900'), '{bad_900');

									const options2 = { file: dir, chunk: 500, until: 1 };
									options2.store = RFS(options2);
									const rad2 = Radisk(options2);
									rad2('p901', (err6, value6) => {
										expect(err6).to.not.be.ok();
										expect(value6).to.be(undefined);
										rad2('p550', (err7, value7) => {
											expect(err7).to.not.be.ok();
											expect(value7).to.be('new_ok');
											const report2 = JSON.parse(fs.readFileSync(corruptPath, 'utf8'));
											expect(report2.restarts).to.be(2);
											expect(report2.corrupted.p500).to.be.ok();
											expect(report2.corrupted.p900).to.be.ok();
											cleanUp();
											done();
										});
									});
								});
							});
						});
					});
				});
			} catch (err) {
				cleanUp();
				done(err);
			}
		});

		it('self-heals legacy mislocated keys, YSON undefined branches, and preserves newer HAM timestamps', (done) => {
			const rawFiles = {};
			const dirKey = encodeURIComponent(String.fromCharCode(28));
			rawFiles[dirKey] = JSON.stringify({ '!': { '': 1 }, p500: { '': 1 } });
			rawFiles['!'] = JSON.stringify({
				a_1: { '': 'ok_a1' },
				undefined: { garbage: { '': 'dropped_yson' } },
				p600: { '': { ':': 'older_val', '>': 100 } },
				p700: { '': { ':': 'rescued_val', '>': 150 } }
			});
			rawFiles.p500 = JSON.stringify({
				p600: { '': { ':': 'newer_val', '>': 200 } }
			});

			const dir = 'rad_mig_selfheal_' + ++testSeq;
			const store = {
				get: function (file, callback) {
					setTimeout(() => {
						callback(null, rawFiles[file]);
					}, 2);
				},
				put: function (file, content, callback) {
					setTimeout(() => {
						rawFiles[file] = content;
						callback(null, 1);
					}, 2);
				},
				list: function (onFile) {
					Object.keys(rawFiles).forEach((file) => {
						onFile(file);
					});
					onFile();
				}
			};
			const rad = Radisk({ file: dir, chunk: 4096, until: 1, store, corruptedFile: false });

			rad('a_2', 'ok_a2', (err) => {
				expect(err).to.not.be.ok();
				delete Radisk.has[dir];
				const rad2 = Radisk({ file: dir, chunk: 4096, until: 1, store, corruptedFile: false });
				rad2('a_1', (err1, value1) => {
					rad2('a_2', (err2, value2) => {
						rad2('p600', (err3, value3) => {
							rad2('p700', (err4, value4) => {
								expect(err1).to.not.be.ok();
								expect(err2).to.not.be.ok();
								expect(err3).to.not.be.ok();
								expect(err4).to.not.be.ok();
								expect(value1).to.be('ok_a1');
								expect(value2).to.be('ok_a2');
								expect(value3).to.be.eql({ ':': 'newer_val', '>': 200 });
								expect(value4).to.be.eql({ ':': 'rescued_val', '>': 150 });
								const rootFileTree = JSON.parse(rawFiles['!']);
								expect('undefined' in rootFileTree).to.be(false);
								expect('p600' in rootFileTree).to.be(false);
								expect('p700' in rootFileTree).to.be(false);
								expect(rad.corrupted).to.be.ok();
								expect(rad.corrupted.totalRepaired).to.be.above(0);
								done();
							});
						});
					});
				});
			});
		});

		it('skips corrupted Gun property values in lib/store.js without dropping healthy properties of the node', (done) => {
			const rawFiles = {};
			const ESCAPE = String.fromCharCode(27);
			const dirKey = encodeURIComponent(String.fromCharCode(28));
			rawFiles[dirKey] = JSON.stringify({ '!': { '': 1 } });
			const tree = {};
			tree['badnode_people' + ESCAPE] = {
				a: { '': { ':': 'alice', '>': 100 } },
				b: { '': { ':': 'bob', '>': 100 } },
				c: { '': { ':': 'carol', '>': 100 } },
				bad_nostate: { '': { ':': 'corrupt1' } },
				bad_array: { '': { ':': [1, 2, 3], '>': 100 } }
			};
			rawFiles['!'] = JSON.stringify(tree);

			const dir = 'rad_mig_storeprop_' + ++testSeq;
			const store = {
				get: function (file, callback) {
					setTimeout(() => {
						callback(null, rawFiles[file]);
					}, 2);
				},
				put: function (file, content, callback) {
					setTimeout(() => {
						rawFiles[file] = content;
						callback(null, 1);
					}, 2);
				},
				list: function (onFile) {
					Object.keys(rawFiles).forEach((file) => {
						onFile(file);
					});
					onFile();
				}
			};
			const prevTesting = Gun.TESTING;
			Gun.TESTING = false;
			let freshGun;
			try {
				freshGun = Gun({
					file: dir,
					store,
					rfs: false,
					radisk: true,
					localStorage: false,
					axe: false,
					peers: [],
					corruptedFile: false
				});
			} finally {
				Gun.TESTING = prevTesting;
			}
			freshGun.get('badnode_people').once((data) => {
				expect(data).to.be.ok();
				expect(data.a).to.be('alice');
				expect(data.b).to.be('bob');
				expect(data.c).to.be('carol');
				expect(data.bad_nostate).to.be(undefined);
				expect(data.bad_array).to.be(undefined);
				const instance = Radisk.has[dir];
				expect(instance.corrupted).to.be.ok();
				expect(instance.corrupted.totalCorrupted >= 2).to.be(true);
				done();
			});
		});

		it('rfs ignores stray .tmp files, dotfiles, and subdirectories during store.list & recovery', (done) => {
			let corruptPath;
			let dir;
			let fs;
			if (Gun.window) {
				return done();
			}
			fs = require('fs');
			const path = require('path');
			const osModule = require('os');
			const RFS = require('../../lib/rfs');

			dir = fs.mkdtempSync(path.join(osModule.tmpdir(), 'rad-rfs-stray-'));
			corruptPath = path.join(path.dirname(dir), 'old_' + path.basename(dir) + '_corrupted');
			function cleanUp() {
				delete Radisk.has[dir];
				try {
					fs.rmSync(dir, { recursive: true, force: true });
				} catch (e) {}
				try {
					if (fs.existsSync(corruptPath)) {
						fs.unlinkSync(corruptPath);
					}
				} catch (e) {}
			}

			try {
				fs.writeFileSync(path.join(dir, '!'), JSON.stringify({ hello: { '': 'world' } }));
				fs.writeFileSync(path.join(dir, 'orphan.tmp'), '{not_valid');
				fs.writeFileSync(path.join(dir, '.DS_Store'), 'junk');
				fs.mkdirSync(path.join(dir, 'nested_dir'));

				const opt = { file: dir, chunk: 500, until: 1 };
				opt.store = RFS(opt);
				const rad = Radisk(opt);
				rad('hello', (err, value) => {
					expect(err).to.not.be.ok();
					expect(value).to.be('world');
					const listKeys = [];
					Radix.map(rad.list, (value, key) => {
						if (value) {
							listKeys.push(key);
						}
					});
					expect(listKeys.indexOf('orphan.tmp')).to.be(-1);
					expect(listKeys.indexOf('.DS_Store')).to.be(-1);
					expect(listKeys.indexOf('nested_dir')).to.be(-1);
					cleanUp();
					done();
				});
			} catch (err) {
				cleanUp();
				done(err);
			}
		});

		it('disables migration fast-path automatically on brand-new stores and after legacy files are verified/rewritten', (done) => {
			// Part A: brand-new empty store disables mig.check immediately on init
			const freshFiles = {};
			const freshStore = {
				get: function (file, callback) {
					setTimeout(() => {
						callback(null, freshFiles[file]);
					}, 2);
				},
				put: function (file, content, callback) {
					setTimeout(() => {
						freshFiles[file] = content;
						callback(null, 1);
					}, 2);
				},
				list: function (onFile) {
					Object.keys(freshFiles).forEach((file) => {
						onFile(file);
					});
					onFile();
				}
			};
			const freshRad = Radisk({
				file: 'rad_mig_fast_fresh_' + ++testSeq,
				chunk: 500,
				until: 1,
				store: freshStore
			});
			freshRad('hello', 'world', (err) => {
				expect(err).to.not.be.ok();
				expect(freshRad.mig).to.be.ok();
				expect(freshRad.mig.check).to.be(false);

				// Part B: upgraded store starts with mig.check=true and flips to false once all existing files are verified/rewritten
				const legacyFiles = {};
				const dirKey = encodeURIComponent(String.fromCharCode(28));
				legacyFiles[dirKey] = JSON.stringify({ '!': { '': 1 }, p500: { '': 1 } });
				legacyFiles['!'] = JSON.stringify({ a_1: { '': 'v1' } });
				legacyFiles.p500 = JSON.stringify({ p501: { '': 'v2' } });
				const legacyStore = {
					get: function (file, callback) {
						setTimeout(() => {
							callback(null, legacyFiles[file]);
						}, 2);
					},
					put: function (file, content, callback) {
						setTimeout(() => {
							legacyFiles[file] = content;
							callback(null, 1);
						}, 2);
					},
					list: function (onFile) {
						Object.keys(legacyFiles).forEach((file) => {
							onFile(file);
						});
						onFile();
					}
				};
				const legacyRad = Radisk({
					file: 'rad_mig_fast_leg_' + ++testSeq,
					chunk: 500,
					until: 1,
					store: legacyStore
				});
				legacyRad('a_1', (err1, value1) => {
					expect(err1).to.not.be.ok();
					expect(value1).to.be('v1');
					expect(legacyRad.mig.check).to.be(true);
					legacyRad('a_2', 'w1', (err2) => {
						expect(err2).to.not.be.ok();
						expect(legacyRad.mig.check).to.be(true);
						legacyRad('p502', 'w2', (err3) => {
							expect(err3).to.not.be.ok();
							expect(legacyRad.mig.check).to.be(false);
							done();
						});
					});
				});
			});
		});

		it('operates safely when migration hooks are disabled (opt.migrate: false)', (done) => {
			const rawFiles = {};
			const dirKey = encodeURIComponent(String.fromCharCode(28));
			rawFiles[dirKey] = '{broken_dir';
			rawFiles['!'] = JSON.stringify({ a_1: { '': 'alpha' } });
			rawFiles.p500 = '{bad_chunk';
			rawFiles.p800 = JSON.stringify({ p801: { '': 'charlie' } });
			const store = {
				get: function (file, callback) {
					setTimeout(() => {
						callback(null, rawFiles[file]);
					}, 2);
				},
				put: function (file, content, callback) {
					setTimeout(() => {
						rawFiles[file] = content;
						callback(null, 1);
					}, 2);
				},
				list: function (onFile) {
					Object.keys(rawFiles).forEach((file) => {
						onFile(file);
					});
					onFile();
				}
			};
			const rad = Radisk({ file: 'rad_nomig_' + ++testSeq, chunk: 500, until: 1, store, migrate: false });
			expect(rad.mig).to.not.be.ok();
			rad('a_1', (err1, value1) => {
				expect(err1).to.not.be.ok();
				expect(value1).to.be('alpha');
				rad('p501', (err2, value2) => {
					expect(err2).to.not.be.ok();
					expect(value2).to.be(undefined);
					rad('p801', (err3, value3) => {
						expect(err3).to.not.be.ok();
						expect(value3).to.be('charlie');
						rad('p550', 'recovered', (err4) => {
							expect(err4).to.not.be.ok();
							expect(rad.corrupted).to.be(undefined);
							rad('p550', (err5, value5) => {
								expect(err5).to.not.be.ok();
								expect(value5).to.be('recovered');
								done();
							});
						});
					});
				});
			});
		});

		it('reconciles orphaned chunks in store.list, preserves tombstoned dir entries, and omits old_*_corrupted file when cleanly repaired', (done) => {
			const ESCAPE = String.fromCharCode(27);
			const DIRECTORY_CHAR = String.fromCharCode(28);
			const dirKey = encodeURIComponent(DIRECTORY_CHAR);
			const rawFiles = {};
			rawFiles[dirKey] = JSON.stringify({ '!': { '': 1 }, p600: { '': 0 } });
			rawFiles['!'] = JSON.stringify({ a_1: { '': 'alpha' } });
			rawFiles.p500 = JSON.stringify({ p501: { '': 'rescued' } });
			rawFiles['p93%1Bname'] = JSON.stringify({ p94: { '': 'esc_rescued' } });
			rawFiles.p600 = '{still_corrupt_tombstoned';

			const getCalls = {};
			const dir = 'rad_mig_orphan_reconcile_' + ++testSeq;
			const store = {
				get: function (file, callback) {
					getCalls[file] = (getCalls[file] || 0) + 1;
					setTimeout(() => {
						callback(null, rawFiles[file]);
					}, 2);
				},
				put: function (file, content, callback) {
					setTimeout(() => {
						rawFiles[file] = content;
						callback(null, 1);
					}, 2);
				},
				list: function (onFile) {
					Object.keys(rawFiles).forEach((file) => {
						onFile(file);
					});
					onFile();
				}
			};

			const rad = Radisk({ file: dir, chunk: 500, until: 1, store });
			rad('p501', (err1, value1) => {
				expect(err1).to.not.be.ok();
				expect(value1).to.be('rescued');
				rad('p94', (err2, value2) => {
					expect(err2).to.not.be.ok();
					expect(value2).to.be('esc_rescued');
					rad('p601', (err3, value3) => {
						let corruptPath;
						let tempDir;
						let fs;
						expect(err3).to.not.be.ok();
						expect(value3).to.be(undefined);
						expect(getCalls.p600).to.be(undefined);

						const savedDir = Radix();
						savedDir.$ = JSON.parse(rawFiles[dirKey]);
						expect(savedDir('p500')).to.be(1);
						expect(savedDir.unit).to.be(1);
						expect(savedDir('p93' + ESCAPE + 'name')).to.be(1);
						expect(savedDir.unit).to.be(1);
						expect(savedDir('p600')).to.be(0);
						expect(savedDir.unit).to.be(1);
						expect(rad.corrupted).to.be.ok();
						expect(rad.corrupted.totalRepaired >= 1).to.be(true);
						expect(rad.corrupted.totalCorrupted).to.be(0);

						if (Gun.window) {
							return done();
						}

						fs = require('fs');
						const path = require('path');
						const osModule = require('os');
						const RFS = require('../../lib/rfs');
						tempDir = fs.mkdtempSync(path.join(osModule.tmpdir(), 'rad-orphan-rfs-'));
						corruptPath = path.join(path.dirname(tempDir), 'old_' + path.basename(tempDir) + '_corrupted');
						function cleanUp() {
							delete Radisk.has[tempDir];
							try {
								fs.rmSync(tempDir, { recursive: true, force: true });
							} catch (e) {}
							try {
								if (fs.existsSync(corruptPath)) {
									fs.unlinkSync(corruptPath);
								}
							} catch (e) {}
						}
						try {
							fs.writeFileSync(
								path.join(tempDir, dirKey),
								JSON.stringify({ '!': { '': 1 }, p600: { '': 0 } })
							);
							fs.writeFileSync(path.join(tempDir, '!'), JSON.stringify({ a_1: { '': 'alpha' } }));
							fs.writeFileSync(path.join(tempDir, 'p500'), JSON.stringify({ p501: { '': 'rescued_rfs' } }));
							fs.writeFileSync(path.join(tempDir, 'p600'), '{still_corrupt_tombstoned');

							const opt = { file: tempDir, chunk: 500, until: 1 };
							opt.store = RFS(opt);
							const radRfs = Radisk(opt);
							radRfs('p501', (err1, value1) => {
								expect(err1).to.not.be.ok();
								expect(value1).to.be('rescued_rfs');
								radRfs('p601', (err2, value2) => {
									expect(err2).to.not.be.ok();
									expect(value2).to.be(undefined);
									expect(radRfs.corrupted).to.be.ok();
									expect(radRfs.corrupted.totalRepaired >= 1).to.be(true);
									expect(radRfs.corrupted.totalCorrupted).to.be(0);
									expect(fs.existsSync(corruptPath)).to.be(false);
									cleanUp();
									done();
								});
							});
						} catch (err) {
							cleanUp();
							done(err);
						}
					});
				});
			});
		});
	});

	isBrowser = !!Gun.window;
	SNAPSHOTS = null;
	try {
		SNAPSHOTS = require('./old/snapshots');
	} catch (e) {}
	if (!SNAPSHOTS && isBrowser) {
		SNAPSHOTS = Gun.window.RAD_OLD_SNAPSHOTS || null;
	}

	const HISTORICAL_ERAS = ['0.2019.627', '0.2019.1228', '0.2020.421', '0.2020.1241'];
	const ALL_ERAS = HISTORICAL_ERAS.concat(['current']);
	const JSON_ERAS = ['0.2019.1228', '0.2020.421', '0.2020.1241', 'current'];
	const DIRTY_ERAS = ['0.2019.627-dirty', '0.2019.1228-dirty', '0.2020.421-dirty', '0.2020.1241-dirty'];

	if (!isBrowser) {
		fsModule = require('fs');
		pathModule = require('path');
		osModule = require('os');
		rfsModule = require('../../lib/rfs');
		execFileProcess = require('child_process').execFile;
		spawnProcess = require('child_process').spawn;
	}

	// Zero-pads a number to two digits, as used in the fixture ids (p00..p23).
	function padToTwoDigits(number) {
		return (number < 10 ? '0' : '') + number;
	}

	// Deletes a file or folder recursively; ignores errors and does nothing in browsers.
	function rmTree(targetPath) {
		if (!targetPath || !fsModule || !fsModule.existsSync(targetPath)) {
			return;
		}
		if (fsModule.rmSync) {
			try {
				fsModule.rmSync(targetPath, { recursive: true, force: true });
				return;
			} catch (e) {}
		}
		const stats = fsModule.statSync(targetPath);
		if (stats.isDirectory()) {
			const entries = fsModule.readdirSync(targetPath);
			for (let i = 0; i < entries.length; i++) {
				rmTree(pathModule.join(targetPath, entries[i]));
			}
			try {
				fsModule.rmdirSync(targetPath);
			} catch (e) {}
		} else {
			try {
				fsModule.unlinkSync(targetPath);
			} catch (e) {}
		}
	}

	function cloneFiles(obj) {
		const result = {};
		const keys = Object.keys(obj || {});
		for (let i = 0; i < keys.length; i++) {
			result[keys[i]] = obj[keys[i]];
		}
		return result;
	}

	function cloneProps(obj) {
		const result = {};
		const keys = Object.keys(obj || {});
		for (let i = 0; i < keys.length; i++) {
			result[keys[i]] = obj[keys[i]];
		}
		return result;
	}

	// Seeded pseudo random generator (mulberry32), so that a fuzz failure can be reproduced.
	function makeRng(seed) {
		let state = seed >>> 0;
		return function () {
			state = (state + 0x6d2b79f5) | 0;
			let mixed = Math.imul
				? Math.imul(state ^ (state >>> 15), 1 | state)
				: ((state ^ (state >>> 15)) * (1 | state)) | 0;
			mixed =
				(mixed +
					(Math.imul
						? Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)
						: ((mixed ^ (mixed >>> 7)) * (61 | mixed)) | 0)) ^
				mixed;
			return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
		};
	}

	function repeatStr(text, count) {
		let result = '';
		for (let i = 0; i < count; i++) {
			result += text;
		}
		return result;
	}

	// Opens GUN with Gun.TESTING off, because these tests need the normal storage behaviour.
	function openGun(options) {
		const prev = Gun.TESTING;
		Gun.TESTING = false;
		try {
			return Gun(options);
		} finally {
			Gun.TESTING = prev;
		}
	}

	// Forgets the cached Radisk and file store for a folder, to simulate a process restart.
	function resetInstanceCache(dir) {
		delete Radisk.has[dir];
		if (rfsModule) {
			delete rfsModule[dir];
		}
	}

	// Resolves with a copy of the node once it is loaded and passes `check`; rejects after timeoutMs (default 4 s).
	function readOne(gun, soul, check, timeoutMs) {
		return new Promise((resolve, reject) => {
			let done = false;
			const timer = setTimeout(() => {
				if (done) {
					return;
				}
				done = true;
				reject(new Error('Timeout reading ' + soul));
			}, timeoutMs || 4000);
			gun.get(soul).on((value, key, msg, listener) => {
				if (done || !value || (check && !check(value))) {
					return;
				}
				done = true;
				clearTimeout(timer);
				if (listener) {
					listener.off();
				}
				resolve(cloneProps(value));
			});
		});
	}

	// Writes a node and resolves on its acknowledgement; rejects on an error or after 4 s.
	function putAck(gun, soul, value) {
		return new Promise((resolve, reject) => {
			let settled = false;
			const timer = setTimeout(() => {
				if (settled) {
					return;
				}
				settled = true;
				reject(new Error('Timeout writing ' + soul));
			}, 4000);
			gun.get(soul).put(value, (ack) => {
				if (settled) {
					return;
				}
				settled = true;
				clearTimeout(timer);
				if (ack && ack.err) {
					reject(new Error(ack.err));
					return;
				}
				resolve(ack);
			});
		});
	}

	storeSeq = 0;
	// Asynchronous in-memory store over a { file name: content } object.
	function makeMemStore(rawFiles) {
		return {
			get: function (file, callback) {
				const has = Object.prototype.hasOwnProperty.call(rawFiles, file);
				setTimeout(() => {
					callback(null, has ? rawFiles[file] : undefined);
				}, 1);
			},
			put: function (file, content, callback) {
				setTimeout(() => {
					rawFiles[file] = content;
					callback(null, 1);
				}, 1);
			},
			list: function (onFile) {
				const keys = Object.keys(rawFiles);
				for (let i = 0; i < keys.length; i++) {
					onFile(keys[i]);
				}
				onFile();
			}
		};
	}

	CURRENT_SNAP = null;
	currentSnapPromise = null;
	// Builds, once, a fixture written by the code under test, with the same dataset as the historical fixtures.
	function ensureCurrentSnapshot() {
		if (CURRENT_SNAP) {
			return Promise.resolve(CURRENT_SNAP);
		}
		if (currentSnapPromise) {
			return currentSnapPromise;
		}
		currentSnapPromise = (function () {
			const rawFiles = {};
			const dir = 'rad_mig_current_base_' + ++storeSeq;
			const store = makeMemStore(rawFiles);
			const gun = openGun({
				file: dir,
				chunk: 1024,
				until: 1,
				store,
				rfs: false,
				radisk: true,
				localStorage: false,
				multicast: false,
				axe: false,
				peers: [],
				corruptedFile: false
			});
			const writes = [];
			const peopleIndex = {};
			for (let i = 0; i < 24; i++) {
				const id = 'p' + padToTwoDigits(i);
				const nextId = 'p' + padToTwoDigits((i + 1) % 24);
				const adjacency = {};
				for (let e = 1; e <= 3; e++) {
					const target = 'p' + padToTwoDigits((i + e) % 24);
					adjacency[target] = { '#': target };
				}
				peopleIndex[id] = { '#': id };
				writes.push(
					putAck(gun, id, {
						name: 'Person_' + i,
						age: 20 + i,
						ok: i % 2 === 0,
						empty: null,
						ratio: i + 0.5,
						tricky: 'line1\nline2\t"q"\u001fc\\end',
						link: { '#': nextId }
					})
				);
				writes.push(putAck(gun, id + '/knows', adjacency));
			}
			writes.push(putAck(gun, 'people', peopleIndex));
			writes.push(
				putAck(gun, 'special/key*with%chars', {
					val: 'star%2A&pct%1B',
					unicode: 'caf\u00e9 \ud83d\ude80 \u65e5\u672c\u8a9e',
					zero: 0,
					falsy: false,
					emptyStr: ''
				})
			);
			writes.push(putAck(gun, 'config/app', { theme: 'dark', limit: 42, era: 'current' }));
			return Promise.all(writes)
				.then(() => {
					return new Promise((resolve) => {
						setTimeout(resolve, 30);
					});
				})
				.then(() => {
					delete Radisk.has[dir];
					CURRENT_SNAP = {
						meta: { era: 'current', kind: 'standard', count: 24, edges: 3, seaPub: null },
						files: cloneFiles(rawFiles)
					};
					return CURRENT_SNAP;
				});
		})();
		return currentSnapPromise;
	}

	function getSnapshot(era) {
		if (era === 'current') {
			return CURRENT_SNAP;
		}
		return SNAPSHOTS && SNAPSHOTS[era];
	}

	// Prepares a private copy of a fixture (temp folder on Node, in-memory store in browsers). mutateFiles(files, dir)
	// may damage it first; setting a file to null leaves it out.
	// Returns { meta, dir, cPath, gunOpts(extra), assertCorruptFileExists(expected), cleanUp }, where cPath is where
	// Radisk records data it could not parse (a file path, or a localStorage key in browsers).
	function setupSnapshotEnv(era, mutateFiles) {
		const snapshot = getSnapshot(era);
		if (!snapshot) {
			throw new Error('Missing snapshot for era: ' + era);
		}
		if (!isBrowser) {
			if (era !== 'current') {
				const sourceDir =
					era === 'old2020json'
						? pathModule.join(__dirname, 'old2020json')
						: pathModule.join(__dirname, 'old', era);
				if (!fsModule.existsSync(sourceDir)) {
					throw new Error('Missing on-disk snapshot dir: ' + sourceDir);
				}
				const dirEntries = fsModule.readdirSync(sourceDir).sort();
				const snapKeys = Object.keys(snapshot.files).sort();
				expect(
					dirEntries.filter((fileName) => {
						return fileName[0] !== '.' && fileName.slice(-4) !== '.tmp';
					})
				).to.eql(snapKeys);
			}

			const dir = fsModule.mkdtempSync(
				pathModule.join(osModule.tmpdir(), 'rad-mig-' + era.replace(/[^a-z0-9]/gi, '_') + '-')
			);
			const corruptPath = pathModule.join(
				pathModule.dirname(dir),
				'old_' + pathModule.basename(dir) + '_corrupted'
			);
			const files = cloneFiles(snapshot.files);
			if (mutateFiles) {
				mutateFiles(files, dir);
			}
			const fileNames = Object.keys(files);
			for (let i = 0; i < fileNames.length; i++) {
				const fileName = fileNames[i];
				const content = files[fileName];
				if (content === null || content === undefined) {
					continue;
				}
				fsModule.writeFileSync(pathModule.join(dir, fileName), content, 'utf8');
			}
			return {
				meta: snapshot.meta,
				dir,
				cPath: corruptPath,
				gunOpts: function (extra) {
					const options = {
						file: dir,
						chunk: 1024,
						until: 1,
						radisk: true,
						localStorage: false,
						multicast: false,
						axe: false,
						peers: []
					};
					if (extra) {
						const extraKeys = Object.keys(extra);
						for (let keyIndex = 0; keyIndex < extraKeys.length; keyIndex++) {
							options[extraKeys[keyIndex]] = extra[extraKeys[keyIndex]];
						}
					}
					return options;
				},
				assertCorruptFileExists: function (expected) {
					expect(fsModule.existsSync(corruptPath)).to.be(expected);
					if (expected) {
						const report = JSON.parse(fsModule.readFileSync(corruptPath, 'utf8'));
						expect(report.totalCorrupted).to.be.above(0);
						return report;
					}
					return null;
				},
				cleanUp: function () {
					resetInstanceCache(dir);
					rmTree(dir);
					rmTree(corruptPath + '.files');
					try {
						if (fsModule.existsSync(corruptPath)) {
							fsModule.unlinkSync(corruptPath);
						}
					} catch (e) {}
				}
			};
		}

		const storeName = 'rad_mig_snap_' + era + '_' + ++storeSeq;
		const storageKey = 'old_' + storeName + '_corrupted';
		try {
			if (Gun.window.localStorage) {
				Gun.window.localStorage.removeItem(storageKey);
			}
		} catch (e) {}
		const memFiles = cloneFiles(snapshot.files);
		if (mutateFiles) {
			mutateFiles(memFiles, storeName);
		}
		const store = makeMemStore(memFiles);
		return {
			meta: snapshot.meta,
			dir: storeName,
			cPath: storageKey,
			gunOpts: function (extra) {
				const options = {
					file: storeName,
					chunk: 1024,
					until: 1,
					store,
					rfs: false,
					radisk: true,
					localStorage: false,
					multicast: false,
					axe: false,
					peers: []
				};
				if (extra) {
					const extraKeys = Object.keys(extra);
					for (let keyIndex = 0; keyIndex < extraKeys.length; keyIndex++) {
						options[extraKeys[keyIndex]] = extra[extraKeys[keyIndex]];
					}
				}
				return options;
			},
			assertCorruptFileExists: function (expected) {
				if (Gun.window && Gun.window.localStorage) {
					const rawReport = Gun.window.localStorage.getItem(storageKey);
					expect(!!rawReport).to.be(expected);
					return rawReport ? JSON.parse(rawReport) : null;
				}
				return null;
			},
			cleanUp: function () {
				resetInstanceCache(storeName);
				try {
					if (Gun.window.localStorage) {
						Gun.window.localStorage.removeItem(storageKey);
					}
				} catch (e) {}
			}
		};
	}

	// Checks that the whole standard dataset written by generate-migrate-test.js can be read.
	function verifyStandardDataset(gun, meta) {
		let chain = Promise.resolve();
		for (let i = 0; i < meta.count; i++) {
			(function (idx) {
				const id = 'p' + padToTwoDigits(idx);
				chain = chain.then(() => {
					return readOne(gun, id, (node) => {
						return (
							node.name === 'Person_' + idx &&
							typeof node.age !== 'undefined' &&
							typeof node.ok !== 'undefined' &&
							typeof node.empty !== 'undefined' &&
							typeof node.ratio !== 'undefined' &&
							typeof node.tricky !== 'undefined' &&
							!!node.link
						);
					}).then((node) => {
						expect(node.age).to.be(20 + idx);
						expect(node.ok).to.be(idx % 2 === 0);
						expect(node.empty).to.be(null);
						expect(node.ratio).to.be(idx + 0.5);
						expect(node.tricky).to.be('line1\nline2\t"q"\u001fc\\end');
						expect(node.link['#']).to.be('p' + padToTwoDigits((idx + 1) % meta.count));
						return readOne(gun, id + '/knows', (linksNode) => {
							for (let e = 1; e <= meta.edges; e++) {
								if (!linksNode['p' + padToTwoDigits((idx + e) % meta.count)]) {
									return false;
								}
							}
							return true;
						});
					});
				});
			})(i);
		}
		return chain
			.then(() => {
				return readOne(gun, 'people', (node) => {
					for (let personIndex = 0; personIndex < meta.count; personIndex++) {
						if (!node['p' + padToTwoDigits(personIndex)]) {
							return false;
						}
					}
					return true;
				});
			})
			.then(() => {
				return readOne(gun, 'special/key*with%chars', (node) => {
					return (
						node.val === 'star%2A&pct%1B' &&
						typeof node.unicode !== 'undefined' &&
						typeof node.zero !== 'undefined' &&
						typeof node.falsy !== 'undefined' &&
						typeof node.emptyStr !== 'undefined'
					);
				}).then((node) => {
					expect(node.unicode).to.be('caf\u00e9 \ud83d\ude80 \u65e5\u672c\u8a9e');
					expect(node.zero).to.be(0);
					expect(node.falsy).to.be(false);
					expect(node.emptyStr).to.be('');
				});
			})
			.then(() => {
				return readOne(gun, 'config/app', (node) => {
					return node.era === meta.era && node.theme === 'dark' && node.limit === 42;
				});
			})
			.then(() => {
				if (!meta.seaPub) {
					return;
				}
				return readOne(gun, '~@mig_alice', (node) => {
					return !!node['~' + meta.seaPub];
				}).then(() => {
					return readOne(gun, '~' + meta.seaPub, (node) => {
						return node.pub === meta.seaPub && !!node.auth && !!node.epub && !!node.profile;
					});
				});
			});
	}

	// Parses the pre-JSON RAD text format into a radix tree; returns null if it is malformed.
	function parseRadForAudit(rawFiles) {
		let value;
		let keyPart;
		let separator;
		const disk = Radix();
		separator = String.fromCharCode(31);
		function readToken(text) {
			if (!text) {
				return;
			}
			const i = text.indexOf(separator);
			if (!text[i]) {
				return;
			}
			const options = {};
			const decoded = Radisk.decode(text.slice(i), options);
			if (!options.i) {
				return;
			}
			return [text.slice(0, i), decoded, text.slice(i + options.i)];
		}
		let token = readToken(rawFiles);
		let keyParts = [];
		if (!token || token[1] !== 0) {
			return null;
		}
		while (token) {
			const previousLength = (token[2] || '').length;
			const i = token[1];
			token = readToken(token[2]) || '';
			if (token[0] === '#' && typeof token[1] === 'string') {
				keyPart = token[1];
				keyParts = keyParts.slice(0, i);
				if (i <= keyParts.length) {
					keyParts.push(keyPart);
				}
			} else {
				return null;
			}
			token = readToken(token[2]) || '';
			if (token[0] === '\n') {
				continue;
			}
			if (token[0] === '=' || token[0] === ':') {
				value = token[1];
			}
			if (keyPart !== undefined && value !== undefined) {
				disk(keyParts.join(''), value);
			}
			token = readToken(token[2]);
			if (token && (token[2] || '').length >= previousLength) {
				break;
			}
		}
		return disk;
	}

	// Writes a radix tree in the pre-JSON RAD text format.
	function encodeRadTree(rad) {
		let result = '';
		Radix.map(
			rad,
			(value, fullKey, keyPart, path) => {
				result +=
					Radisk.encode(path.length) +
					'#' +
					Radisk.encode(keyPart) +
					(value === undefined ? '' : ':' + Radisk.encode(value)) +
					'\n';
			},
			true
		);
		return result;
	}

	// Calls callback(value, key) for every value in a data file, in either format. Returns false if it cannot be parsed.
	function walkRawFileKeys(content, callback) {
		const separator = String.fromCharCode(31);
		if (!content) {
			return false;
		}
		if (content[0] === separator) {
			const disk = parseRadForAudit(content);
			if (!disk) {
				return false;
			}
			Radix.map(disk, callback);
			return true;
		}
		if (content[0] === '{') {
			try {
				const tree = JSON.parse(content);
				if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
					return false;
				}
				Radix.map(tree, callback);
				return true;
			} catch (e) {
				return false;
			}
		}
		return false;
	}

	// Inspects a data folder without GUN and counts mislocated and duplicate keys, orphans and unparsable files.
	function auditNodeDir(dir) {
		let nextChunk;
		let chunkName;
		let fileName;
		const entries = fsModule.readdirSync(dir).sort();
		const dirKeys = [];
		const listed = {};
		const dirFile = pathModule.join(dir, encodeURIComponent(String.fromCharCode(28)));
		if (fsModule.existsSync(dirFile)) {
			walkRawFileKeys(fsModule.readFileSync(dirFile, 'utf8'), (value, key) => {
				if (!value) {
					return;
				}
				let decodedKey = key;
				try {
					decodedKey = decodeURIComponent(key);
				} catch (e) {}
				dirKeys.push(decodedKey);
				listed[decodedKey] = 1;
			});
		}
		dirKeys.sort();
		let mislocated = 0;
		let duplicates = 0;
		let orphans = 0;
		let unparsable = 0;
		let dataFiles = 0;
		const seen = {};
		for (let fileIndex = 0; fileIndex < entries.length; fileIndex++) {
			fileName = entries[fileIndex];
			if (fileName === '%1C' || fileName[0] === '.' || fileName.slice(-4) === '.tmp') {
				continue;
			}
			const filePath = pathModule.join(dir, fileName);
			try {
				if (!fsModule.statSync(filePath).isFile()) {
					continue;
				}
			} catch (e) {
				continue;
			}
			dataFiles++;
			chunkName = fileName;
			try {
				chunkName = decodeURIComponent(fileName);
			} catch (e) {}
			if (fileName !== '!' && !listed[chunkName]) {
				orphans++;
			}
			nextChunk = null;
			for (let dirIndex = 0; dirIndex < dirKeys.length; dirIndex++) {
				if (dirKeys[dirIndex] > chunkName) {
					nextChunk = dirKeys[dirIndex];
					break;
				}
			}
			const ok = walkRawFileKeys(fsModule.readFileSync(filePath, 'utf8'), (value, key) => {
				if (seen[key]) {
					duplicates++;
				}
				seen[key] = fileName;
				if (nextChunk && key >= nextChunk) {
					mislocated++;
				}
			});
			if (!ok) {
				unparsable++;
			}
		}
		return {
			mislocatedKeys: mislocated,
			duplicateKeys: duplicates,
			orphans,
			unparsable,
			files: dataFiles
		};
	}

	describe('Real 2019, 2020 & current snapshots (test/rad/old/ & live)', function () {
		this.timeout(1000 * 35);

		before((done) => {
			ensureCurrentSnapshot().then(() => {
				done();
			}, done);
		});

		// Reads a clean fixture, adds enough data to force splits, and reads everything back after a restart.
		function runStandardEraUpgradeTest(era, done) {
			let finished;
			let env;
			if (era !== 'current' && !SNAPSHOTS) {
				return done();
			}
			env = setupSnapshotEnv(era);
			const meta = env.meta;
			finished = false;
			function finish(err) {
				if (finished) {
					return;
				}
				finished = true;
				env.cleanUp();
				done(err);
			}

			const gun1 = openGun(env.gunOpts());
			verifyStandardDataset(gun1, meta)
				.then(() => {
					env.assertCorruptFileExists(false);
					const writes = [putAck(gun1, 'p00', { name: 'Person_0_upgraded' })];
					for (let nodeIndex = 0; nodeIndex < 12; nodeIndex++) {
						writes.push(
							putAck(gun1, 'n' + padToTwoDigits(nodeIndex), {
								name: 'New_' + nodeIndex,
								seq: nodeIndex,
								payload: repeatStr('x', 80) + '_' + nodeIndex
							})
						);
					}
					return Promise.all(writes);
				})
				.then(() => {
					resetInstanceCache(env.dir);
					const gun2 = openGun(env.gunOpts());
					return readOne(gun2, 'p00', (node) => {
						return node.name === 'Person_0_upgraded' && node.age === 20 && typeof node.tricky !== 'undefined';
					})
						.then((person0) => {
							expect(person0.tricky).to.be('line1\nline2\t"q"\u001fc\\end');
							return readOne(gun2, 'p23', (node) => {
								return node.name === 'Person_23' && node.age === 43;
							});
						})
						.then(() => {
							let chain = Promise.resolve();
							for (let nodeIndex = 0; nodeIndex < 12; nodeIndex++) {
								(function (index) {
									chain = chain.then(() => {
										return readOne(gun2, 'n' + padToTwoDigits(index), (node) => {
											return node.name === 'New_' + index && node.seq === index && !!node.payload;
										});
									});
								})(nodeIndex);
							}
							return chain;
						})
						.then(() => {
							return readOne(gun2, 'config/app', (node) => {
								return node.era === meta.era;
							});
						})
						.then(() => {
							if (!isBrowser && era === 'current') {
								const audit = auditNodeDir(env.dir);
								expect(audit.unparsable).to.be(0);
								expect(audit.orphans).to.be(0);
								expect(audit.mislocatedKeys).to.be(0);
								expect(audit.duplicateKeys).to.be(0);
							}
							env.assertCorruptFileExists(false);
						});
				})
				.then(() => {
					finish();
				})
				.catch(finish);
		}

		it('upgrades, writes splits, and cold-restarts real 0.2019.627 (.rad format + %1B %1C)', (done) => {
			runStandardEraUpgradeTest('0.2019.627', done);
		});

		it('upgrades, writes splits, and cold-restarts real 0.2019.1228 (late-2019 JSON + %1B %1C + SEA)', (done) => {
			runStandardEraUpgradeTest('0.2019.1228', done);
		});

		it('upgrades, writes splits, and cold-restarts real 0.2020.421 (early-2020 JSON + SEA)', (done) => {
			runStandardEraUpgradeTest('0.2020.421', done);
		});

		it('upgrades, writes splits, and cold-restarts real 0.2020.1241 (npm release + SEA)', (done) => {
			runStandardEraUpgradeTest('0.2020.1241', done);
		});

		it('round-trips, writes splits, and cold-restarts current active version cleanly with zero disk drift', (done) => {
			runStandardEraUpgradeTest('current', done);
		});

		// Same for a damaged fixture: every node that survived on disk must be readable, and the damage must be repaired.
		function runDirtyEraUpgradeTest(era, done) {
			let finished;
			let env;
			if (!SNAPSHOTS) {
				return done();
			}
			env = setupSnapshotEnv(era);
			const meta = env.meta;
			finished = false;
			function finish(err) {
				if (finished) {
					return;
				}
				finished = true;
				env.cleanUp();
				done(err);
			}

			expect(meta.persistedNodeIds.length).to.be.above(0);
			expect(meta.orphanedFiles.length > 0 || meta.mislocatedKeys > 0 || meta.duplicateKeys > 0).to.be(true);

			const chunkSize = meta.chunk || 600;
			const gun1 = openGun(env.gunOpts({ chunk: chunkSize }));
			let chain = Promise.resolve();
			for (let i = 0; i < meta.persistedNodeIds.length; i++) {
				(function (nodeId) {
					const idx = parseInt(nodeId.slice(1), 10);
					chain = chain.then(() => {
						return readOne(gun1, nodeId, (node) => {
							return (
								typeof node.name === 'string' &&
								node.name.indexOf('N_' + idx + '_w') === 0 &&
								typeof node.wave !== 'undefined' &&
								!!node.esc &&
								!!node.pad
							);
						});
					});
				})(meta.persistedNodeIds[i]);
			}

			chain
				.then(() => {
					const instance = Radisk.has[env.dir];
					if (meta.orphanedFiles.length) {
						expect(instance.corrupted).to.be.ok();
						expect(instance.corrupted.totalRepaired >= meta.orphanedFiles.length).to.be(true);
					}
					if (!meta.unparsableFiles.length) {
						env.assertCorruptFileExists(false);
					}
					const writes = [];
					for (let nodeIndex = 0; nodeIndex < meta.count; nodeIndex++) {
						writes.push(putAck(gun1, 'k' + padToTwoDigits(nodeIndex), { a_mig: true, zz_mig: true }));
					}
					return Promise.all(writes);
				})
				.then(() => {
					return new Promise((resolve) => {
						setTimeout(resolve, 120);
					});
				})
				.then(() => {
					if (!isBrowser) {
						const diskAudit = auditNodeDir(env.dir);
						expect(diskAudit.mislocatedKeys).to.be(0);
						expect(diskAudit.duplicateKeys).to.be(0);
					}
					resetInstanceCache(env.dir);
					const gun2 = openGun(env.gunOpts({ chunk: chunkSize }));
					const firstId = meta.persistedNodeIds[0];
					const lastId = meta.persistedNodeIds[meta.persistedNodeIds.length - 1];
					return readOne(gun2, firstId, (node) => {
						return typeof node.name === 'string' && node.a_mig === true && node.zz_mig === true;
					})
						.then(() => {
							return readOne(gun2, lastId, (node) => {
								return typeof node.name === 'string' && node.a_mig === true && node.zz_mig === true;
							});
						})
						.then(() => {
							return putAck(gun2, 'post_dirty_new', { ok: 'healed' });
						})
						.then(() => {
							return readOne(gun2, 'post_dirty_new', (node) => {
								return node.ok === 'healed';
							});
						});
				})
				.then(() => {
					if (!meta.unparsableFiles.length) {
						env.assertCorruptFileExists(false);
					}
					finish();
				})
				.catch(finish);
		}

		it('upgrades and fully self-heals organically dirty 0.2019.627-dirty (.rad mislocated & duplicates)', (done) => {
			runDirtyEraUpgradeTest('0.2019.627-dirty', done);
		});

		it('upgrades and fully self-heals organically dirty 0.2019.1228-dirty (JSON mislocated & duplicates via chained salvage)', (done) => {
			runDirtyEraUpgradeTest('0.2019.1228-dirty', done);
		});

		it('upgrades and recovers organically SIGKILL-crashed 0.2020.421-dirty snapshot', (done) => {
			runDirtyEraUpgradeTest('0.2020.421-dirty', done);
		});

		it('upgrades and reconciles organically burst-orphaned 0.2020.1241-dirty snapshot', (done) => {
			runDirtyEraUpgradeTest('0.2020.1241-dirty', done);
		});

		it('handles high-concurrency multi-wave burst writes on current active version with zero mislocated, duplicate, or orphaned files', (done) => {
			let finished;
			let options;
			let corruptPath;
			let dir;
			const memStore = null;
			if (!isBrowser) {
				dir = fsModule.mkdtempSync(pathModule.join(osModule.tmpdir(), 'rad-cur-burst-'));
				corruptPath = pathModule.join(
					pathModule.dirname(dir),
					'old_' + pathModule.basename(dir) + '_corrupted'
				);
				options = {
					file: dir,
					chunk: 600,
					until: 1,
					radisk: true,
					localStorage: false,
					multicast: false,
					axe: false,
					peers: []
				};
			} else {
				dir = 'rad_cur_burst_' + ++storeSeq;
				corruptPath = 'old_' + dir + '_corrupted';
				try {
					if (Gun.window.localStorage) {
						Gun.window.localStorage.removeItem(corruptPath);
					}
				} catch (e) {}
				const memStore = makeMemStore({});
				options = {
					file: dir,
					chunk: 600,
					until: 1,
					store: memStore,
					rfs: false,
					radisk: true,
					localStorage: false,
					multicast: false,
					axe: false,
					peers: []
				};
			}
			finished = false;
			function finish(err) {
				if (finished) {
					return;
				}
				finished = true;
				resetInstanceCache(dir);
				if (!isBrowser) {
					rmTree(dir);
					rmTree(corruptPath + '.files');
					try {
						if (fsModule.existsSync(corruptPath)) {
							fsModule.unlinkSync(corruptPath);
						}
					} catch (e) {}
				} else {
					try {
						if (Gun.window.localStorage) {
							Gun.window.localStorage.removeItem(corruptPath);
						}
					} catch (e) {}
				}
				done(err);
			}

			const count = 35;
			const gun1 = openGun(options);
			const wavePromises = [];
			for (let waveIndex = 0; waveIndex < 3; waveIndex++) {
				(function (wave) {
					wavePromises.push(
						new Promise((resolve, reject) => {
							setTimeout(() => {
								const batch = [];
								for (let i = 0; i < count; i++) {
									const id = 'k' + padToTwoDigits(i);
									const nextId = 'k' + padToTwoDigits((i + 1) % count);
									const adjacency = {};
									adjacency[nextId] = { '#': nextId };
									batch.push(
										putAck(gun1, id, {
											name: 'N_' + i + '_w' + wave,
											wave,
											esc: 'a\\"b\\c\nd',
											pad: 'zzzzzzzzzzzzzzzzzzzzzzzzzz'
										})
									);
									batch.push(putAck(gun1, id + '/knows', adjacency));
								}
								Promise.all(batch).then(resolve, reject);
							}, wave * 12);
						})
					);
				})(waveIndex);
			}

			Promise.all(wavePromises)
				.then(() => {
					return new Promise((resolve) => {
						setTimeout(resolve, 80);
					});
				})
				.then(() => {
					if (!isBrowser) {
						const diskAudit = auditNodeDir(dir);
						expect(diskAudit.files).to.be.above(3);
						expect(diskAudit.unparsable).to.be(0);
						expect(diskAudit.orphans).to.be(0);
						expect(diskAudit.mislocatedKeys).to.be(0);
						expect(diskAudit.duplicateKeys).to.be(0);
						expect(fsModule.existsSync(corruptPath)).to.be(false);
					}
					resetInstanceCache(dir);
					const gun2 = openGun(options);
					let chain = Promise.resolve();
					for (let i = 0; i < count; i++) {
						(function (idx) {
							chain = chain.then(() => {
								return readOne(gun2, 'k' + padToTwoDigits(idx), (node) => {
									return (
										node.name === 'N_' + idx + '_w2' &&
										node.wave === 2 &&
										node.esc === 'a\\"b\\c\nd' &&
										!!node.pad
									);
								});
							});
						})(i);
					}
					return chain
						.then(() => {
							return readOne(gun2, 'k00/knows', (linksNode) => {
								return !!linksNode.k01;
							});
						})
						.then(() => {
							return putAck(gun2, 'burst_post_ok', { ok: 'clean' });
						})
						.then(() => {
							return readOne(gun2, 'burst_post_ok', (node) => {
								return node.ok === 'clean';
							});
						});
				})
				.then(() => {
					finish();
				})
				.catch(finish);
		});

		it('upgrades existing repo fixture test/rad/old2020json/ cleanly without modifying fixture', (done) => {
			let finished;
			let env;
			if (!SNAPSHOTS) {
				return done();
			}
			env = setupSnapshotEnv('old2020json');
			finished = false;
			function finish(err) {
				if (finished) {
					return;
				}
				finished = true;
				env.cleanUp();
				done(err);
			}

			const gun = openGun(env.gunOpts());
			readOne(gun, 'test', (node) => {
				return node.paste === 'hello world!!!';
			})
				.then(() => {
					return readOne(gun, '#', (node) => {
						return node['uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek='] === 'hello world';
					});
				})
				.then(() => {
					return readOne(gun, '~@testing123', (node) => {
						return !!node[
							'~6LHYiwdkGMqW45nTBKAjUNO_OyxIauOltwNKF-9mJCQ.yqQrGr1yC-N0VBahwYnbnt9D9Y05OoaQbcPneDzM-3A'
						];
					});
				})
				.then(() => {
					env.assertCorruptFileExists(false);
					finish();
				})
				.catch(finish);
		});

		it('authenticates and reads encrypted/signed SEA user profiles from 0.2019.1228, 0.2020.421, 0.2020.1241, and current in Node', (done) => {
			if (isBrowser || !SNAPSHOTS) {
				return done();
			}
			const seaWorkDir = fsModule.mkdtempSync(pathModule.join(osModule.tmpdir(), 'rad-mig-sea-auth-'));
			const eras = ['0.2019.1228', '0.2020.421', '0.2020.1241'];
			const dirs = [];
			for (let i = 0; i < eras.length; i++) {
				const eraDir = pathModule.join(seaWorkDir, 'sea_' + eras[i]);
				fsModule.mkdirSync(eraDir);
				const files = SNAPSHOTS[eras[i]].files;
				const fileNames = Object.keys(files);
				for (let fileIndex = 0; fileIndex < fileNames.length; fileIndex++) {
					fsModule.writeFileSync(
						pathModule.join(eraDir, fileNames[fileIndex]),
						files[fileNames[fileIndex]],
						'utf8'
					);
				}
				dirs.push({ era: eras[i], dir: eraDir });
			}
			const currentDir = pathModule.join(seaWorkDir, 'sea_current');
			fsModule.mkdirSync(currentDir);
			dirs.push({ era: 'current', dir: currentDir, createFirst: true });

			const script = [
				'var assert = require("assert");',
				'var fs = require("fs");',
				'var path = require("path");',
				'var repoRoot = process.argv[1];',
				'var items = JSON.parse(process.argv[2]);',
				'var Gun = require(path.join(repoRoot, "index.js"));',
				'var Radisk = require(path.join(repoRoot, "lib", "radisk.js"));',
				'var RFS = require(path.join(repoRoot, "lib", "rfs.js"));',
				'require(path.join(repoRoot, "sea.js"));',
				'function prepareCurrent(item){',
				'  if(!item.createFirst){ return Promise.resolve(); }',
				'  return new Promise(function(res, rej){',
				'    var gun = Gun({ file: item.dir, chunk: 1024, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
				'    var user = gun.user();',
				'    var settled = false;',
				'    var to = setTimeout(function(){ if(!settled){ settled = true; rej(new Error("SEA create timeout on " + item.era)); } }, 5000);',
				'    user.create("mig_alice", "correct-horse-battery-staple", function(cAck){',
				'      if(settled){ return }',
				'      if(cAck && cAck.err){ settled = true; clearTimeout(to); rej(new Error(item.era + " create: " + cAck.err)); return }',
				'      user.auth("mig_alice", "correct-horse-battery-staple", function(aAck){',
				'        if(settled){ return }',
				'        if(aAck && aAck.err){ settled = true; clearTimeout(to); rej(new Error(item.era + " auth1: " + aAck.err)); return }',
				'        user.get("profile").put({ bio: "hello from " + item.era, score: 77 }, function(){',
				'          setTimeout(function(){',
				'            if(settled){ return }',
				'            settled = true; clearTimeout(to);',
				'            delete Radisk.has[item.dir];',
				'            delete RFS[item.dir];',
				'            res();',
				'          }, 150);',
				'        });',
				'      });',
				'    });',
				'  });',
				'}',
				'function runOne(item){',
				'  return prepareCurrent(item).then(function(){',
				'    return new Promise(function(res, rej){',
				'      var gun = Gun({ file: item.dir, chunk: 1024, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
				'      var user = gun.user();',
				'      var settled = false;',
				'      var to = setTimeout(function(){ if(!settled){ settled = true; rej(new Error("SEA timeout on " + item.era)); } }, 5000);',
				'      user.auth("mig_alice", "correct-horse-battery-staple", function(ack){',
				'        if(settled){ return }',
				'        if(ack && ack.err){ settled = true; clearTimeout(to); rej(new Error(item.era + ": " + ack.err)); return }',
				'        user.get("profile").on(function(d, k, m, ev){',
				'          if(settled || !d || !d.bio || "undefined" === typeof d.score){ return }',
				'          settled = true; clearTimeout(to); ev && ev.off();',
				'          try{',
				'            assert.strictEqual(d.bio, "hello from " + item.era);',
				'            assert.strictEqual(d.score, 77);',
				'            var cPath = path.join(path.dirname(item.dir), "old_" + path.basename(item.dir) + "_corrupted");',
				'            assert(!fs.existsSync(cPath), "Unexpected corrupt report file: " + cPath);',
				'            res();',
				'          }catch(e){ rej(e); }',
				'        });',
				'      });',
				'    });',
				'  });',
				'}',
				'var chain = Promise.resolve();',
				'for(var i = 0; i < items.length; i++){',
				'  (function(it){ chain = chain.then(function(){ return runOne(it); }); }(items[i]));',
				'}',
				'chain.then(function(){ console.log("SEA_AUTH_ALL_OK"); process.exit(0); }).catch(function(e){ console.error(e); process.exit(1); });'
			].join('\n');

			const repoRoot = pathModule.resolve(__dirname, '../..');
			execFileProcess(
				process.execPath,
				['-e', script, repoRoot, JSON.stringify(dirs)],
				{
					cwd: seaWorkDir,
					encoding: 'utf8',
					timeout: 25000
				},
				(err, stdout, stderr) => {
					rmTree(seaWorkDir);
					if (err) {
						done(new Error('SEA child failed: ' + (stderr || stdout || err.message)));
						return;
					}
					expect(stdout.indexOf('SEA_AUTH_ALL_OK') !== -1).to.be(true);
					done();
				}
			);
		});
	});

	describe('Seeded fuzz & troublemaker mutations across 2019, 2020 & current snapshots', function () {
		this.timeout(1000 * 45);

		before((done) => {
			ensureCurrentSnapshot().then(() => {
				done();
			}, done);
		});

		it('survives fuzzed real 0.2019.627 .rad files (targeted, dropped dir & 10 seeded mutations)', (done) => {
			let idx;
			let cases;
			let dirKey;
			if (!SNAPSHOTS) {
				return done();
			}
			dirKey = encodeURIComponent(String.fromCharCode(28));
			const targetFile = 'p08%1Blink';
			const originalContent = SNAPSHOTS['0.2019.627'].files[targetFile];
			const RAD_SEPARATOR = String.fromCharCode(31);

			cases = [
				{
					name: 'repeated_unclosed_sep',
					mutate: function (files) {
						files[targetFile] = repeatStr(RAD_SEPARATOR, 200) + 'abc';
					}
				},
				{
					name: 'invalid_negative_depth',
					mutate: function (files) {
						files[targetFile] =
							RAD_SEPARATOR +
							'+-5' +
							RAD_SEPARATOR +
							'#' +
							RAD_SEPARATOR +
							'"bad' +
							RAD_SEPARATOR +
							':' +
							RAD_SEPARATOR +
							'"\x1b"x\x1b>\x1b+1\x1b' +
							RAD_SEPARATOR +
							'\n';
					}
				},
				{
					name: 'non_string_hash_key',
					mutate: function (files) {
						files[targetFile] =
							RAD_SEPARATOR +
							'+0' +
							RAD_SEPARATOR +
							'#' +
							RAD_SEPARATOR +
							'+99' +
							RAD_SEPARATOR +
							':' +
							RAD_SEPARATOR +
							'"\x1b"x\x1b>\x1b+1\x1b' +
							RAD_SEPARATOR +
							'\n';
					}
				},
				{
					name: 'mid_token_truncation',
					mutate: function (files) {
						files[targetFile] = originalContent.slice(0, 28);
					}
				},
				{
					name: 'zero_byte_chunk',
					mutate: function (files) {
						files[targetFile] = '';
					}
				},
				{
					name: 'corrupted_rad_directory',
					mutate: function (files) {
						files[dirKey] = RAD_SEPARATOR + '+-1' + RAD_SEPARATOR + '#';
					},
					expectRepairedDir: true
				}
			];

			const random = makeRng(20190627);
			const chunkPool = Object.keys(SNAPSHOTS['0.2019.627'].files).filter((fileName) => {
				return fileName !== dirKey && fileName !== '!';
			});
			for (let seed = 0; seed < 10; seed++) {
				(function (trialSeed) {
					const picked = chunkPool[trialSeed % chunkPool.length];
					cases.push({
						name: 'seeded_rad_' + trialSeed,
						probeKey: decodeURIComponent(picked) + '_probe',
						mutate: function (files) {
							const fileName1197 = picked;
							const content = files[fileName1197] || '';
							const mode = Math.floor(random() * 4);
							if (mode === 0) {
								files[fileName1197] = content.slice(
									0,
									Math.max(1, Math.floor(content.length * (0.1 + random() * 0.6)))
								);
							} else if (mode === 1) {
								files[fileName1197] = repeatStr(RAD_SEPARATOR, 50 + Math.floor(random() * 120)) + 'tail';
							} else if (mode === 2) {
								const cut = Math.floor(content.length / 2);
								files[fileName1197] =
									content.slice(0, cut) + '\x00\xff' + RAD_SEPARATOR + 'bad' + content.slice(cut + 3);
							} else {
								files[fileName1197] =
									RAD_SEPARATOR + '+notanumber' + RAD_SEPARATOR + '#' + content.slice(0, 40);
							}
							if (random() < 0.5) {
								files[dirKey] = (files[dirKey] || '').slice(0, 12);
							}
						},
						fuzzCheck: true
					});
				})(seed);
			}

			idx = 0;
			function nextCase() {
				let env;
				if (idx >= cases.length) {
					const dropEnv = setupSnapshotEnv('0.2019.627', (files, dirPath) => {
						const parsed = parseRadForAudit(files[dirKey]);
						const reduced = Radix();
						Radix.map(parsed, (value, key) => {
							if (value && (key === '!' || key < 'p10')) {
								reduced(key, 1);
							}
						});
						files[dirKey] = encodeRadTree(reduced);
						if (!isBrowser && dirPath) {
							fsModule.writeFileSync(pathModule.join(dirPath, 'orphan.tmp'), '{broken_tmp');
							fsModule.writeFileSync(pathModule.join(dirPath, '.DS_Store'), 'junk');
							fsModule.mkdirSync(pathModule.join(dirPath, 'stray_subdir'));
						} else {
							files['orphan.tmp'] = '{broken_tmp';
							files['.DS_Store'] = 'junk';
						}
					});
					const dropGun = openGun(dropEnv.gunOpts());
					verifyStandardDataset(dropGun, dropEnv.meta)
						.then(() => {
							const instance = Radisk.has[dropEnv.dir];
							expect(instance.corrupted).to.be.ok();
							expect(instance.corrupted.totalRepaired > 0).to.be(true);
							expect(instance.corrupted.totalCorrupted).to.be(0);
							dropEnv.assertCorruptFileExists(false);
							dropEnv.cleanUp();
							done();
						})
						.catch((err) => {
							dropEnv.cleanUp();
							done(err);
						});
					return;
				}
				const testCase = cases[idx++];
				env = setupSnapshotEnv('0.2019.627', testCase.mutate);
				function finishCase(err) {
					env.cleanUp();
					if (err) {
						return done(err);
					}
					nextCase();
				}
				const gun = openGun(env.gunOpts());
				const marker = 'fuzz_rad_' + idx;
				readOne(gun, 'p00', (node) => {
					return node.name === 'Person_0';
				})
					.then(() => {
						return readOne(gun, 'p23', (node) => {
							return node.name === 'Person_23';
						});
					})
					.catch(() => {
						// If the random fuzz pick happened to hit p00 or p23 itself, config/app in '!' must still work
						return readOne(gun, 'config/app', (node) => {
							return node.theme === 'dark';
						});
					})
					.then(() => {
						return putAck(gun, marker, { ok: 'yes', n: idx });
					})
					.then(() => {
						return readOne(gun, marker, (node) => {
							return node.ok === 'yes' && node.n === idx;
						});
					})
					.then(() => {
						const instance = Radisk.has[env.dir];
						if (testCase.expectRepairedDir) {
							expect(instance.corrupted).to.be.ok();
							expect(instance.corrupted.totalCorrupted > 0).to.be(true);
							env.assertCorruptFileExists(true);
						} else {
							return new Promise((resolve) => {
								instance(testCase.probeKey || 'p08\x1Blink_probe', () => {
									if (instance.corrupted && instance.corrupted.totalCorrupted > 0) {
										env.assertCorruptFileExists(true);
									} else if (!testCase.fuzzCheck) {
										expect(instance.corrupted).to.be.ok();
										expect(instance.corrupted.totalCorrupted > 0).to.be(true);
									}
									resolve();
								});
							});
						}
					})
					.then(() => {
						finishCase();
					})
					.catch(finishCase);
			}
			nextCase();
		});

		it('survives fuzzed JSON chunks, hardened yson, and orphan reconciliation across 0.2019.1228, 0.2020.421, 0.2020.1241, and current', (done) => {
			let dirKey;
			if (!SNAPSHOTS) {
				return done();
			}
			dirKey = encodeURIComponent(String.fromCharCode(28));

			function testYsonDirect() {
				if (!isBrowser && !JSON.parseAsync) {
					try {
						require('../../lib/yson');
					} catch (e) {}
				}
				if (!JSON.parseAsync) {
					return Promise.resolve();
				}
				const badYsonInputs = ['{"a":"unterminated', '"\u001fc\\end', '{"a":"\\x\x01bad"}', '}}]]garbage'];
				let chain = Promise.resolve();
				for (let inputIndex = 0; inputIndex < badYsonInputs.length; inputIndex++) {
					(function (sample) {
						chain = chain.then(() => {
							return new Promise((resolve) => {
								let settled = false;
								setTimeout(() => {
									if (!settled) {
										settled = true;
										resolve();
									}
								}, 500);
								JSON.parseAsync(sample, (err) => {
									if (settled) {
										return;
									}
									settled = true;
									resolve(err);
								});
							});
						});
					})(badYsonInputs[inputIndex]);
				}
				return chain;
			}

			function pickPool(era) {
				const snapshot = getSnapshot(era);
				return Object.keys(snapshot.files)
					.filter((fileName) => {
						return fileName !== dirKey && fileName !== '!' && fileName.indexOf('~') !== 0;
					})
					.sort();
			}

			const badBodies = [
				'{"p0":',
				'{"p0":{"0\x1b":{"bad":"unterminated',
				'{"p0":{}}TRAILING_JUNK',
				'\x00\xff\xfe\x01\x02',
				'12345',
				'[1,2,3]',
				'null'
			];
			const targeted = [];
			for (let eraIndex = 0; eraIndex < JSON_ERAS.length; eraIndex++) {
				const era = JSON_ERAS[eraIndex];
				const pool = pickPool(era);
				const target = pool[Math.min(2, pool.length - 1)];
				for (let bodyIndex = 0; bodyIndex < badBodies.length; bodyIndex++) {
					targeted.push({ era: era, target: target, body: badBodies[bodyIndex] });
				}
			}

			const random = makeRng(20201241);
			const seededSpecs = [];
			for (let eraIndex = 0; eraIndex < JSON_ERAS.length; eraIndex++) {
				(function (era) {
					const eraPool = pickPool(era);
					for (let trialIndex = 0; trialIndex < 4; trialIndex++) {
						(function (trial) {
							const pick = eraPool[Math.floor(random() * eraPool.length)];
							const mode = Math.floor(random() * 4);
							const corruptDir = random() < 0.4;
							const fraction = 0.2 + random() * 0.5;
							seededSpecs.push({
								era,
								trial: seededSpecs.length,
								mutate: function (files) {
									const content = files[pick] || '';
									if (mode === 0) {
										files[pick] = content.slice(0, Math.max(2, Math.floor(content.length * fraction)));
									} else if (mode === 1) {
										files[pick] = content + 'CORRUPT_TAIL';
									} else if (mode === 2) {
										files[pick] = '{"bad\x01":"\\x' + repeatStr('A', 20);
									} else {
										files[pick] = '[]';
									}
									if (corruptDir) {
										files[dirKey] = '{bad_dir';
									}
								}
							});
						})(trialIndex);
					}
				})(JSON_ERAS[eraIndex]);
			}

			testYsonDirect()
				.then(() => {
					let targetedIndex = 0;
					function nextTargeted() {
						if (targetedIndex >= targeted.length) {
							return nextDroppedDir(0);
						}
						const spec = targeted[targetedIndex++];
						const targetKey = spec.target;
						const probeKey = decodeURIComponent(targetKey) + '_probe';
						const env = setupSnapshotEnv(spec.era, (files) => {
							files[targetKey] = spec.body;
						});
						const gun = openGun(env.gunOpts());
						readOne(gun, 'config/app', (node) => {
							return node.theme === 'dark' && node.era === spec.era;
						})
							.then(() => {
								return new Promise((resolve) => {
									const instance = Radisk.has[env.dir];
									instance(probeKey, () => {
										expect(instance.corrupted).to.be.ok();
										expect(instance.corrupted.totalCorrupted > 0).to.be(true);
										env.assertCorruptFileExists(true);
										resolve();
									});
								});
							})
							.then(() => {
								env.cleanUp();
								nextTargeted();
							})
							.catch((err) => {
								env.cleanUp();
								done(err);
							});
					}

					function nextDroppedDir(eraIndex) {
						if (eraIndex >= JSON_ERAS.length) {
							return runSeededJson(0);
						}
						const era = JSON_ERAS[eraIndex];
						const env = setupSnapshotEnv(era, (files, dirPath) => {
							const dirTree = JSON.parse(files[dirKey]);
							const reduced = Radix();
							Radix.map(dirTree, (value, key) => {
								if (key === '!' || key < 'p10') {
									reduced(key, value);
								}
							});
							files[dirKey] = JSON.stringify(reduced.$);
							if (!isBrowser && dirPath) {
								fsModule.writeFileSync(pathModule.join(dirPath, 'orphan.tmp'), '{broken_tmp');
								fsModule.writeFileSync(pathModule.join(dirPath, '.DS_Store'), 'junk');
								fsModule.mkdirSync(pathModule.join(dirPath, 'stray_subdir'));
							} else {
								files['orphan.tmp'] = '{broken_tmp';
								files['.DS_Store'] = 'junk';
							}
						});
						const gun = openGun(env.gunOpts());
						verifyStandardDataset(gun, env.meta)
							.then(() => {
								const instance = Radisk.has[env.dir];
								expect(instance.corrupted).to.be.ok();
								expect(instance.corrupted.totalRepaired > 0).to.be(true);
								expect(instance.corrupted.totalCorrupted).to.be(0);
								env.assertCorruptFileExists(false);
								env.cleanUp();
								nextDroppedDir(eraIndex + 1);
							})
							.catch((err) => {
								env.cleanUp();
								done(err);
							});
					}

					function runSeededJson(specIndex) {
						if (specIndex >= seededSpecs.length) {
							return done();
						}
						const spec = seededSpecs[specIndex];
						const env = setupSnapshotEnv(spec.era, spec.mutate);
						const gun = openGun(env.gunOpts());
						const marker = 'fuzz_json_' + spec.trial;
						readOne(gun, 'config/app', (node) => {
							return node.theme === 'dark' && node.era === spec.era;
						})
							.then(() => {
								return putAck(gun, marker, { ok: 'json_yes', trial: spec.trial });
							})
							.then(() => {
								return readOne(gun, marker, (node) => {
									return node.ok === 'json_yes' && node.trial === spec.trial;
								});
							})
							.then(() => {
								const instance = Radisk.has[env.dir];
								if (instance.corrupted && instance.corrupted.totalCorrupted > 0) {
									env.assertCorruptFileExists(true);
								}
								env.cleanUp();
								runSeededJson(specIndex + 1);
							})
							.catch((err) => {
								env.cleanUp();
								done(err);
							});
					}

					nextTargeted();
				})
				.catch(done);
		});

		it('handles troublemaker payloads across all 5 versions (prototype-colliding keys, mixed HAM salvage, and bad leaf values)', (done) => {
			let ESCAPE;
			if (!SNAPSHOTS) {
				return done();
			}
			ESCAPE = String.fromCharCode(27);

			// 3a: Prototype-colliding keys injected into chunk '!' across ALL 5 versions (with migrate on & off)
			function testProtoCollisions(era, enableMigrate) {
				const env = setupSnapshotEnv(era, (files) => {
					if (era === '0.2019.627') {
						const badValue = Radisk.encode(ESCAPE + '"bad' + ESCAPE + '>' + ESCAPE + '+1' + ESCAPE);
						files['!'] =
							files['!'] +
							Radisk.encode(0) +
							'#' +
							Radisk.encode('constructor' + ESCAPE + 'a') +
							':' +
							badValue +
							'\n' +
							Radisk.encode(0) +
							'#' +
							Radisk.encode('hasOwnProperty' + ESCAPE + 'a') +
							':' +
							badValue +
							'\n' +
							Radisk.encode(0) +
							'#' +
							Radisk.encode('toString' + ESCAPE + 'a') +
							':' +
							badValue +
							'\n' +
							Radisk.encode(0) +
							'#' +
							Radisk.encode('__proto__' + ESCAPE + 'a') +
							':' +
							badValue +
							'\n';
						return;
					}
					// Embed raw JSON keys including __proto__ so JSON.parse creates own prototype-colliding keys
					const baseStr = JSON.stringify(JSON.parse(files['!']));
					files['!'] =
						baseStr.slice(0, -1) +
						',"__proto__":{"a":{"":"bad"}},' +
						'"hasOwnProperty":{"":{"":1}},' +
						'"toString":{"":{"":1}},' +
						'"constructor":{"":{"":1}}}';
				});
				const gun = openGun(env.gunOpts({ migrate: enableMigrate }));
				return readOne(gun, 'config/app', (node) => {
					return node.theme === 'dark' && node.limit === 42 && node.era === era;
				})
					.then(() => {
						expect({}.polluted).to.be(undefined);
						return putAck(gun, 'after_proto', { safe: 'ok_' + era });
					})
					.then(() => {
						return readOne(gun, 'after_proto', (node) => {
							return node.safe === 'ok_' + era;
						});
					})
					.then(() => {
						const instance = Radisk.has[env.dir];
						return new Promise((resolve, reject) => {
							instance('config/app_extra', { ':': 'written', '>': 999 }, (err) => {
								if (err) {
									reject(err);
									return;
								}
								instance('config/app_extra', (readErr, readValue) => {
									if (readErr) {
										reject(readErr);
										return;
									}
									expect(readValue[':']).to.be('written');
									resolve();
								});
							});
						});
					})
					.then(
						() => {
							env.cleanUp();
						},
						(err) => {
							env.cleanUp();
							throw err;
						}
					);
			}

			// 3b: Mixed 2019-string vs 2020-object HAM conflict during mig.salvage
			function testMixedSalvage() {
				const DIRECTORY_CHAR = String.fromCharCode(28);
				const dirKey = encodeURIComponent(DIRECTORY_CHAR);
				const rawFiles = {};
				rawFiles[dirKey] = JSON.stringify({ '!': { '': 1 }, p500: { '': 1 } });
				rawFiles['!'] = JSON.stringify({
					a_seed: { '': { ':': 'init', '>': 100 } },
					// Mislocated inside '!' (>= p500):
					// 1) newer 2019 string (ts=2000) should win over older 2020 object (ts=1000)
					'p501\u001bval': { '': ESCAPE + '"newer2019' + ESCAPE + '>' + ESCAPE + '+2000' + ESCAPE },
					// 2) older 2019 string (ts=500) must NOT overwrite newer 2020 object (ts=1500)
					'p502\u001bval': { '': ESCAPE + '"older2019' + ESCAPE + '>' + ESCAPE + '+500' + ESCAPE }
				});
				rawFiles.p500 = JSON.stringify({
					'p501\u001bval': { '': { ':': 'older2020', '>': 1000 } },
					'p502\u001bval': { '': { ':': 'newer2020', '>': 1500 } }
				});

				const dir = 'rad_mig_mixed_salvage_' + ++storeSeq;
				const store = makeMemStore(rawFiles);
				const rad = Radisk({ file: dir, chunk: 500, until: 1, store, corruptedFile: false });
				return new Promise((resolve, reject) => {
					rad('a_trigger', { ':': 'go', '>': 100 }, (err) => {
						if (err) {
							reject(err);
							return;
						}
						delete Radisk.has[dir];
						const rad2 = Radisk({ file: dir, chunk: 500, until: 1, store, corruptedFile: false });
						rad2('p501\u001bval', (err1, value1) => {
							if (err1) {
								reject(err1);
								return;
							}
							rad2('p502\u001bval', (err2, value2) => {
								if (err2) {
									reject(err2);
									return;
								}
								expect(value1).to.be(ESCAPE + '"newer2019' + ESCAPE + '>' + ESCAPE + '+2000' + ESCAPE);
								expect(value2[':']).to.be('newer2020');
								expect(value2['>']).to.be(1500);
								delete Radisk.has[dir];
								resolve();
							});
						});
					});
				});
			}

			// 3c: Non-finite timestamps, bad leaf values, missing '>' in 2019 strings, and atomic badProp reads across ALL 5 versions
			function testBadLeafAndAtomic(era) {
				const isRad = era === '0.2019.627';
				const env = setupSnapshotEnv(era, (files) => {
					if (isRad) {
						files['!'] =
							files['!'] +
							Radisk.encode(0) +
							'#' +
							Radisk.encode('badmix' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('good1') +
							':' +
							Radisk.encode(ESCAPE + '"alpha' + ESCAPE + '>' + ESCAPE + '+100' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('good2') +
							':' +
							Radisk.encode(ESCAPE + '"beta' + ESCAPE + '>' + ESCAPE + '+100' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('badInf') +
							':' +
							Radisk.encode(ESCAPE + '"infVal' + ESCAPE + '>' + ESCAPE + '+Infinity' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('badNegInf') +
							':' +
							Radisk.encode(ESCAPE + '"negInfVal' + ESCAPE + '>' + ESCAPE + '+-Infinity' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('badNaN') +
							':' +
							Radisk.encode(ESCAPE + '"nanVal' + ESCAPE + '>' + ESCAPE + '+NaN' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('badNoGt') +
							':' +
							Radisk.encode(ESCAPE + '"missing_gt' + ESCAPE) +
							'\n' +
							Radisk.encode(1) +
							'#' +
							Radisk.encode('badPrim') +
							':' +
							Radisk.encode(42) +
							'\n';
						return;
					}
					const tree = JSON.parse(files['!']);
					tree['badmix' + ESCAPE] = {
						good1: { '': { ':': 'alpha', '>': 100 } },
						good2: { '': { ':': 'beta', '>': 100 } },
						healedGt: { '': { ':': 'rescued_gt', undefined: 1700000000000 } },
						healedVal: { '': { undefined: 'rescued_val', '>': 1700000000000 } },
						badInf: { '': ESCAPE + '"infVal' + ESCAPE + '>' + ESCAPE + '+Infinity' + ESCAPE },
						badNegInf: { '': ESCAPE + '"negInfVal' + ESCAPE + '>' + ESCAPE + '+-Infinity' + ESCAPE },
						badNaN: { '': ESCAPE + '"nanVal' + ESCAPE + '>' + ESCAPE + '+NaN' + ESCAPE },
						badNoGt: { '': ESCAPE + '"missing_gt' + ESCAPE },
						badArr: { '': { ':': [1, 2, 3], '>': 100 } },
						badPrim: { '': 42 },
						badNullState: { '': { ':': 'x', '>': null } }
					};
					files['!'] = JSON.stringify(tree);
				});
				const gun = openGun(env.gunOpts());
				return readOne(gun, 'badmix', (node) => {
					return node.good1 === 'alpha' && node.good2 === 'beta';
				})
					.then((node) => {
						expect(node.good1).to.be('alpha');
						expect(node.good2).to.be('beta');
						expect(node.badInf).to.be(undefined);
						expect(node.badNegInf).to.be(undefined);
						expect(node.badNaN).to.be(undefined);
						expect(node.badNoGt).to.be(undefined);
						expect(node.badPrim).to.be(undefined);
						if (!isRad) {
							expect(node.healedGt).to.be('rescued_gt');
							expect(node.healedVal).to.be('rescued_val');
							expect(node.badArr).to.be(undefined);
							expect(node.badNullState).to.be(undefined);
						}

						const instance = Radisk.has[env.dir];
						const beforeCorrupt = instance.corrupted.totalCorrupted;
						expect(beforeCorrupt >= (isRad ? 5 : 7)).to.be(true);

						gun
							.get('badmix')
							.get(isRad ? 'badInf' : 'badArr')
							.once(() => {});
						return new Promise((resolve) => {
							setTimeout(() => {
								expect(instance.corrupted.totalCorrupted > beforeCorrupt).to.be(true);
								env.assertCorruptFileExists(true);
								env.cleanUp();
								resolve();
							}, 150);
						});
					})
					.catch((err) => {
						env.cleanUp();
						throw err;
					});
			}

			let chain = Promise.resolve();
			for (let eraIndex = 0; eraIndex < ALL_ERAS.length; eraIndex++) {
				(function (era) {
					chain = chain
						.then(() => {
							return testProtoCollisions(era, true);
						})
						.then(() => {
							return testProtoCollisions(era, false);
						});
				})(ALL_ERAS[eraIndex]);
			}
			chain = chain.then(() => {
				return testMixedSalvage();
			});
			for (let eraIndex = 0; eraIndex < ALL_ERAS.length; eraIndex++) {
				(function (era) {
					chain = chain.then(() => {
						return testBadLeafAndAtomic(era);
					});
				})(ALL_ERAS[eraIndex]);
			}
			chain.then(() => {
				done();
			}, done);
		});
	});

	describe('Corrupted SEA user accounts, no-list browser stores, multi-restart & stats mirroring', function () {
		this.timeout(1000 * 50);

		before((done) => {
			ensureCurrentSnapshot().then(() => {
				done();
			}, done);
		});

		it('handles corrupted SEA user auth, profile, and alias chunks without crashing while healthy users work across 2019, 2020, and current (Node SEA)', (done) => {
			let seaWorkDir;
			if (isBrowser || !SNAPSHOTS) {
				return done();
			}
			seaWorkDir = fsModule.mkdtempSync(pathModule.join(osModule.tmpdir(), 'rad-mig-sea-corrupt-'));

			// Writes a damaged copy of an era to disk for the child process, and returns its description.
			function prepareEra(era, mutate) {
				const eraDir = pathModule.join(seaWorkDir, 'sea_bad_' + era.replace(/[^a-z0-9]/gi, '_'));
				fsModule.mkdirSync(eraDir);
				const files = cloneFiles(SNAPSHOTS[era].files);
				mutate(files, SNAPSHOTS[era].meta);
				const keys = Object.keys(files);
				for (let i = 0; i < keys.length; i++) {
					fsModule.writeFileSync(pathModule.join(eraDir, keys[i]), files[keys[i]], 'utf8');
				}
				return { era, dir: eraDir, pub: SNAPSHOTS[era].meta.seaPub, checkReport: era !== '0.2020.1241' };
			}

			const currentBadDir = pathModule.join(seaWorkDir, 'sea_bad_current');
			fsModule.mkdirSync(currentBadDir);

			const cases = [
				prepareEra('0.2019.1228', (files, meta) => {
					const authChunk =
						Object.keys(files).filter((fileName) => {
							return (
								fileName !== '%1C' &&
								(fileName.indexOf('~' + meta.seaPub + '%1Bauth') === 0 ||
									files[fileName].indexOf('"auth"') !== -1)
							);
						})[0] || '~' + meta.seaPub + '%1Bauth';
					files[authChunk] = '{broken_auth_json';
				}),
				prepareEra('0.2020.1241', (files, meta) => {
					const key = '~' + meta.seaPub + '%1Bauth';
					if (files[key]) {
						const leafPath = '~' + meta.seaPub + '\u001bauth';
						// Replace with unparseable encrypted auth JSON payload inside valid radisk wrapper
						files[key] = JSON.stringify(
							(function () {
								const radix = Radix();
								radix(leafPath, { ':': '{corrupt_ciphertext', '>': 1700000000000 });
								return radix.$;
							})()
						);
					}
				}),
				prepareEra('0.2020.421', (files, meta) => {
					const aliasChunk = Object.keys(files).filter((fileName) => {
						return (
							fileName !== '%1C' &&
							(fileName.indexOf('~%40mig_alice') === 0 || files[fileName].indexOf('~@mig_alice') !== -1)
						);
					})[0];
					if (aliasChunk) {
						files[aliasChunk] = '{broken_alias_chunk';
					}
					const profileChunk = Object.keys(files).filter((fileName) => {
						return fileName !== '%1C' && files[fileName].indexOf('profile') !== -1;
					})[0];
					if (profileChunk) {
						files[profileChunk] = '{broken_profile_chunk';
					}
				}),
				{ era: 'current', dir: currentBadDir, createAndCorrupt: true, checkReport: true }
			];

			const script = [
				'var assert = require("assert");',
				'var fs = require("fs");',
				'var path = require("path");',
				'var repoRoot = process.argv[1];',
				'var items = JSON.parse(process.argv[2]);',
				'var Gun = require(path.join(repoRoot, "index.js"));',
				'var Radisk = require(path.join(repoRoot, "lib", "radisk.js"));',
				'var RFS = require(path.join(repoRoot, "lib", "rfs.js"));',
				'require(path.join(repoRoot, "sea.js"));',
				'function readNode(gun, soul, check){',
				'  return new Promise(function(res, rej){',
				'    var done = false;',
				'    var to = setTimeout(function(){ if(!done){ done = true; rej(new Error("Timeout reading " + soul)); } }, 3000);',
				'    gun.get(soul).on(function(d, k, m, ev){',
				'      if(done || !d || (check && !check(d))){ return }',
				'      done = true; clearTimeout(to); ev && ev.off(); res(Object.assign({}, d));',
				'    });',
				'  });',
				'}',
				'function prepareCurrentBad(item){',
				'  if(!item.createAndCorrupt){ return Promise.resolve(); }',
				'  return new Promise(function(res, rej){',
				'    var gun = Gun({ file: item.dir, chunk: 400, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
				'    var done = 0;',
				'    function checkBase(){',
				'      if(++done < 2){ return }',
				'      var user = gun.user();',
				'      user.create("mig_alice", "correct-horse-battery-staple", function(cAck){',
				'        if(cAck && cAck.err){ rej(new Error("current create: " + cAck.err)); return }',
				'        user.auth("mig_alice", "correct-horse-battery-staple", function(aAck){',
				'          if(aAck && aAck.err){ rej(new Error("current auth1: " + aAck.err)); return }',
				'          setTimeout(function(){',
				'            delete Radisk.has[item.dir];',
				'            delete RFS[item.dir];',
				'            var files = fs.readdirSync(item.dir).sort();',
				'            var picked = null;',
				'            for(var fi = 0; fi < files.length; fi++){',
				'              var fn = files[fi];',
				'              if(0 === fn.indexOf("~") && 0 !== fn.indexOf("~%40") && (fn.indexOf("%1Bauth") !== -1 || fn.indexOf("%1Bpub") !== -1 || fs.readFileSync(path.join(item.dir, fn), "utf8").indexOf("auth") !== -1)){',
				'                picked = fn; break;',
				'              }',
				'            }',
				'            assert(picked, "Expected current SEA chunk file to corrupt in " + files.join(","));',
				'            fs.writeFileSync(path.join(item.dir, picked), "{broken_current_auth", "utf8");',
				'            res();',
				'          }, 150);',
				'        });',
				'      });',
				'    }',
				'    gun.get("config/app").put({ theme: "dark", limit: 42, era: "current" }, checkBase);',
				'    gun.get("p00").put({ name: "Person_0" }, checkBase);',
				'  });',
				'}',
				'function runOne(item, idx){',
				'  return prepareCurrentBad(item).then(function(){',
				'    return new Promise(function(res, rej){',
				'      var gun = Gun({ file: item.dir, chunk: 1024, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
				'      var user = gun.user();',
				'      var authDone = false;',
				'      var to = setTimeout(function(){ if(!authDone){ authDone = true; afterBadAuth({ err: "timeout" }); } }, 2000);',
				'      user.auth("mig_alice", "correct-horse-battery-staple", function(ack){',
				'        if(authDone){ return }',
				'        authDone = true; clearTimeout(to);',
				'        afterBadAuth(ack);',
				'      }, { retries: 0 });',
				'      function afterBadAuth(ack){',
				'        try{',
				'          if(item.era === "0.2019.1228" || item.era === "0.2020.1241"){ assert(ack && ack.err, item.era + ": expected auth error for corrupted account"); }',
				'        }catch(e){ rej(e); return }',
				'        readNode(gun, "config/app", function(d){ return d.theme === "dark" && d.era === item.era; }).then(function(){',
				'          return readNode(gun, "p00", function(d){ return d.name === "Person_0"; });',
				'        }).then(function(){',
				'          if(item.checkReport){',
				'            var cPath = path.join(path.dirname(item.dir), "old_" + path.basename(item.dir) + "_corrupted");',
				'            assert(fs.existsSync(cPath), "Expected corrupt report file on " + item.era + ": " + cPath);',
				'            var rep = JSON.parse(fs.readFileSync(cPath, "utf8"));',
				'            assert(rep.totalCorrupted > 0);',
				'          }',
				'          return new Promise(function(resolveBob, rejectBob){',
				'            var u2 = gun.user();',
				'            u2.create("mig_bob_" + idx, "bob-strong-pass-99", function(cAck){',
				'              if(cAck && cAck.err){ rejectBob(new Error(cAck.err)); return }',
				'              u2.auth("mig_bob_" + idx, "bob-strong-pass-99", function(aAck){',
				'                if(!aAck || aAck.err){ rejectBob(new Error((aAck && aAck.err) || "bob auth fail")); return }',
				'                u2.get("profile").put({ bio: "bob_ok_" + idx }, function(){',
				'                  u2.get("profile").on(function(pd, pk, pm, ev){',
				'                    if(!pd || pd.bio !== "bob_ok_" + idx){ return }',
				'                    ev && ev.off(); resolveBob();',
				'                  });',
				'                });',
				'              });',
				'            });',
				'          });',
				'        }).then(res, rej);',
				'      }',
				'    });',
				'  });',
				'}',
				'var chain = Promise.resolve();',
				'for(var i = 0; i < items.length; i++){',
				'  (function(it, idx){ chain = chain.then(function(){ return runOne(it, idx); }); }(items[i], i));',
				'}',
				'chain.then(function(){ console.log("SEA_CORRUPT_ALL_OK"); process.exit(0); }).catch(function(e){ console.error(e); process.exit(1); });'
			].join('\n');

			const repoRoot = pathModule.resolve(__dirname, '../..');
			execFileProcess(
				process.execPath,
				['-e', script, repoRoot, JSON.stringify(cases)],
				{
					cwd: seaWorkDir,
					encoding: 'utf8',
					timeout: 30000
				},
				(err, stdout, stderr) => {
					rmTree(seaWorkDir);
					if (err) {
						done(new Error('Corrupt SEA child failed: ' + (stderr || stdout || err.message)));
						return;
					}
					expect(stdout.indexOf('SEA_CORRUPT_ALL_OK') !== -1).to.be(true);
					done();
				}
			);
		});

		it('isolates SEA chunk corruption in graph mode cleanly across 0.2019.1228, 0.2020.421, 0.2020.1241, and current (Node & Browser)', (done) => {
			let dirKey;
			let seaEras;
			if (!SNAPSHOTS) {
				return done();
			}
			seaEras = ['0.2019.1228', '0.2020.421', '0.2020.1241', 'current'];
			dirKey = encodeURIComponent(String.fromCharCode(28));

			function runSeaGraph(idx) {
				if (idx >= seaEras.length) {
					return done();
				}
				const era = seaEras[idx];
				const snapshot = getSnapshot(era);
				const seaPub = snapshot.meta.seaPub || 'cur_pub_mock';
				const badAuthKey = '~' + seaPub + '%1Bauth';
				const probeKey =
					(snapshot.meta.seaPub && snapshot.files[badAuthKey]) || era === 'current'
						? '~' + seaPub + '\u001bauth'
						: '~@mig_alice\u001b~';

				const env = setupSnapshotEnv(era, (files) => {
					if (era === 'current') {
						const dirTree = JSON.parse(files[dirKey]);
						const dirRadix = Radix();
						dirRadix.$ = dirTree;
						dirRadix('~@mig_alice', 1);
						dirRadix('~' + seaPub + '\u001bauth', 1);
						files[dirKey] = JSON.stringify(dirRadix.$);
						const aliasRad = Radix();
						aliasRad('~@mig_alice\u001b~' + seaPub, { ':': { '#': '~' + seaPub }, '>': 1700000000000 });
						files['~%40mig_alice'] = JSON.stringify(aliasRad.$);
						files[badAuthKey] = '{corrupt_sea_auth';
						return;
					}
					if (files[badAuthKey]) {
						files[badAuthKey] = '{corrupt_sea_auth';
					} else {
						files['~@mig_alice'] = '{corrupt_sea_alias';
					}
				});

				const gun = openGun(env.gunOpts());
				readOne(gun, 'config/app', (node) => {
					return node.theme === 'dark' && node.era === era;
				})
					.then(() => {
						return readOne(gun, 'p23', (node) => {
							return node.name === 'Person_23';
						});
					})
					.then(() => {
						return new Promise((resolve) => {
							const instance = Radisk.has[env.dir];
							instance(probeKey, () => {
								expect(instance.corrupted).to.be.ok();
								expect(instance.corrupted.totalCorrupted > 0).to.be(true);
								env.assertCorruptFileExists(true);
								resolve();
							});
						});
					})
					.then(() => {
						return putAck(gun, 'sea_after_corrupt', { ok: 'yes_' + era });
					})
					.then(() => {
						return readOne(gun, 'sea_after_corrupt', (node) => {
							return node.ok === 'yes_' + era;
						});
					})
					.then(() => {
						env.cleanUp();
						runSeaGraph(idx + 1);
					})
					.catch((err) => {
						env.cleanUp();
						done(err);
					});
			}
			runSeaGraph(0);
		});

		// Like makeMemStore but without list(), which is how the IndexedDB store behaves.
		function makeNoListStore(rawFiles) {
			return {
				get: function (file, callback) {
					const has = Object.prototype.hasOwnProperty.call(rawFiles, file);
					setTimeout(() => {
						callback(null, has ? rawFiles[file] : undefined);
					}, 1);
				},
				put: function (file, content, callback) {
					setTimeout(() => {
						rawFiles[file] = content;
						callback(null, 1);
					}, 1);
				}
			};
		}

		it('upgrades clean snapshots across all 5 versions without store.list (RindexedDB mode)', (done) => {
			if (!SNAPSHOTS) {
				return done();
			}

			function runEra(idx) {
				if (idx >= ALL_ERAS.length) {
					return done();
				}
				const era = ALL_ERAS[idx];
				const snapshot = getSnapshot(era);
				const rawFiles = cloneFiles(snapshot.files);
				const store = makeNoListStore(rawFiles);
				const dir = 'rad_mig_nolist_clean_' + era.replace(/[^a-z0-9]/gi, '_') + '_' + ++storeSeq;
				const options = {
					file: dir,
					chunk: 1024,
					until: 1,
					store,
					rfs: false,
					radisk: true,
					localStorage: false,
					multicast: false,
					axe: false,
					peers: [],
					corruptedFile: false
				};
				const gun1 = openGun(options);
				readOne(gun1, 'config/app', (node) => {
					return node.era === era && node.theme === 'dark';
				})
					.then(() => {
						return readOne(gun1, 'p00', (node) => {
							return node.name === 'Person_0' && typeof node.tricky !== 'undefined';
						});
					})
					.then(() => {
						return readOne(gun1, 'p23', (node) => {
							return node.name === 'Person_23' && node.age === 43;
						});
					})
					.then(() => {
						return readOne(gun1, 'special/key*with%chars', (node) => {
							return node.val === 'star%2A&pct%1B' && typeof node.emptyStr !== 'undefined';
						});
					})
					.then(() => {
						const writes = [];
						for (let waveIndex = 0; waveIndex < 6; waveIndex++) {
							writes.push(
								putAck(gun1, 'nl' + padToTwoDigits(waveIndex), { idx: waveIndex, pad: repeatStr('n', 90) })
							);
						}
						return Promise.all(writes);
					})
					.then(() => {
						const instance1 = Radisk.has[dir];
						expect(!instance1.corrupted || instance1.corrupted.totalCorrupted === 0).to.be(true);
						delete Radisk.has[dir];
						const gun2 = openGun(options);
						return readOne(gun2, 'p23', (node) => {
							return node.name === 'Person_23';
						}).then(() => {
							let chain = Promise.resolve();
							for (let waveIndex = 0; waveIndex < 6; waveIndex++) {
								(function (index) {
									chain = chain.then(() => {
										return readOne(gun2, 'nl' + padToTwoDigits(index), (node) => {
											return node.idx === index && !!node.pad;
										});
									});
								})(waveIndex);
							}
							return chain;
						});
					})
					.then(() => {
						delete Radisk.has[dir];
						runEra(idx + 1);
					})
					.catch((err) => {
						delete Radisk.has[dir];
						done(err);
					});
			}
			runEra(0);
		});

		it('survives corrupted %1C directory and corrupted chunk across all 5 versions without store.list (RindexedDB mode)', (done) => {
			let dirKey;
			if (!SNAPSHOTS) {
				return done();
			}
			dirKey = encodeURIComponent(String.fromCharCode(28));

			function runCorruptNoList(idx) {
				if (idx >= ALL_ERAS.length) {
					return done();
				}
				const era = ALL_ERAS[idx];
				const isRad = era === '0.2019.627';
				const snapshot = getSnapshot(era);
				const rawFiles = cloneFiles(snapshot.files);
				rawFiles[dirKey] = isRad ? String.fromCharCode(31) + '+-5#bad' : '{broken_dir_nolist';
				const dataKeys = Object.keys(rawFiles)
					.filter((fileName) => {
						return fileName !== dirKey && fileName !== '!' && fileName.indexOf('~') !== 0;
					})
					.sort();
				const badChunkKey = dataKeys[Math.min(2, dataKeys.length - 1)];
				rawFiles[badChunkKey] = isRad ? '' : '{broken_chunk_nolist';
				const store = makeNoListStore(rawFiles);
				const dir = 'rad_mig_nolist_corrupt_' + era.replace(/[^a-z0-9]/gi, '_') + '_' + ++storeSeq;
				const options = {
					file: dir,
					chunk: 1024,
					until: 1,
					store,
					rfs: false,
					radisk: true,
					localStorage: false,
					multicast: false,
					axe: false,
					peers: [],
					corruptedFile: false
				};
				const gun1 = openGun(options);
				readOne(gun1, 'config/app', (node) => {
					return node.theme === 'dark';
				})
					.catch(() => {
						// %1C could not rebuild without list(), so old chunks may not be indexed; verify crash immunity & fresh writes
					})
					.then(() => {
						return new Promise((resolve) => {
							const instance = Radisk.has[dir];
							instance(decodeURIComponent(badChunkKey) + '_probe', () => {
								expect(instance.corrupted).to.be.ok();
								expect(instance.corrupted.totalCorrupted > 0).to.be(true);
								resolve();
							});
						});
					})
					.then(() => {
						return putAck(gun1, 'nolist_fresh_' + idx, { ok: 'yes', num: 42 + idx });
					})
					.then(() => {
						delete Radisk.has[dir];
						const gun2 = openGun(options);
						return readOne(gun2, 'nolist_fresh_' + idx, (node) => {
							return node.ok === 'yes' && node.num === 42 + idx;
						});
					})
					.then(() => {
						delete Radisk.has[dir];
						runCorruptNoList(idx + 1);
					})
					.catch((err) => {
						delete Radisk.has[dir];
						done(err);
					});
			}
			runCorruptNoList(0);
		});

		it('accumulates old_*_corrupted across 3 restarts and preserves tombstones across all 5 versions', (done) => {
			if (!SNAPSHOTS) {
				return done();
			}

			function runLifecycle(era) {
				const dirKey = encodeURIComponent(String.fromCharCode(28));
				const snapshot = getSnapshot(era);
				const pool = Object.keys(snapshot.files)
					.filter((fileName) => {
						return (
							fileName !== dirKey &&
							fileName !== '!' &&
							fileName.indexOf('~') !== 0 &&
							fileName.indexOf('p') === 0
						);
					})
					.sort();
				expect(pool.length >= 2).to.be(true);
				const fileA = pool[Math.min(pool.length - 2, 2)];
				const fileB = pool[Math.min(pool.length - 1, 6)];
				const probeA = decodeURIComponent(fileA) + '_probe';
				const probeB = decodeURIComponent(fileB) + '_probe';
				const keyA = decodeURIComponent(fileA);
				const keyB = decodeURIComponent(fileB);

				const env = setupSnapshotEnv(era, (files) => {
					files[fileA] = era === '0.2019.627' ? String.fromCharCode(31) + '+-5#bad' : '{corrupt_a';
				});
				let corruptedAfterRestart1 = 0;

				// Restart 1: corrupt fileA -> quarantined + tombstoned 0 in %1C
				const gun1 = openGun(env.gunOpts());
				return readOne(gun1, 'config/app', (node) => {
					return node.theme === 'dark';
				})
					.then(() => {
						return new Promise((resolve) => {
							const instance1 = Radisk.has[env.dir];
							instance1(probeA, () => {
								const report1 = env.assertCorruptFileExists(true);
								if (report1) {
									expect(report1.restarts).to.be(1);
									expect(report1.corrupted[keyA]).to.be.ok();
								}
								expect(instance1.corrupted.restarts).to.be(1);
								expect(instance1.corrupted.corrupted[keyA]).to.be.ok();
								corruptedAfterRestart1 = instance1.corrupted.totalCorrupted;
								expect(corruptedAfterRestart1 > 0).to.be(true);
								resolve();
							});
						});
					})
					.then(() => {
						// Restart 2: no new corruption -> tombstoned fileA stays 0, totalCorrupted does NOT increase
						resetInstanceCache(env.dir);
						const gun2 = openGun(env.gunOpts());
						return readOne(gun2, 'config/app', (node) => {
							return node.theme === 'dark';
						})
							.then(() => {
								return putAck(gun2, 'r2_new', { stage: 2 });
							})
							.then(() => {
								return new Promise((resolve) => {
									const instance2 = Radisk.has[env.dir];
									instance2(probeA, () => {
										expect(instance2.list(keyA)).to.be(0);
										const report2 = env.assertCorruptFileExists(true);
										if (report2) {
											expect(report2.totalCorrupted).to.be(corruptedAfterRestart1);
										}
										if (instance2.corrupted) {
											expect(instance2.corrupted.totalCorrupted).to.be(corruptedAfterRestart1);
										}
										resolve();
									});
								});
							});
					})
					.then(() => {
						// Restart 3: corrupt fileB -> both fileA and fileB entries retained, restarts === 2
						if (!isBrowser) {
							fsModule.writeFileSync(
								pathModule.join(env.dir, fileB),
								era === '0.2019.627' ? '' : '{corrupt_b',
								'utf8'
							);
						}
						resetInstanceCache(env.dir);
						const gun3 = openGun(env.gunOpts());
						return readOne(gun3, 'r2_new', (node) => {
							return node.stage === 2;
						}).then(() => {
							return new Promise((resolve) => {
								const instance3 = Radisk.has[env.dir];
								if (isBrowser) {
									instance3.corrupt(keyB, 'corrupt_b_browser', { noQuarantine: true });
									const reportB = env.assertCorruptFileExists(true);
									if (reportB) {
										expect(reportB.restarts).to.be(2);
										expect(reportB.totalCorrupted > corruptedAfterRestart1).to.be(true);
										expect(reportB.corrupted[keyA]).to.be.ok();
										expect(reportB.corrupted[keyB]).to.be.ok();
									}
									resolve();
									return;
								}
								instance3(probeB, () => {
									const report3 = env.assertCorruptFileExists(true);
									expect(report3.restarts).to.be(2);
									expect(report3.totalCorrupted > corruptedAfterRestart1).to.be(true);
									expect(report3.corrupted[keyA]).to.be.ok();
									expect(report3.corrupted[keyB]).to.be.ok();
									resolve();
								});
							});
						});
					})
					.then(
						() => {
							env.cleanUp();
						},
						(err) => {
							env.cleanUp();
							throw err;
						}
					);
			}

			let chain = Promise.resolve();
			for (let eraIndex = 0; eraIndex < ALL_ERAS.length; eraIndex++) {
				(function (era) {
					chain = chain.then(() => {
						return runLifecycle(era);
					});
				})(ALL_ERAS[eraIndex]);
			}
			chain.then(() => {
				done();
			}, done);
		});

		it('mirrors corruption stats into lib/stats.js stay.old_radata_corrupted across all 5 versions in Node', (done) => {
			if (isBrowser || !SNAPSHOTS) {
				return done();
			}
			const repoRoot = pathModule.resolve(__dirname, '../..');
			const tempParent = fsModule.mkdtempSync(pathModule.join(osModule.tmpdir(), 'rad-stats-wrap-'));
			const entries = [];
			const cleanupFiles = [];

			for (let eraIndex = 0; eraIndex < ALL_ERAS.length; eraIndex++) {
				const era = ALL_ERAS[eraIndex];
				const safe = era.replace(/[^a-z0-9]/gi, '_');
				const baseName = 'radmigstats_' + process.pid + '_' + ++storeSeq + '_' + safe;
				const dataDir = pathModule.join(tempParent, baseName);
				const statsFile = pathModule.join(repoRoot, 'stats.' + baseName);
				const corruptPath = pathModule.join(tempParent, 'old_' + baseName + '_corrupted');
				cleanupFiles.push(statsFile);
				cleanupFiles.push(corruptPath);
				fsModule.mkdirSync(dataDir);
				const files = cloneFiles(getSnapshot(era).files);
				const pool = Object.keys(files)
					.filter((fileName) => {
						return fileName !== '%1C' && fileName !== '!' && fileName.indexOf('p') === 0;
					})
					.sort();
				const badChunk = pool[Math.min(2, pool.length - 1)];
				files[badChunk] = era === '0.2019.627' ? String.fromCharCode(31) + '+-5#bad' : '{corrupt_for_stats';
				const fileNames = Object.keys(files);
				for (let fileIndex = 0; fileIndex < fileNames.length; fileIndex++) {
					fsModule.writeFileSync(
						pathModule.join(dataDir, fileNames[fileIndex]),
						files[fileNames[fileIndex]],
						'utf8'
					);
				}
				entries.push({
					era,
					dataDir,
					badProbe: decodeURIComponent(badChunk) + '_probe',
					statsFile
				});
			}

			const script = [
				'var fs = require("fs");',
				'var repoRoot = process.argv[1];',
				'var entries = JSON.parse(process.argv[2]);',
				'var Gun = require(require("path").join(repoRoot, "index.js"));',
				'var Radisk = require(require("path").join(repoRoot, "lib", "radisk.js"));',
				'var readyCount = 0;',
				'entries.forEach(function(item){',
				'  var gun = Gun({ file: item.dataDir, chunk: 1024, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
				'  var inst = Radisk.has[item.dataDir];',
				'  gun.get("config/app").on(function(d, k, m, ev){',
				'    if(!d || d.theme !== "dark"){ return }',
				'    ev && ev.off();',
				'    inst(item.badProbe, function(){ readyCount++; });',
				'  });',
				'});',
				'var tries = 0;',
				'var iv = setInterval(function(){',
				'  tries++;',
				'  var ok = 0;',
				'  for(var i = 0; i < entries.length; i++){',
				'    var sf = entries[i].statsFile;',
				'    if(fs.existsSync(sf)){',
				'      try{',
				'        var st = JSON.parse(fs.readFileSync(sf, "utf8"));',
				'        if(st && st.stay && st.stay.old_radata_corrupted && st.stay.old_radata_corrupted.totalCorrupted >= 1){ ok++; }',
				'      }catch(e){}',
				'    }',
				'  }',
				'  if(ok === entries.length){',
				'    clearInterval(iv);',
				'    console.log("STATS_ALL_MIRROR_OK:" + ok);',
				'    process.exit(0);',
				'    return;',
				'  }',
				'  if(tries > 80){ clearInterval(iv); console.error("MIRROR_TIMEOUT:" + ok + "/" + entries.length + " ready=" + readyCount); process.exit(2); }',
				'}, 200);'
			].join('\n');

			execFileProcess(
				process.execPath,
				['-e', script, repoRoot, JSON.stringify(entries)],
				{
					cwd: tempParent,
					encoding: 'utf8',
					timeout: 22000
				},
				(err, stdout, stderr) => {
					rmTree(tempParent);
					for (let fileIndex = 0; fileIndex < cleanupFiles.length; fileIndex++) {
						try {
							if (fsModule.existsSync(cleanupFiles[fileIndex])) {
								fsModule.unlinkSync(cleanupFiles[fileIndex]);
							}
						} catch (e) {}
					}
					if (err) {
						done(new Error('Stats mirror child failed: ' + (stderr || stdout || err.message)));
						return;
					}
					expect(stdout.indexOf('STATS_ALL_MIRROR_OK:' + ALL_ERAS.length) !== -1).to.be(true);
					done();
				}
			);
		});
	});

	describe('SIGKILL & SIGTERM crash durability (active version & mid-upgrade across all versions)', function () {
		this.timeout(1000 * 60);

		// Runs source text in a child process and sends it `signal` killAfterGoMs after it reports that it started writing
		// (never if null). Resolves with its exit code, signal and output.
		function runChildWithSignal(script, env, signal, killAfterGoMs) {
			return new Promise((resolve) => {
				const child = spawnProcess(process.execPath, ['-e', script], {
					env: Object.assign({}, process.env, env),
					stdio: ['ignore', 'pipe', 'pipe']
				});
				let result = '';
				let err = '';
				let armed = false;
				let timer = null;
				const safetyTimer = setTimeout(() => {
					try {
						child.kill('SIGKILL');
					} catch (e) {}
				}, 9000);
				child.stdout.on('data', (chunk) => {
					result += chunk;
					if (
						!armed &&
						killAfterGoMs !== null &&
						killAfterGoMs !== undefined &&
						result.indexOf('GO_WRITE') !== -1
					) {
						armed = true;
						timer = setTimeout(() => {
							try {
								child.kill(signal || 'SIGKILL');
							} catch (e) {}
						}, killAfterGoMs);
					}
				});
				child.stderr.on('data', (chunk) => {
					err += chunk;
				});
				child.on('exit', (exitCode, exitSignal) => {
					clearTimeout(safetyTimer);
					if (timer) {
						clearTimeout(timer);
					}
					resolve({ code: exitCode, sig: exitSignal, out: result, err, armed });
				});
			});
		}

		it('survives repeated mid-split SIGKILL and SIGTERM crashes on current active version (migrate on & off)', (done) => {
			let sweepScript;
			let verifyScript;
			let writerScript;
			let finished;
			let tempRoot;
			let repoRoot;
			if (isBrowser) {
				return done();
			}
			repoRoot = pathModule.resolve(__dirname, '../..');
			tempRoot = fsModule.mkdtempSync(pathModule.join(osModule.tmpdir(), 'rad-active-sigkill-'));
			finished = false;
			function finish(err) {
				if (finished) {
					return;
				}
				finished = true;
				rmTree(tempRoot);
				done(err);
			}

			writerScript = [
				'var fs = require("fs");',
				'var Gun = require(process.env.REPO);',
				'var gun = Gun({ file: process.env.DIR, radisk: true, localStorage: false, multicast: false, axe: false, chunk: 600, until: 1, migrate: process.env.MIG !== "0" });',
				'var prefix = process.env.PREFIX, waves = +process.env.WAVES, per = +process.env.PER, log = process.env.LOG;',
				'var total = waves * per, doneCount = 0;',
				'process.stdout.write("GO_WRITE\\n");',
				'function fireWave(w){',
				'  for(var i = 0; i < per; i++){',
				'    (function(idx){',
				'      var id = prefix + "w" + w + "_" + ("000" + idx).slice(-3);',
				'      var val = "v_" + id + "_" + new Array(45).join("x");',
				'      gun.get(id).put({ v: val, n: idx, w: w }, function(ack){',
				'        if(ack && !ack.err){',
				'          fs.appendFileSync(log, id + "\\n");',
				'          if(++doneCount === total){ console.log("ALL_ACKED " + doneCount); process.exit(0); }',
				'        }',
				'      });',
				'    }(i));',
				'  }',
				'  if(w + 1 < waves){ setTimeout(function(){ fireWave(w + 1); }, 8); }',
				'}',
				'fireWave(0);'
			].join('\n');

			verifyScript = [
				'var fs = require("fs");',
				'var Gun = require(process.env.REPO);',
				'var gun = Gun({ file: process.env.DIR, radisk: true, localStorage: false, multicast: false, axe: false, chunk: 600, until: 1, migrate: process.env.MIG !== "0" });',
				'var rawIds = fs.readFileSync(process.env.LOG, "utf8").trim().split("\\n").filter(Boolean);',
				'var seen = {}, list = [];',
				'for(var i = 0; i < rawIds.length; i++){ if(!seen[rawIds[i]]){ seen[rawIds[i]] = 1; list.push(rawIds[i]); } }',
				'var left = list.length, miss = 0;',
				'if(!left){ console.log("VERIFIED 0 0"); process.exit(0); }',
				'var to = setTimeout(function(){ console.error("VERIFY_TIMEOUT left=" + left); process.exit(2); }, 5000);',
				'list.forEach(function(id){',
				'  gun.get(id).once(function(d){',
				'    if(!d || "string" !== typeof d.v || 0 !== d.v.indexOf("v_" + id + "_")){ miss++; }',
				'    if(--left === 0){ clearTimeout(to); console.log("VERIFIED " + list.length + " " + miss); process.exit(miss ? 1 : 0); }',
				'  });',
				'});'
			].join('\n');

			sweepScript = [
				'var Gun = require(process.env.REPO);',
				'var souls = JSON.parse(process.env.SOULS);',
				'var gun = Gun({ file: process.env.DIR, radisk: true, localStorage: false, multicast: false, axe: false, chunk: 600, until: 1 });',
				'var left = souls.length;',
				'if(!left){ process.exit(0); }',
				'var to = setTimeout(function(){ process.exit(2); }, 5000);',
				'souls.forEach(function(s){',
				'  gun.get(s).put({ _sweep: 1 }, function(ack){',
				'    if(ack && ack.err){ clearTimeout(to); process.exit(1); return }',
				'    if(--left === 0){ setTimeout(function(){ clearTimeout(to); console.log("SWEEP_OK"); process.exit(0); }, 80); }',
				'  });',
				'});'
			].join('\n');

			function runMode(migrateFlag) {
				const modeDir = pathModule.join(tempRoot, 'mode_mig_' + migrateFlag);
				const dataDir = pathModule.join(modeDir, 'data');
				const ackLog = pathModule.join(modeDir, 'acked.txt');
				const corruptPath = pathModule.join(modeDir, 'old_data_corrupted');
				fsModule.mkdirSync(modeDir, { recursive: true });
				fsModule.writeFileSync(ackLog, '');

				return runChildWithSignal(
					writerScript,
					{
						REPO: repoRoot,
						DIR: dataDir,
						PREFIX: 'base_',
						WAVES: '2',
						PER: '20',
						LOG: ackLog,
						MIG: migrateFlag
					},
					null,
					null
				).then((baseline) => {
					let sigtermed;
					let sigkilled;
					let rounds;
					expect(baseline.code).to.be(0);
					rounds = migrateFlag === '1' ? 8 : 6;
					sigkilled = 0;
					sigtermed = 0;

					function nextRound(round) {
						if (round >= rounds) {
							return Promise.resolve().then(() => {
								let firstSoul;
								expect(sigkilled > 0).to.be(true);
								expect(fsModule.existsSync(corruptPath)).to.be(false);
								if (migrateFlag !== '1') {
									return;
								}

								const afterInitAudit = auditNodeDir(dataDir);
								expect(afterInitAudit.orphans).to.be(0);
								expect(afterInitAudit.unparsable).to.be(0);

								const sweepSouls = [];
								const seenSoul = {};
								const files = fsModule.readdirSync(dataDir).sort();
								for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
									const fileName = files[fileIndex];
									if (fileName === '%1C' || fileName[0] === '.' || fileName.slice(-4) === '.tmp') {
										continue;
									}
									firstSoul = null;
									walkRawFileKeys(
										fsModule.readFileSync(pathModule.join(dataDir, fileName), 'utf8'),
										(value, key) => {
											if (firstSoul) {
												return true;
											}
											const soul = key.split(String.fromCharCode(27))[0];
											if (soul && !seenSoul[soul]) {
												firstSoul = soul;
												seenSoul[soul] = 1;
											}
										}
									);
									if (firstSoul) {
										sweepSouls.push(firstSoul);
									}
								}

								return runChildWithSignal(
									sweepScript,
									{
										REPO: repoRoot,
										DIR: dataDir,
										SOULS: JSON.stringify(sweepSouls)
									},
									null,
									null
								).then((sweep) => {
									expect(sweep.code).to.be(0);
									const sweepAudit = auditNodeDir(dataDir);
									expect(sweepAudit.unparsable).to.be(0);
									expect(sweepAudit.orphans).to.be(0);
									expect(sweepAudit.mislocatedKeys).to.be(0);
									expect(sweepAudit.duplicateKeys).to.be(0);
									expect(fsModule.existsSync(corruptPath)).to.be(false);
									return runChildWithSignal(
										verifyScript,
										{
											REPO: repoRoot,
											DIR: dataDir,
											LOG: ackLog,
											MIG: migrateFlag
										},
										null,
										null
									).then((finalVerify) => {
										expect(finalVerify.code).to.be(0);
									});
								});
							});
						}

						const killSignal = round % 4 === 3 ? 'SIGTERM' : 'SIGKILL';
						const delay = 2 + ((round * 6) % 24);
						return runChildWithSignal(
							writerScript,
							{
								REPO: repoRoot,
								DIR: dataDir,
								PREFIX: 'r' + round + '_',
								WAVES: '6',
								PER: '20',
								LOG: ackLog,
								MIG: migrateFlag
							},
							killSignal,
							delay
						)
							.then((crash) => {
								if (crash.sig === 'SIGKILL') {
									sigkilled++;
								}
								if (crash.sig === 'SIGTERM') {
									sigtermed++;
								}
								const audit = auditNodeDir(dataDir);
								expect(audit.unparsable).to.be(0);
								return runChildWithSignal(
									verifyScript,
									{
										REPO: repoRoot,
										DIR: dataDir,
										LOG: ackLog,
										MIG: migrateFlag
									},
									null,
									null
								);
							})
							.then((verify) => {
								expect(verify.code).to.be(0);
								return nextRound(round + 1);
							});
					}

					return nextRound(0);
				});
			}

			runMode('1')
				.then(() => {
					return runMode('0');
				})
				.then(() => {
					finish();
				})
				.catch(finish);
		});

		it('survives mid-upgrade SIGKILL crashes across all 8 historical snapshots and old2020json', (done) => {
			let upgVerify;
			let upgWriter;
			let finished;
			let snapNames;
			let tempRoot;
			let repoRoot;
			if (isBrowser || !SNAPSHOTS) {
				return done();
			}
			repoRoot = pathModule.resolve(__dirname, '../..');
			tempRoot = fsModule.mkdtempSync(pathModule.join(osModule.tmpdir(), 'rad-upg-sigkill-'));
			snapNames = HISTORICAL_ERAS.concat(DIRTY_ERAS).concat(['old2020json']);
			finished = false;
			function finish(err) {
				if (finished) {
					return;
				}
				finished = true;
				rmTree(tempRoot);
				done(err);
			}

			upgWriter = [
				'var Gun = require(process.env.REPO);',
				'var gun = Gun({ file: process.env.DIR, radisk: true, localStorage: false, multicast: false, axe: false, chunk: +process.env.CHUNK, until: 1 });',
				'var ids = JSON.parse(process.env.IDS);',
				'process.stdout.write("GO_WRITE\\n");',
				'ids.forEach(function(id){ gun.get(id).put({ _sig: +process.env.ROUND }); });',
				'for(var i = 0; i < 30; i++){',
				'  gun.get("upg_" + process.env.ROUND + "_" + i).put({ seq: i, pad: new Array(40).join("z") });',
				'}'
			].join('\n');

			upgVerify = [
				'var assert = require("assert");',
				'var Gun = require(process.env.REPO);',
				'var gun = Gun({ file: process.env.DIR, radisk: true, localStorage: false, multicast: false, axe: false, chunk: +process.env.CHUNK, until: 1 });',
				'var spec = JSON.parse(process.env.SPEC);',
				'var ids = spec.ids, left = ids.length, miss = 0;',
				'var extraCheck = (spec.kind === "standard" || spec.kind === "old2020json") ? 1 : 0;',
				'var totalWait = left + extraCheck;',
				'var to = setTimeout(function(){ console.error("UPG_VERIFY_TIMEOUT left=" + totalWait); process.exit(2); }, 6000);',
				'function hit(ok){',
				'  if(!ok){ miss++; }',
				'  if(--totalWait === 0){ clearTimeout(to); console.log("UPG_VERIFIED " + miss); process.exit(miss ? 1 : 0); }',
				'}',
				'ids.forEach(function(id){',
				'  var answered = false;',
				'  gun.get(id).on(function(d, k, m, ev){',
				'    if(answered || !d){ return }',
				'    if(spec.kind === "old2020json"){ if(d.paste === "hello world!!!"){ answered = true; ev && ev.off(); hit(true); } return }',
				'    if("string" === typeof d.name){ answered = true; ev && ev.off(); hit(true); }',
				'  });',
				'});',
				'if(extraCheck){',
				'  var eAns = false;',
				'  if(spec.kind === "standard"){',
				'    gun.get("config/app").on(function(d, k, m, ev){ if(!eAns && d && d.era === spec.era && d.theme === "dark"){ eAns = true; ev && ev.off(); hit(true); } });',
				'  } else {',
				'    gun.get("#").on(function(d, k, m, ev){ if(!eAns && d && d["uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek="] === "hello world"){ eAns = true; ev && ev.off(); hit(true); } });',
				'  }',
				'}'
			].join('\n');

			function runSnap(snapIndex) {
				let kills;
				let chunkSize;
				let ids;
				let dataDir;
				if (snapIndex >= snapNames.length) {
					return Promise.resolve();
				}
				const name = snapNames[snapIndex];
				const snapshot = getSnapshot(name);
				const meta = snapshot.meta;
				const caseDir = pathModule.join(tempRoot, 'case_' + snapIndex);
				dataDir = pathModule.join(caseDir, 'data');
				const corruptPath = pathModule.join(caseDir, 'old_data_corrupted');
				fsModule.mkdirSync(dataDir, { recursive: true });
				const fileNames = Object.keys(snapshot.files);
				for (let fileIndex = 0; fileIndex < fileNames.length; fileIndex++) {
					fsModule.writeFileSync(
						pathModule.join(dataDir, fileNames[fileIndex]),
						snapshot.files[fileNames[fileIndex]],
						'utf8'
					);
				}

				ids = [];
				if (meta.kind === 'standard') {
					for (let personIndex = 0; personIndex < meta.count; personIndex++) {
						ids.push('p' + padToTwoDigits(personIndex));
					}
				} else if (meta.kind === 'dirty') {
					ids = meta.persistedNodeIds.slice();
				} else {
					ids = ['test'];
				}
				chunkSize = meta.chunk || 600;
				kills = 0;

				function killRound(round) {
					if (round >= 2) {
						return Promise.resolve();
					}
					return runChildWithSignal(
						upgWriter,
						{
							REPO: repoRoot,
							DIR: dataDir,
							CHUNK: String(chunkSize),
							ROUND: String(round),
							IDS: JSON.stringify(ids)
						},
						'SIGKILL',
						3 + round * 10
					).then((resolve) => {
						if (resolve.sig === 'SIGKILL') {
							kills++;
						}
						return killRound(round + 1);
					});
				}

				return killRound(0)
					.then(() => {
						expect(kills > 0).to.be(true);
						const audit = auditNodeDir(dataDir);
						expect(audit.unparsable).to.be(0);
						return runChildWithSignal(
							upgVerify,
							{
								REPO: repoRoot,
								DIR: dataDir,
								CHUNK: String(chunkSize),
								SPEC: JSON.stringify({ kind: meta.kind, era: meta.era, ids })
							},
							null,
							null
						);
					})
					.then((verify) => {
						expect(verify.code).to.be(0);
						if (!meta.unparsableFiles || !meta.unparsableFiles.length) {
							expect(fsModule.existsSync(corruptPath)).to.be(false);
						}
						return runSnap(snapIndex + 1);
					});
			}

			runSnap(0)
				.then(() => {
					finish();
				})
				.catch(finish);
		});
	});
})();
