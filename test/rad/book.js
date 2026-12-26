// Tests for src/book.js and the Book based rad.js: text encoding, page lookups, splits and re-reads.
// Run with `mocha test/rad/book.js`, or in a browser page that already loaded gun.js and rad.js (rad/mocha.html).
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
		root.Gun.TESTING = true;
	} else {
		try {
			require('fs').unlinkSync('data.json');
		} catch (e) {}
		try {
			require('../../lib/fsrm')('', 'radatatest');
		} catch (e) {}
		root.Gun = require('../../gun');
		root.Gun.TESTING = true;
		require('../../rad'); // brings Book along
		// rad.js writes its pages into a folder, but does not create it.
		const fs = require('fs');
		const fsrm = require('../../lib/fsrm');
		const folders = ['radatatest', 'zadata', 'azadata', 'azadatab', 'badata', 'pu-data', 'gen'];
		const removeFolders = () => {
			folders.forEach((folder) => {
				fsrm('', folder);
			});
		};
		removeFolders();
		folders.forEach((folder) => {
			fs.mkdirSync(folder);
		});
		after(removeFolders);
	}

	try {
		global.expect = require('../expect');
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
				indexedDB.deleteDatabase('radatatest').onsuccess = function () {
					done();
				};
			});

			describe('Book Format', () => {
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
					expect(B.decode(B.encode('ho||ow'))).to.be('ho||ow');
					expect(B.decode(B.encode('so\\rrow'))).to.be('so\\rrow');
					expect(B.decode(B.encode('bo\\||row'))).to.be('bo\\||row');
					expect(
						B.decode(
							B.encode('||áãbbçcddéẽffǵghhíĩj́jḱkĺlḿmńñóõṕpqqŕrśsttẃwúǘũxxýỹźzàbcdèfghìjklm̀ǹòpqrstùǜẁxỳz|')
						)
					).to.be('||áãbbçcddéẽffǵghhíĩj́jḱkĺlḿmńñóõṕpqqŕrśsttẃwúǘũxxýỹźzàbcdèfghìjklm̀ǹòpqrstùǜẁxỳz|');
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
				it('encode decode object', () => {
					expect(B.decode(B.encode({ foo: 'bar', a: 1 }))).to.be.eql({ foo: 'bar', a: 1 });
				});
				const nested = {
					list: [1, 'a|b', null, [true, { deep: 'x|y|z' }], {}],
					'k|ey': { text: 'v:al`ue%', empty: '', none: null, minus: -1.5 },
					'': []
				};
				it('encode decode nested objects and lists', () => {
					expect(B.decode(B.encode(nested))).to.be.eql(nested);
					expect(B.decode(B.encode([]))).to.be.eql([]);
					expect(B.decode(B.encode({}))).to.be.eql({});
					expect(B.decode(B.encode({ skipped: undefined, kept: 1 }))).to.be.eql({ kept: 1 });
					// Text that looks like an object stays text.
					expect(B.decode(B.encode('{"a'))).to.be('{"a');
					expect(B.decode(B.escape('%{|'))).to.be('%{|');
					const big = BigInt('-123456789012345678901234567890');
					expect(B.decode(B.encode(big))).to.be(big);
				});
				it('objects are fields like any other', () => {
					const page = '|+1|' + B.encode(nested) + '|"z|' + B.encode([nested, 'a|b']) + '| |';
					expect(B.slot(page).map(B.decode)).to.be.eql([1, nested, 'z', [nested, 'a|b'], null]);
					// Inside a page an object has none of the characters that pages and entries are split on.
					expect(/[|:`]/.test(B.escape(nested))).to.be(false);
					expect(B.decode(B.escape(nested))).to.be.eql(nested);
				});
				it('objects survive a book that is written as text', () => {
					const book = Book();
					book('object', nested);
					book('after', 1);
					const copy = Book('' + book.list[0]);
					expect(copy('object')).to.be.eql(nested);
					expect(copy('after')).to.be(1);
				});
				it('text that is not a list of fields gives no fields', () => {
					// These once made heal() run forever.
					expect(B.slot('')).to.be.eql([]);
					expect(B.slot('ab')).to.be.eql([]);
					expect(B.slot('a')).to.be.eql([]);
					expect(B.slot('|')).to.be.eql([]);
					expect(B.slot('||')).to.be.eql([]);
					expect(B.slot('|a|b')).to.be.eql([]);
					expect(B.slot('|a|b|')).to.be.eql(['a', 'b']);
					// A count that goes past the end: the fields before it are kept.
					expect(B.slot('|a||9"b|c|')).to.be.eql(['a']);
					expect(B.slot('|a||b|')).to.be.eql(['a']);
				});
			});

			describe('BASIC API', () => {
				it('write', (done) => {
					rad('hello', 'world', (err) => {
						expect(err).to.not.be.ok();
						done();
					});
				});

				it('read', (done) => {
					rad('hello', (page) => {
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

			describe('can in-memory write & read all primitives', () => {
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

			describe('can disk write & read all primitives', () => {
				prim.forEach((type) => {
					it('save ' + type, (done) => {
						setTimeout(() => {
							rad('type-' + type, type, (err) => {
								expect(err).to.not.be.ok();
								rad('type-' + type, (page) => {
									const value = page.get('type-' + type);
									expect(value).to.be(type);
									done();
								});
							});
						}, 1);
					});
				});
			});

			describe('can disk write & read objects', () => {
				const value = {
					list: [1, 'a|b', null, { deep: 'x:y`z' }],
					text: 'he||o',
					big: BigInt(2) ** BigInt(80)
				};
				it('save and read with a new instance', (done) => {
					const options = { file: 'badata' };
					RAD(options)('type-object', value, (err) => {
						expect(err).to.not.be.ok();
						// A new instance has nothing in memory, so this comes from the file.
						RAD(options)('type-object', (page) => {
							expect(page.get('type-object')).to.be.eql(value);
							done();
						});
					});
				});
			});

			describe('error on invalid primitives', () => {
				it('test invalid', (done) => {
					rad('type-NaN', NaN, (err) => {
						expect(err).to.be.ok();
						rad('type-NaN', (page) => {
							expect(page.get('type-NaN')).to.be(undefined);
							done();
						});
					});
				});
				it('invalid values inside objects', (done) => {
					const circle = {};
					circle.self = circle;
					rad('type-circle', circle, (err) => {
						expect(err).to.be.ok();
						rad('type-nested-NaN', { list: [1, NaN] }, (err) => {
							expect(err).to.be.ok();
							// The same object twice is not a circle.
							const twice = { a: 1 };
							rad('type-twice', [twice, twice], (err) => {
								expect(err).to.not.be.ok();
								done();
							});
						});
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

					prev('helloz', 'world', () => {
						prev('helloz', (page) => {
							prev('zalice', 'yay', () => {
								expect(page.text.split('helloz').length).to.be(2);
								done();
							});
						});
					});
				});

				it('make sure word does not get duplicated when data is re-saved after read <', (done) => {
					const opt = { file: 'azadata' };
					const prev = RAD(opt);

					prev('helloz', 'world', () => {
						prev('helloz', (page) => {
							prev('azalice', 'yay', () => {
								expect(page.text.split('helloz').length).to.be(2);
								done();
							});
						});
					});
				});

				it('test if adding an in-memory word merges with previously written disk data', (done) => {
					const prev = RAD(opt);

					prev('pa-alice', 'hello', (err) => {
						expect(err).to.not.be.ok();

						setTimeout(() => {
							const rad = RAD(opt);
							rad('pa-bob', 'banana', (err) => {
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

					prev('pa-alice', 'hello', (err) => {
						expect(err).to.not.be.ok();

						setTimeout(() => {
							const rad = RAD(opt);
							rad('pa-alex', 'banana', (err) => {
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

					prev('ba-bob', 'hello', (err) => {
						expect(err).to.not.be.ok();

						setTimeout(() => {
							const rad = RAD(opt);
							rad('ba-a|ice', 'banana', (err) => {
								expect(err).to.not.be.ok();
								const text = rad.book.list[0].text;
								const keyIndex = text.indexOf('ba-a%7Cice'); // '|' separates entries, so it is escaped
								expect(keyIndex).to.not.be(-1);
								const valueIndex = text.indexOf('banana');
								expect(valueIndex - keyIndex < 'ba-a%7Cice'.length + 3).to.be.ok();
								const nextKeyIndex = text.indexOf('ba-bob');
								if (nextKeyIndex < keyIndex) {
									console.log('ERROR! Escaped word not sorted correctly!!!');
								}
								expect(nextKeyIndex > keyIndex).to.be.ok();
								expect(rad.book('ba-a|ice')).to.be('banana');
								expect(rad.book('ba-bob')).to.be('hello');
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
					prev('pu-alice', 'hello', (err) => {
						expect(err).to.not.be.ok();

						const rad = RAD(opt);
						rad('pu-alice', 'cool', (err) => {
							expect(err).to.not.be.ok();
							const next = RAD(opt);
							next('pu-alice', (page) => {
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
					names.forEach((name) => {
						name = name.toLowerCase();
						rad(name, makeValue(name));

						clearTimeout(done.c);
						done.c = setTimeout(done, 99);
					});
				});

				it('Make sure parseless lookup works with incrementally parsed values', (done) => {
					rad = RAD(opt);
					rad('adora', (page) => {
						const value = page.get('adora');
						expect(makeValue('adora')).to.be(value);

						rad('aia', (page) => {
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
						rad(name, (page) => {
							const value = page.get(name);
							expect(makeValue(name)).to.be(value);

							clearTimeout(done.c);
							done.c = setTimeout(done, 99);
						});
					});
				});
			});

			describe('API usage checks', () => {
				const book = Book();
				it('read results from in-memory data', (done) => {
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
		});
	});
})();
