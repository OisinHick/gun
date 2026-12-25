// Tests for lib/book.js and the Book based lib/radisk.js: text encoding, page lookups, splits and re-reads.
// Run with `mocha test/rad/book.js`, or in a browser page that already loaded Gun, book.js and radisk.js.
var root;
var Gun;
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

	describe('RAD', () => {
		const names = [
			'Adalard',
			'Adora',
			'Aia',
			'Albertina',
			'Alfie',
			'Allyn',
			'Amabil',
			'Ammamaria',
			'Andy',
			'Anselme',
			'Ardeen',
			'Armand',
			'Ashelman',
			'Aube',
			'Averyl',
			'Baker',
			'Barger',
			'Baten',
			'Bee',
			'Benia',
			'Bernat',
			'Bevers',
			'Bittner',
			'Bobbe',
			'Bonny',
			'Boyce',
			'Breech',
			'Brittaney',
			'Bryn',
			'Burkitt',
			'Cadmann',
			'Campagna',
			'Carlee',
			'Carver',
			'Cavallaro',
			'Chainey',
			'Chaunce',
			'Ching',
			'Cianca',
			'Claudina',
			'Clyve',
			'Colon',
			'Cooke',
			'Corrina',
			'Crawley',
			'Cullie',
			'Dacy',
			'Daniela',
			'Daryn',
			'Deedee',
			'Denie',
			'Devland',
			'Dimitri',
			'Dolphin',
			'Dorinda',
			'Dream',
			'Dunham',
			'Eachelle',
			'Edina',
			'Eisenstark',
			'Elish',
			'Elvis',
			'Eng',
			'Erland',
			'Ethan',
			'Evelyn',
			'Fairman',
			'Faus',
			'Fenner',
			'Fillander',
			'Flip',
			'Foskett',
			'Fredette',
			'Fullerton',
			'Gamali',
			'Gaspar',
			'Gemina',
			'Germana',
			'Gilberto',
			'Giuditta',
			'Goer',
			'Gotcher',
			'Greenstein',
			'Grosvenor',
			'Guthrey',
			'Haldane',
			'Hankins',
			'Harriette',
			'Hayman',
			'Heise',
			'Hepsiba',
			'Hewie',
			'Hiroshi',
			'Holtorf',
			'Howlond',
			'Hurless',
			'Ieso',
			'Ingold',
			'Isidora',
			'Jacoba',
			'Janelle',
			'Jaye',
			'Jennee',
			'Jillana',
			'Johnson',
			'Josy',
			'Justinian',
			'Kannan',
			'Kast',
			'Keeley',
			'Kennett',
			'Kho',
			'Kiran',
			'Knowles',
			'Koser',
			'Kroll',
			'LaMori',
			'Lanctot',
			'Lasky',
			'Laverna',
			'Leff',
			'Leonanie',
			'Lewert',
			'Lilybel',
			'Lissak',
			'Longerich',
			'Lou',
			'Ludeman',
			'Lyman',
			'Madai',
			'Maia',
			'Malvina',
			'Marcy',
			'Maris',
			'Martens',
			'Mathilda',
			'Maye',
			'McLain',
			'Melamie',
			'Meras',
			'Micco',
			'Millburn',
			'Mittel',
			'Montfort',
			'Moth',
			'Mutz',
			'Nananne',
			'Nazler',
			'Nesta',
			'Nicolina',
			'Noellyn',
			'Nuli',
			'Ody',
			'Olympie',
			'Orlena',
			'Other',
			'Pain',
			'Parry',
			'Paynter',
			'Pentheas',
			'Pettifer',
			'Phyllida',
			'Plath',
			'Posehn',
			'Proulx',
			'Quinlan',
			'Raimes',
			'Ras',
			'Redmer',
			'Renelle',
			'Ricard',
			'Rior',
			'Rocky',
			'Ron',
			'Rosetta',
			'Rubia',
			'Ruttger',
			'Salbu',
			'Sandy',
			'Saw',
			'Scholz',
			'Secor',
			'September',
			'Shanleigh',
			'Shenan',
			'Sholes',
			'Sig',
			'Sisely',
			'Soble',
			'Spanos',
			'Stanwinn',
			'Stevie',
			'Stu',
			'Suzanne',
			'Tacy',
			'Tanney',
			'Tekla',
			'Thackeray',
			'Thomasin',
			'Tilla',
			'Tomas',
			'Tracay',
			'Tristis',
			'Ty',
			'Urana',
			'Valdis',
			'Vasta',
			'Vezza',
			'Vitoria',
			'Wait',
			'Warring',
			'Weissmann',
			'Whetstone',
			'Williamson',
			'Wittenburg',
			'Wymore',
			'Yoho',
			'Zamir',
			'Zimmermann'
		];

		const opt = {};
		opt.file = 'radatatest';
		const RAD = setTimeout.RAD || require('../../lib/radisk');
		const Book = setTimeout.Book || require('../../lib/book');
		opt.chunk = 1000;
		const rad = RAD(opt);
		const ESCAPE = String.fromCharCode(27);

		describe('Book', function () {
			this.timeout(1000 * 9);

			it('deleting old RAD tests (may take long time)', (done) => {
				done(); // Mocha only prints a test when it is done, so announce the slow step with this one.
			});

			it('deleted', function (done) {
				this.timeout(60 * 1000);
				if (!Gun.window) {
					return done();
				}
				if (root.localStorage) {
					root.localStorage.clear();
				}
				indexedDB.deleteDatabase('radatatest').onsuccess = function (e) {
					done();
				};
			});

			describe('Book Format', (done) => {
				const B = Book;
				it('encode decode', () => {
					expect(B.decode(B.encode(null))).to.be(null);
					expect(B.decode(B.encode(false))).to.be(false);
					expect(B.decode(B.encode(true))).to.be(true);
					expect(B.decode(B.encode(0))).to.be(0);
					expect(B.decode(B.encode(-Infinity))).to.be(-Infinity);
					expect(B.decode(B.encode(Infinity))).to.be(Infinity);
					expect(B.decode(B.encode(1))).to.be(1);
					expect(B.decode(B.encode(2))).to.be(2);
					expect(B.decode(B.encode(1.2))).to.be(1.2);
					expect(B.decode(B.encode(1234.56789))).to.be(1234.56789);
					expect(B.decode(B.encode(''))).to.be('');
					expect(B.decode(B.encode('hello world'))).to.be('hello world');
					expect(B.decode(B.encode('he||o'))).to.be('he||o');
					expect(B.decode(B.encode('ho|y ha|o'))).to.be('ho|y ha|o');
					expect(B.decode(B.encode('he||||y'))).to.be('he||||y');
					expect(B.decode(B.encode('ho|\|ow'))).to.be('ho|\|ow');
					expect(B.decode(B.encode('so\\rrow'))).to.be('so\\rrow');
					expect(B.decode(B.encode('bo\\|\|row'))).to.be('bo\\|\|row');
					expect(
						B.decode(
							B.encode('||\áãbbçcddéẽffǵghhíĩj́jḱkĺlḿmńñóõṕpqqŕrśsttẃwúǘũxxýỹźzàbcdèfghìjklm̀ǹòpqrstùǜẁxỳz|')
						)
					).to.be('||\áãbbçcddéẽffǵghhíĩj́jḱkĺlḿmńñóõṕpqqŕrśsttẃwúǘũxxýỹźzàbcdèfghìjklm̀ǹòpqrstùǜẁxỳz|');
				});
				it('heal', () => {
					const page = '| |-|+|' + B.encode('he||o!') + '|+0|+42.69|' + B.encode('he|p') + '|+Infinity|';
					expect(B.slot(page)).to.be.eql([
						' ',
						'-',
						'+',
						'|2"he||o!',
						'+0',
						'+42.69',
						'|1"he|p',
						'+Infinity'
					]);
				});
				it.skip('encode decode object', () => {
					expect(B.decode(B.encode({ foo: 'bar', a: 1 }))).to.be.eql({ foo: 'bar', a: 1 });
				});
			});

			describe('BASIC API', (done) => {
				// TODO: slot("") and slot("ab") loop forever in the heal step; it must first detect that the page is not corrupted.

				it('write', (done) => {
					rad('hello', 'world', (err, ok) => {
						expect(err).to.not.be.ok();
						done();
					});
				});

				it('read', (done) => {
					rad('hello', (page, err) => {
						const value = page.get('hello');
						expect(value).to.be('world');
						done();
					});
				});
			});

			const prim = [
				null,
				'string',
				728858,
				BigInt(1000000000000000000000000000000000000000000000000000000000n),
				true,
				false,
				-Infinity,
				Infinity,
				-0
			];
			root.rad = rad;

			describe('can in-memory write & read all primitives', (done) => {
				prim.forEach((type) => {
					const book = setTimeout.Book();
					it('save ' + type, (done) => {
						setTimeout(() => {
							book('type-' + type, type);
							const value = book('type-' + type);
							expect(value).to.be(type);
							done();
						}, 1);
					});
				});
			});

			describe('can disk write & read all primitives', (done) => {
				prim.forEach((type) => {
					it('save ' + type, (done) => {
						setTimeout(() => {
							rad('type-' + type, type, (err, ok) => {
								expect(err).to.not.be.ok();
								rad('type-' + type, (page, err) => {
									const value = page.get('type-' + type);
									expect(value).to.be(type);
									done();
								});
							});
						}, 1);
					});
				});
			});

			describe('error on invalid primitives', () => {
				console.log(
					'TODO: TESTS! Add invalid data type tests, error checking. HINT: Maybe also add invisible ASCII character tests here too.'
				);
				it.skip('test invalid', (done) => {
					rad('type-NaN', NaN, (err, ok) => {
						expect(err).to.be.ok();
						done();
					});
				});
			});

			// Radisk handles a page in three ways, which the tests below must keep consistent:
			//   (A) read only: a page is read without parsing all of it, for speed.
			//   (B) read and write: a page is written that already exists on disk.
			//   (C) write only: a page is written that is new to disk.
			describe('Async Race Conditions', () => {
				it('make sure word does not get duplicated when data is re-saved after read', (done) => {
					const opt = { file: 'zadata' };
					const prev = RAD(opt);

					prev('helloz', 'world', (err, ok) => {
						prev('helloz', (page, err) => {
							prev('zalice', 'yay', (err) => {
								expect(page.text.split('helloz').length).to.be(2);
								done();
							});
						});
					});
				});

				it('make sure word does not get duplicated when data is re-saved after read <', (done) => {
					const opt = { file: 'azadata' };
					const prev = RAD(opt);

					prev('helloz', 'world', (err, ok) => {
						prev('helloz', (page, err) => {
							prev('azalice', 'yay', (err) => {
								expect(page.text.split('helloz').length).to.be(2);
								done();
							});
						});
					});
				});

				it('test if adding an in-memory word merges with previously written disk data', (done) => {
					const prev = RAD(opt);

					prev('pa-alice', 'hello', (err, ok) => {
						expect(err).to.not.be.ok();

						setTimeout(() => {
							const rad = RAD(opt);
							rad('pa-bob', 'banana', (err, ok) => {
								expect(err).to.not.be.ok();
								const text = rad.book.list[0].text;
								const keyIndex = text.indexOf('pa-alice');
								expect(keyIndex).to.not.be(-1);
								const valueIndex = text.indexOf('hello');
								expect(valueIndex - keyIndex < 'pa-alice'.length + 3).to.be.ok();
								done();
							});
						}, 99);
					});
				});

				it('test if adding an in-memory word merges with previously written disk data <', (done) => {
					const opt = { file: 'azadatab' };
					const prev = RAD(opt);

					prev('pa-alice', 'hello', (err, ok) => {
						expect(err).to.not.be.ok();

						setTimeout(() => {
							const rad = RAD(opt);
							rad('pa-alex', 'banana', (err, ok) => {
								expect(err).to.not.be.ok();
								const text = rad.book.list[0].text;
								const keyIndex = text.indexOf('pa-alice');
								expect(keyIndex).to.not.be(-1);
								const valueIndex = text.indexOf('hello');
								expect(valueIndex - keyIndex < 'pa-alice'.length + 3).to.be.ok();
								done();
							});
						}, 99);
					});
				});

				it('test if adding an in-memory escaped word merges with previously written disk data', (done) => {
					const opt = { file: 'badata' };
					const prev = RAD(opt);

					prev('ba-bob', 'hello', (err, ok) => {
						expect(err).to.not.be.ok();

						setTimeout(() => {
							const rad = RAD(opt);
							rad('ba-a|ice', 'banana', (err, ok) => {
								expect(err).to.not.be.ok();
								const text = rad.book.list[0].text;
								const keyIndex = text.indexOf('ba-a|ice');
								expect(keyIndex).to.not.be(-1);
								const valueIndex = text.indexOf('banana');
								expect(valueIndex - keyIndex < 'ba-a|ice'.length + 3).to.be.ok();
								const nextKeyIndex = text.indexOf('ba-bob');
								if (nextKeyIndex < keyIndex) {
									console.log('ERROR! Escaped word not sorted correctly!!!');
								}
								expect(nextKeyIndex > keyIndex).to.be.ok();
								done();
							});
						}, 99);
					});
				});

				it('test if updating an in-memory word merges with previously written disk data', (done) => {
					const opt = { file: 'pu-data' };
					const prev = RAD(opt);
					prev('pu-zach', 'zap');
					prev('pu-alex', 'yay');
					prev('pu-alice', 'hello', (err, ok) => {
						expect(err).to.not.be.ok();

						const rad = RAD(opt);
						rad('pu-alice', 'cool', (err, ok) => {
							expect(err).to.not.be.ok();
							const next = RAD(opt);
							next('pu-alice', (page, err) => {
								expect('cool').to.be(page.get('pu-alice'));
								done();
							});
						});
					});
				});
			});

			describe('Recursive Book Lookups', () => {
				// Value derived from the key and padded to be long enough to force several pages.
				function makeValue(key) {
					return key + String.random(99, 'a');
				}
				const opt = { file: 'gen' };
				let rad = RAD(opt);
				it('Generate more than 1 page', (done) => {
					const unusedIndex = 0;
					names.forEach((name) => {
						name = name.toLowerCase();
						rad(name, makeValue(name));

						clearTimeout(done.c);
						done.c = setTimeout(done, 99);
					});
				});

				it('Make sure parseless lookup works with incrementally parsed values', (done) => {
					rad = RAD(opt);
					rad('adora', (page, err) => {
						const value = page.get('adora');
						expect(makeValue('adora')).to.be(value);

						rad('aia', (page, err) => {
							const value = page.get('aia');
							expect(makeValue('aia')).to.be(value);
							done();
						});
					});
				});

				it('Read across the pages', (done) => {
					rad = RAD(opt);
					names.forEach((name) => {
						name = name.toLowerCase();
						rad(name + 'a', (page, err) => {
							const value = page.get(name);
							expect(makeValue(name)).to.be(value);

							clearTimeout(done.c);
							done.c = setTimeout(done, 99);
						});
					});
				});

				it.skip('index metadata', (done) => {
					localStorage.clear();
					const Book = setTimeout.Book;
					const rad = setTimeout.RAD();
					let i = 200;
					while (--i) {
						rad('store' + i, Math.random() + 'r' + Math.random());
					}
					console.log('switch test to a test of replication, maybe with panic');
					rad('store150', (page, err) => {
						console.log('<<<<<<<<<');
						page.meta = 'https://localhost:9876,https://localhost:9877';
						let i = 200;
						while (--i) {
							rad('store' + i + 'b', Math.random() + 'r' + Math.random());
						}
						console.log('>>>>>>>>>');
					});
				});
			});

			describe('API usage checks', () => {
				const opt = { file: 'search' };
				const search = RAD(opt);
				const book = Book();
				it('read results from in-memory data', async (done) => {
					book('hello', '1data');
					let results = book.page('wat').read();
					expect(results).to.be.eql(['1data']);
					book('hello', '1dataZ');
					results = book.page('wat').read();
					expect(results).to.be.eql(['1dataZ']);
					book('new', '2data');
					results = book.page('wat').read();
					expect(results).to.be.eql(['1dataZ', '2data']);
					done();
				});
			});

			console.log('Performance Tests: 2023 Nov 12, 60M put/sec, 120M get/sec, 1M get/sec with splits.');
		});

		const allNames = names;
		// Disabled by the `return;` below; the GUN level tests that do run are in rad.js.
		describe.skip('RAD + GUN', function () {
			return;
			this.timeout(1000 * 9);
			const chunkSize = 1000;
			Gun.on('opt', function (root) {
				root.opt.localStorage = false;
				if (Gun.window) {
					console.log('RAD disabling localStorage during tests.');
				}
				this.to.next(root);
			});
			const gun = Gun({ chunk: chunkSize });

			it('write contacts', (done) => {
				let key;
				const all = {};
				let timer;
				let start;
				names.forEach((name, index) => {
					all[++index] = true;
					key = name.toLowerCase();
					gun
						.get('names')
						.get(key)
						.put({ name: name, age: index }, (ack) => {
							expect(ack.err).to.not.be.ok();
							delete all[index];
							if (!Object.empty(all)) {
								return;
							}
							done();
						});
				});
			});
		});
	});
})();
