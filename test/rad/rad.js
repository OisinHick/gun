// Test suite for RAD, GUN's storage engine: lib/radix (in-memory tree), lib/radisk (tree split over files) and GUN on
// top of both. Run with `mocha test/rad/rad.js`, or in a browser page that already loaded Gun and RAD.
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
		require('../../lib/store');
		require('../../lib/rfs');
	}

	try {
		global.expect = require('../expect');
	} catch (e) {}
})(this);

(function () {
	Gun = root.Gun;

	const Radix = (Gun.window && Gun.window.Radix) || require('../../lib/radix');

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

		describe('Radix', () => {
			const radix = Radix();

			it('unit', () => {
				const rad = Radix();
				rad('asdf.pub', 'yum');
				rad('ablah', 'cool');
				rad('ab', { yes: 1 });
				rad('node/circle.bob', 'awesome');

				expect(JSON.parse(JSON.stringify(rad('asdf.')))).to.be.eql({ pub: { '': 'yum' } });
				expect(rad('nv/foo.bar')).to.be(undefined);
				expect(rad('ab')).to.eql({ yes: 1 });
				expect(JSON.parse(JSON.stringify(rad()))).to.be.eql({
					a: { 'sdf.pub': { '': 'yum' }, b: { lah: { '': 'cool' }, '': { yes: 1 } } },
					'node/circle.bob': { '': 'awesome' }
				});
			});

			it('radix write read', (done) => {
				const all = {};
				names.forEach((name, index) => {
					name = name.toLowerCase();
					all[name] = name;
					radix(name, index);
				});
				expect(Object.empty(all)).to.not.be.ok();
				Radix.map(radix, (value, key) => {
					delete all[key];
				});
				expect(Object.empty(all)).to.be.ok();
				done();
			});

			it('radix write read again', (done) => {
				const all = {};
				names.forEach((name) => {
					name = name.toLowerCase();
					all[name] = name;
				});
				expect(Object.empty(all)).to.not.be.ok();
				Radix.map(radix, (value, key) => {
					delete all[key];
				});
				expect(Object.empty(all)).to.be.ok();
				done();
			});

			it('radix read start end', (done) => {
				const all = {};
				const start = 'Warring'.toLowerCase();
				const end = 'Zamir'.toLowerCase();
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name < start) {
						return;
					}
					if (end < name) {
						return;
					}
					all[name] = name;
				});
				expect(Object.empty(all)).to.not.be.ok();
				Radix.map(
					radix,
					(value, key) => {
						expect(all[key]).to.be(key); // nothing outside the range
						delete all[key];
					},
					{ start, end }
				);
				expect(Object.empty(all)).to.be.ok();
				done();
			});

			it('radix read start- end+', (done) => {
				const all = {};
				const start = 'Warrinf'.toLowerCase();
				const end = 'Zamis'.toLowerCase();
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name < start) {
						return;
					}
					if (end < name) {
						return;
					}
					all[name] = name;
				});
				expect(Object.empty(all)).to.not.be.ok();
				Radix.map(
					radix,
					(value, key) => {
						expect(all[key]).to.be(key); // nothing outside the range
						delete all[key];
					},
					{ start, end }
				);
				expect(Object.empty(all)).to.be.ok();
				done();
			});

			it('radix reverse item', (done) => {
				let found;
				const opt = { reverse: 1, end: 'iesogon' };
				Radix.map(
					radix,
					(value, key) => {
						expect(key).to.be('ieso');
						expect(value).to.be(96);
						found = true;
						return true;
					},
					opt
				);
				expect(found).to.be(true);
				done();
			});

			it('radix reverse', (done) => {
				let lastValue;
				const radix = Radix();
				radix('alice', 1);
				radix('bob', 2);
				radix('carl', 3);
				radix('carlo', 4);
				radix('dave', 5);
				radix('zach', 6);
				radix('zachary', 7);
				const expectedKeys = ['alice', 'bob', 'carl', 'carlo', 'dave', 'zach', 'zachary'];
				Radix.map(
					radix,
					(value, key) => {
						expect(expectedKeys.pop()).to.be(key);
						lastValue = value;
					},
					{ reverse: 1 }
				);
				expect(lastValue).to.be(1);
				expect(expectedKeys.length).to.be(0);
				Radix.map(radix, (value) => {
					lastValue = value;
				});
				expect(lastValue).to.be(7);
				done();
			});
		});

		if (Gun.window && !Gun.window.RindexedDB) {
			return;
		}

		const opt = {};
		opt.file = 'radatatest';
		const Radisk = (Gun.window && Gun.window.Radisk) || require('../../lib/radisk');
		opt.store = ((Gun.window && Gun.window.RindexedDB) || require('../../lib/rfs'))(opt);
		opt.chunk = 1000;
		const rad = Radisk(opt);

		describe('Radisk', function () {
			this.timeout(1000 * 9);

			it('deleting old RAD tests (may take long time)', (done) => {
				done(); // Mocha only prints a test when it is done, so announce the slow step with this one.
			});
			it('deleted', function (done) {
				this.timeout(60 * 1000);
				if (!Gun.window) {
					return done();
				}
				indexedDB.deleteDatabase('radatatest').onsuccess = function () {
					done();
				};
			});

			it('write contacts', (done) => {
				const all = {};
				names.forEach((name, index) => {
					name = name.toLowerCase();
					all[name] = true;
					rad(name, index, (err) => {
						expect(err).to.not.be.ok();
						delete all[name];
						if (!Object.empty(all)) {
							return;
						}
						done();
					});
				});
			});

			it('read contacts reverse', (done) => {
				const opt = {};
				opt.reverse = true;
				opt.end = 'nothing';
				opt.start = 'keeley';
				const all = {};
				const start = opt.start.toLowerCase();
				const end = opt.end.toLowerCase();
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name < start) {
						return;
					}
					if (end < name) {
						return;
					}
					all[name] = name;
				});
				rad(
					'',
					(err, data) => {
						Radix.map(data, (value, key) => {
							delete all[key];
						});
						if (!Object.empty(all)) {
							return;
						}
						done();
					},
					opt
				);
			});

			it('read contacts range', (done) => {
				const opt = {};
				opt.end = 'nothing';
				opt.start = 'keeley';
				const all = {};
				const start = opt.start.toLowerCase();
				const end = opt.end.toLowerCase();
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name < start) {
						return;
					}
					if (end < name) {
						return;
					}
					all[name] = name;
				});
				rad(
					'',
					(err, data) => {
						Radix.map(data, (value, key) => {
							delete all[key];
						});
						if (!Object.empty(all)) {
							return;
						}
						done();
					},
					opt
				);
			});

			it('read contacts start end', (done) => {
				const opt = {};
				opt.start = 'Warring'.toLowerCase();
				opt.end = 'Zamir'.toLowerCase();
				const all = {};
				const find = '';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name < opt.start) {
						return;
					}
					if (opt.end < name) {
						return;
					}
					if (name.indexOf(find) == 0) {
						all[name] = true;
					}
				});
				rad(
					find,
					(err, data) => {
						Radix.map(data, (value, key) => {
							delete all[find + key];
						});
						if (!Object.empty(all)) {
							return;
						}
						// in case there is "more" that returned empty
						if (!data) {
							return;
						}
						done();
					},
					opt
				);
			});

			it('read contacts', (done) => {
				const all = {};
				const find = 'a';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name.indexOf(find) == 0) {
						all[name] = true;
					}
				});
				rad(find, (err, data) => {
					Radix.map(data, (value, key) => {
						delete all[find + key];
					});
					if (!Object.empty(all)) {
						return;
					}
					done();
				});
			});

			it('read again', (done) => {
				const all = {};
				const find = 'm';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name.indexOf(find) == 0) {
						all[name] = true;
					}
				});
				rad(find, (err, data) => {
					Radix.map(data, (value, key) => {
						delete all[find + key];
					});
					if (!Object.empty(all)) {
						return;
					}
					done();
				});
			});

			it('read bytes', (done) => {
				let settleTimer;
				const all = {};
				const find = 'm';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name.indexOf(find) == 0) {
						all[name] = true;
					}
				});
				rad(
					find,
					(err, data) => {
						expect(data).to.be.ok();
						Radix.map(data, (value, key) => {
							delete all[find + key];
						});
						clearTimeout(settleTimer);
						settleTimer = setTimeout(() => {
							expect(Object.empty(all)).to.not.be.ok();
							done();
						}, 100);
					},
					{ limit: 1 }
				);
			});
		});

		describe('RAD + GUN', function () {
			this.timeout(1000 * 9);
			const chunkSize = 1000;
			Gun.on('opt', function (root) {
				if (root.opt.localStorage !== true) {
					root.opt.localStorage = false;
					if (Gun.window) {
						console.log('RAD disabling localStorage during tests.');
					}
				}
				this.to.next(root);
			});
			const gun = Gun({ chunk: chunkSize });

			it('write contacts', (done) => {
				let key;
				const all = {};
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

			it('read one', (done) => {
				const freshGun = Gun({ chunk: chunkSize });
				freshGun
					.get('names')
					.get('stu')
					.once((data) => {
						// on this chunk setting, Stu should be split between 2 files.
						if (done.c) {
							return;
						}
						done.c = 1;
						expect(data.name).to.be.ok();
						expect(data.age).to.be.ok();
						done();
					});
			});

			it('small range', (done) => {
				const check = {};
				gun.get('users').get('alice').put({ cool: 'beans' });
				gun.get('users').get('alexander').put({ nice: 'beans' });
				gun.get('users').get('bob').put({ lol: 'beans' });
				gun
					.get('users')
					.get({ '.': { '*': 'a' }, '%': 1000 * 100 })
					.map()
					.on((value, key) => {
						expect(key[0] === 'a').to.be.ok();
						check[key] = value;
						if (check.alice && check.alexander) {
							if (done.c) {
								return;
							}
							done.c = 1;
							done();
						}
					});
			});

			it('small range once', (done) => {
				const check = {};
				gun.get('people').get('alice').put({ cool: 'beans' });
				gun.get('people').get('alexander').put({ nice: 'beans' });
				gun.get('people').get('bob').put({ lol: 'beans' });
				gun
					.get('people')
					.get({ '.': { '*': 'a' }, '%': 1000 * 100 })
					.once()
					.map()
					.once((value, key) => {
						expect(key[0] === 'a').to.be.ok();
						check[key] = value;
						if (check.alice && check.alexander) {
							if (done.c) {
								return;
							}
							done.c = 1;
							done();
						}
					});
			});

			it('small range twice', (done) => {
				let gun;
				const check = {};
				gun = Gun();
				gun.get('peoplez').get('alice').put({ cool: 'beans' });
				gun.get('peoplez').get('alexander').put({ nice: 'beans' });
				gun.get('peoplez').get('bob').put({ lol: 'beans' });
				gun
					.get('peoplez')
					.get({ '.': { '*': 'a' }, '%': 1000 * 100 })
					.once()
					.map()
					.once((value, key) => {
						expect(key[0] === 'a').to.be.ok();
						check[key] = (check[key] || 0) + 1;
						expect(check[key]).to.be(1);
						if (check.alice && check.alexander) {
							if (next.c) {
								return;
							}
							next.c = 1;
							next();
						}
					});
				function next() {
					const found = {};
					gun
						.get('peoplez')
						.get({ '.': { '*': 'a' }, '%': 1000 * 100 })
						.once()
						.map()
						.once((value, key) => {
							expect(key[0] === 'a').to.be.ok();
							found[key] = value;
							if (found.alice && found.alexander) {
								if (done.c) {
									return;
								}
								done.c = 1;
								done();
							}
						});
				}
			});

			it('read contacts', (done) => {
				let timer;
				const all = {};
				const find = 'm';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name.indexOf(find) == 0) {
						all[name] = true;
					}
				});
				gun
					.get('names')
					.get({ '.': { '*': find }, '%': 1000 * 100 })
					.once()
					.map()
					.once((data, key) => {
						expect(data.name).to.be.ok();
						expect(data.age).to.be.ok();
						expect(key[0] == 'm').to.be.ok();
						delete all[key];
						clearTimeout(timer);
						timer = setTimeout(() => {
							expect(Object.empty(all)).to.be.ok();
							done();
						}, 100);
					});
			});

			it('read contacts again', (done) => {
				let timer;
				const all = {};
				const find = 'a';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name.indexOf(find) == 0) {
						all[name] = true;
					}
				});
				gun
					.get('names')
					.get({ '.': { '*': find }, '%': 1000 * 100 })
					.once()
					.map()
					.once((data, key) => {
						expect(data.name).to.be.ok();
						expect(data.age).to.be.ok();
						delete all[key];
						clearTimeout(timer);
						timer = setTimeout(() => {
							expect(Object.empty(all)).to.be.ok();
							done();
						}, 300);
					});
			});

			it('read contacts fresh', (done) => {
				const gun = Gun({ chunk: chunkSize });
				const find = 'b';
				const wanted = names.map((name) => name.toLowerCase()).filter((name) => name.startsWith(find));

				// Reads the contacts that `chain` finds and calls next() once each wanted one was seen.
				function readAll(chain, next) {
					const missing = new Set(wanted);
					chain.map().once((data, key) => {
						expect(data.name).to.be.ok();
						expect(data.age).to.be.ok();
						if (missing.delete(key) && !missing.size) {
							next();
						}
					});
				}

				readAll(gun.get('names'), () => {
					const range = gun.get('names').get({ '.': { '*': find }, '%': 1000 * 100 });
					readAll(range.once(), done);
				});
			});
			it('read contacts smaller than cursor', (done) => {
				let timer;
				const all = {};
				const cursor = 'm';
				names.forEach((name) => {
					name = name.toLowerCase();
					if (name < cursor) {
						all[name] = true;
					}
				});
				gun
					.get('names')
					.get({ '.': { '<': cursor }, '%': 1000 * 100 })
					.once()
					.map()
					.once((data, key) => {
						expect(data.name).to.be.ok();
						expect(data.age).to.be.ok();
						expect(all.hasOwnProperty(key)).to.be.ok();
						delete all[key];
						clearTimeout(timer);
						timer = setTimeout(() => {
							expect(Object.empty(all)).to.be.ok();
							done();
						}, 100);
					});
			});

			// The names that a new instance gets from disk for a query, and the order in which the store
			// answered with them.
			function readNames(lex, callback) {
				let timer;
				const freshGun = Gun({ chunk: chunkSize });
				const order = [];
				const seen = {};
				freshGun._.on('in', function (msg) {
					Object.keys((msg.put || '').names || '').forEach((key) => {
						if (key !== '_' && order.indexOf(key) < 0) {
							order.push(key);
						}
					});
					this.to.next(msg);
				});
				freshGun
					.get('names')
					.get(lex)
					.once()
					.map()
					.once((data, key) => {
						expect(data.name).to.be.ok();
						expect(data.age).to.be.ok();
						seen[key] = true;
						clearTimeout(timer);
						timer = setTimeout(() => {
							callback(Object.keys(seen).sort(), order);
						}, 300);
					});
			}
			const lowerNames = names.map((name) => name.toLowerCase()).sort();
			const descending = (list) => list.slice().sort().reverse();

			// The test had the names with capitals in `all`, while the keys are in lower case, so it
			// could not pass. It also used the instance that still had every name in memory.
			it('read contacts in descending order', (done) => {
				readNames({ '.': { '-': 1 }, '%': 1000 * 100, '-': 1 }, (seen, order) => {
					expect(seen).to.eql(lowerNames);
					expect(order).to.eql(descending(lowerNames));
					done();
				});
			});

			it('read a range of contacts in descending order', (done) => {
				const expected = lowerNames.filter((name) => name >= 'b' && name <= 'm');
				readNames({ '.': { '>': 'b', '<': 'm', '-': 1 }, '%': 1000 * 100 }, (seen, order) => {
					expect(seen).to.eql(expected);
					expect(order).to.eql(descending(expected));
					done();
				});
			});

			it('read a range of contacts that is in several files', (done) => {
				const expected = lowerNames.filter((name) => name >= 'b' && name <= 'm');
				readNames({ '.': { '>': 'b', '<': 'm' }, '%': 1000 * 100 }, (seen, order) => {
					expect(seen).to.eql(expected);
					expect(order).to.eql(expected);
					done();
				});
			});
		});

		// P0 split & concurrent-write durability tests:
		// - Split data-loss issue & mechanism documented by @SEBK4C
		// - Cache invalidation / concurrent write ordering insights informed by @mblaney
		// A range below a prefix (as GUN asks for the fields of a node) that is spread over many files.
		describe('Radisk ranges across files', function () {
			this.timeout(1000 * 9);
			const files = {};
			const store = {
				get: (file, callback) => setTimeout(() => callback(null, files[file]), 1),
				put: (file, content, callback) => setTimeout(() => callback(null, (files[file] = content) && 1), 1),
				list: (onFile) => {
					Object.keys(files).forEach((file) => onFile(file));
					onFile();
				}
			};
			const prefix = 'node' + String.fromCharCode(27);
			const keys = [];
			for (let i = 0; i < 120; i++) {
				keys.push('k' + ('000' + i).slice(-3));
			}
			let radRange;

			// Every key that a read answers with, in the order of the answers.
			function read(options, callback) {
				const found = [];
				radRange(
					prefix,
					(err, data, info) => {
						expect(err).to.not.be.ok();
						if (data) {
							Radix.map(
								data,
								(value, key) => {
									found.push(key);
								},
								options
							);
						}
						// A read that reaches its byte limit stops without a last answer.
						if (!info || !info.more || info.parsed >= info.limit) {
							callback(found);
						}
					},
					options
				);
			}

			before((done) => {
				const writer = Radisk({ file: 'rad_ranges', chunk: 300, until: 1, store });
				let pending = keys.length + 2;
				const wrote = (err) => {
					expect(err).to.not.be.ok();
					if (--pending) {
						return;
					}
					delete Radisk.has['rad_ranges'];
					radRange = Radisk({ file: 'rad_ranges', chunk: 300, until: 1, store });
					done();
				};
				// Other nodes before and after, which must stay out of the answers.
				writer('mode' + String.fromCharCode(27) + 'x', 'before', wrote);
				writer('nodes' + String.fromCharCode(27) + 'x', 'after', wrote);
				keys.forEach((key) => writer(prefix + key, 'value of ' + key, wrote));
			});

			it('uses many files', () => {
				expect(Object.keys(files).length).to.be.above(10);
			});
			it('reads all in ascending order', (done) => {
				read({ limit: 1e6 }, (found) => {
					expect(found).to.eql(keys);
					done();
				});
			});
			it('reads all in descending order', (done) => {
				read({ limit: 1e6, reverse: true }, (found) => {
					expect(found).to.eql(keys.slice().reverse());
					done();
				});
			});
			it('reads a range in ascending order', (done) => {
				read({ limit: 1e6, start: 'k030', end: 'k090' }, (found) => {
					expect(found).to.eql(keys.slice(30, 91));
					done();
				});
			});
			it('reads a range in descending order', (done) => {
				read({ limit: 1e6, start: 'k030', end: 'k090', reverse: true }, (found) => {
					expect(found).to.eql(keys.slice(30, 91).reverse());
					done();
				});
			});
			it('stops a descending read at the byte limit', (done) => {
				read({ limit: 600, reverse: true }, (found) => {
					expect(found.length).to.be.above(0);
					expect(found.length).to.be.below(keys.length);
					expect(found).to.eql(keys.slice(-found.length).reverse());
					done();
				});
			});
		});

		describe('Radisk split & durability (P0)', function () {
			this.timeout(1000 * 15);
			let seq = 0;

			// In-memory store with the interface Radisk expects; reads take 2 ms and writes `delayMs`.
			function createMemAsyncStore(delayMs) {
				const store = {};
				return {
					get: function (file, callback) {
						setTimeout(() => {
							callback(null, store[file]);
						}, 2);
					},
					put: function (file, content, callback) {
						setTimeout(() => {
							store[file] = content;
							callback(null, 1);
						}, delayMs);
					},
					list: function (onFile) {
						Object.keys(store).forEach((file) => {
							onFile(file);
						});
						onFile();
					}
				};
			}

			// Forces file splits while a write is in flight, then re-reads every key from a fresh Radisk instance.
			// options: count (keys to write), chunk (file size limit), dir, store, readStore (used for the check, defaults to
			// store), lateDelayMs (when to write the late key 'b_late'), onRad(rad, injectLateWrite) to trigger that write
			// earlier, and cleanup() to call at the end.
			function runConfigurableSplitTest(options, done) {
				let acks;
				let pending;
				let expected;
				const count = options.count;
				const chunk = options.chunk;
				const dir = options.dir;
				const rad = Radisk({ file: dir, chunk, until: 1, store: options.store });
				expected = {};
				pending = count + 1;
				acks = 0;
				let injected = false;

				function onAck(err) {
					expect(err).to.not.be.ok();
					if (++acks < pending) {
						return;
					}
					setTimeout(() => {
						delete Radisk.has[dir];
						const freshRad = Radisk({
							file: dir,
							chunk,
							until: 1,
							store: options.readStore || options.store
						});
						const keys = Object.keys(expected);
						let readsLeft = keys.length;
						const missing = [];
						keys.forEach((key) => {
							freshRad(key, (err, data) => {
								if (err || data !== expected[key]) {
									missing.push(key);
								}
								if (--readsLeft === 0) {
									if (options.cleanup) {
										options.cleanup();
									}
									expect(missing).to.be.eql([]);
									done();
								}
							});
						});
					}, 50);
				}

				if (options.onRad) {
					options.onRad(rad, () => {
						if (!injected) {
							injected = true;
							expected.b_late = 'must_not_be_lost';
							rad('b_late', 'must_not_be_lost', onAck);
						}
					});
				}

				rad('init', 'ok', (err) => {
					expect(err).to.not.be.ok();
					expected.init = 'ok';
					for (let i = 0; i < count; i++) {
						const key = 'a_' + ('0000' + i).slice(-4);
						const value = 'val_' + i + '_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
						expected[key] = value;
						rad(key, value, onAck);
					}
					setTimeout(() => {
						if (!injected) {
							injected = true;
							expected.b_late = 'must_not_be_lost';
							rad('b_late', 'must_not_be_lost', onAck);
						}
					}, options.lateDelayMs || 5);
				});
			}

			it('in-memory async mock: passes when count stays below split threshold (count=5)', (done) => {
				const dir = 'rad_mem_nosplit_' + ++seq;
				runConfigurableSplitTest(
					{
						count: 5,
						chunk: 500,
						dir,
						store: createMemAsyncStore(15)
					},
					done
				);
			});

			it('in-memory async mock: keeps an acknowledged write during file split (count=100)', (done) => {
				const dir = 'rad_mem_split_' + ++seq;
				runConfigurableSplitTest(
					{
						count: 100,
						chunk: 500,
						dir,
						store: createMemAsyncStore(15)
					},
					done
				);
			});

			// Saves `before`, then makes the store refuse the files for which isRefused(file, name of the first file) is
			// true and saves enough keys to force a split. The new keys must report the error, and a new Radisk on the
			// repaired store must still find everything that was saved before.
			function runFailingSplit(isRefused, done) {
				const dir = 'rad_mem_failing_split_' + ++seq;
				const store = createMemAsyncStore(2);
				const before = { b_1: 'one', b_2: 'two', b_3: 'three' };
				const put = store.put;
				let refusing = false;
				let refused = 0;
				let firstFile;
				store.put = function (file, content, callback) {
					firstFile = firstFile || file;
					if (refusing && isRefused(file, firstFile)) {
						refused++;
						setTimeout(callback, 2, 'refused');
						return;
					}
					put(file, content, callback);
				};
				const open = () => Radisk({ file: dir, chunk: 200, until: 1, store, corruptedFile: false });

				function saveAll(rad, data, next) {
					const errors = [];
					let left = Object.keys(data).length;
					Object.keys(data).forEach((key) => {
						rad(key, data[key], (err) => {
							if (err) {
								errors.push(err);
							}
							if (--left === 0) {
								next(errors);
							}
						});
					});
				}

				const rad = open();
				saveAll(rad, before, (errors) => {
					expect(errors).to.be.eql([]);
					refusing = true;
					const after = {};
					for (let i = 0; i < 20; i++) {
						after['c_' + (10 + i)] = String.random(30, 'x');
					}
					saveAll(rad, after, (errors) => {
						expect(refused).to.be.above(0);
						expect(errors.length).to.be(20);
						refusing = false;
						delete Radisk.has[dir];
						const fresh = open();
						let left = Object.keys(before).length;
						Object.keys(before).forEach((key) => {
							fresh(key, (err, value) => {
								expect(err).to.not.be.ok();
								expect(value).to.be(before[key]);
								if (--left === 0) {
									done();
								}
							});
						});
					});
				});
			}

			it('a split keeps the old file when a new file cannot be written', (done) => {
				const directory = encodeURIComponent(String.fromCharCode(28));
				runFailingSplit((file, firstFile) => file !== firstFile && file !== directory, done);
			});

			it('a split keeps the old file when the new files cannot be added to the directory', (done) => {
				const directory = encodeURIComponent(String.fromCharCode(28));
				runFailingSplit((file) => file === directory, done);
			});

			it('real storage adapter: keeps every write without a split (count=5) and during a split (count=100)', (done) => {
				const createStore = (Gun.window && Gun.window.RindexedDB) || require('../../lib/rfs');
				const cleanup = function (dir) {
					if (!Gun.window) {
						require('fs').rmSync(dir, { recursive: true, force: true });
					}
				};

				// Runs the split test on the real file or IndexedDB store, writing the late key as soon as a split starts.
				function runReal(count, next) {
					const dir = 'radatatest_split_' + ++seq;
					const realStore = createStore({ file: dir, chunk: 500 });
					let injectFn = null;
					let splitHooked = false;
					const wrappedStore = {
						get: function (file, callback) {
							return realStore.get(file, callback);
						},
						list: realStore.list
							? function (callback) {
									return realStore.list(callback);
								}
							: undefined,
						put: function (file, content, callback) {
							// Delay the split sub-file put slightly so 'b_late' flushes in the split window
							if (!splitHooked && file !== '!' && file !== encodeURIComponent(String.fromCharCode(28))) {
								splitHooked = true;
								if (injectFn) {
									injectFn();
								}
								return setTimeout(() => {
									realStore.put(file, content, callback);
								}, 15);
							}
							return realStore.put(file, content, callback);
						}
					};
					runConfigurableSplitTest(
						{
							count,
							chunk: 500,
							dir,
							store: wrappedStore,
							readStore: realStore,
							lateDelayMs: 20,
							onRad: function (rad, inject) {
								injectFn = inject;
							},
							cleanup: function () {
								cleanup(dir);
							}
						},
						next
					);
				}

				runReal(5, () => {
					runReal(100, done);
				});
			});

			it('in-memory async mock: first-write r.find.add race overwrites concurrent writes', (done) => {
				let pending;
				let count;
				let store;
				const dir = 'rad_mem_firstwrite_' + ++seq;
				store = createMemAsyncStore(15);
				const rad = Radisk({ file: dir, chunk: 500, until: 1, store });
				count = 5;
				pending = count;

				function check() {
					if (--pending > 0) {
						return;
					}
					setTimeout(() => {
						delete Radisk.has[dir];
						const freshRad = Radisk({ file: dir, chunk: 500, until: 1, store });
						let readsLeft = count;
						const missing = [];
						for (let j = 0; j < count; j++) {
							(function (index) {
								const key = 'k' + index;
								freshRad(key, (err, value) => {
									if (err || value !== 'v' + index) {
										missing.push(key);
									}
									if (--readsLeft === 0) {
										expect(missing).to.be.eql([]);
										done();
									}
								});
							})(j);
						}
					}, 80);
				}

				for (let i = 0; i < count; i++) {
					(function (index) {
						setTimeout(() => {
							rad('k' + index, 'v' + index, check);
						}, index * 3);
					})(i);
				}
			});

			// Regression test for stale-parse cache poisoning thanks to @mblaney & @SEBK4C
			// A slow in-flight read resolving after a write or mid-split must never overwrite cache and cause a subsequent write to drop keys.
			it('in-memory async mock: slow in-flight read does not poison cache or clobber subsequent writes', (done) => {
				const dir = 'rad_mem_staleread_' + ++seq;
				const files = {};
				let delayNextRootRead = false;
				const store = {
					get: function (file, callback) {
						let delay = 2;
						if (delayNextRootRead && file === '!') {
							delayNextRootRead = false;
							delay = 45;
						}
						setTimeout(() => {
							callback(null, files[file]);
						}, delay);
					},
					put: function (file, content, callback) {
						setTimeout(() => {
							files[file] = content;
							callback(null, 1);
						}, 10);
					},
					list: function (onFile) {
						Object.keys(files).forEach((file) => {
							onFile(file);
						});
						onFile();
					}
				};

				const radSeed = Radisk({ file: dir, chunk: 500, until: 1, store });
				radSeed('init', 'v0', (err) => {
					let writeDone;
					let slowReadDone;
					let rad;
					expect(err).to.not.be.ok();
					delete Radisk.has[dir];
					delayNextRootRead = true;
					rad = Radisk({ file: dir, chunk: 500, until: 1, store });
					slowReadDone = false;
					writeDone = false;

					function tryNextWrite() {
						if (!slowReadDone || !writeDone) {
							return;
						}
						rad('k_after', 'after_value', (err) => {
							expect(err).to.not.be.ok();
							delete Radisk.has[dir];
							const freshRad = Radisk({ file: dir, chunk: 500, until: 1, store });
							freshRad('init', (initErr, initValue) => {
								freshRad('k_new', (newErr, newValue) => {
									freshRad('k_after', (afterErr, afterValue) => {
										try {
											expect(initErr).to.not.be.ok();
											expect(newErr).to.not.be.ok();
											expect(afterErr).to.not.be.ok();
											expect(initValue).to.be('v0');
											expect(newValue).to.be('fresh_value');
											expect(afterValue).to.be('after_value');
											runPhase2();
										} catch (e) {
											done(e);
										}
									});
								});
							});
						});
					}

					rad('init', (errRead) => {
						expect(errRead).to.not.be.ok();
						slowReadDone = true;
						tryNextWrite();
					});

					setTimeout(() => {
						rad('k_new', 'fresh_value', (errWrite) => {
							expect(errWrite).to.not.be.ok();
							writeDone = true;
							tryNextWrite();
						});
					}, 8);
				});

				// Phase 2: Slow in-flight read fired mid-split when r.disk['!'] is in flux + concurrent overwrite
				function runPhase2() {
					let updateDone;
					let splitDone;
					let readDone;
					let splitRad;
					const splitDir = 'rad_mem_staleread_split_' + ++seq;
					const splitFiles = {};
					let delayNextRootRead = false;
					let splitStarted = false;
					let triggerMidSplitRead = null;
					const splitStore = {
						get: function (file, callback) {
							const snapshot = splitFiles[file];
							if (delayNextRootRead && file === '!') {
								delayNextRootRead = false;
								return setTimeout(() => {
									callback(null, snapshot);
								}, 60);
							}
							setTimeout(() => {
								callback(null, snapshot);
							}, 2);
						},
						put: function (file, content, callback) {
							if (!splitStarted && file !== '!' && file !== encodeURIComponent(String.fromCharCode(28))) {
								splitStarted = true;
								delayNextRootRead = true;
								if (triggerMidSplitRead) {
									triggerMidSplitRead();
								}
							}
							setTimeout(() => {
								splitFiles[file] = content;
								callback(null, 1);
							}, 12);
						},
						list: function (onFile) {
							Object.keys(splitFiles).forEach((file) => {
								onFile(file);
							});
							onFile();
						}
					};
					splitRad = Radisk({ file: splitDir, chunk: 500, until: 1, store: splitStore });
					readDone = false;
					splitDone = false;
					updateDone = false;

					function tryFinish() {
						if (!readDone || !splitDone || !updateDone) {
							return;
						}
						splitRad('a_after', 'after_value', (errAfter) => {
							try {
								expect(errAfter).to.not.be.ok();
							} catch (e) {
								return done(e);
							}
							delete Radisk.has[splitDir];
							const radReload = Radisk({ file: splitDir, chunk: 500, until: 1, store: splitStore });
							radReload('a_0000', (updatedErr, updatedValue) => {
								radReload('a_after', (afterErr, afterValue) => {
									radReload('z_0025', (lastErr, lastValue) => {
										let active;
										try {
											expect(updatedErr).to.not.be.ok();
											expect(afterErr).to.not.be.ok();
											expect(lastErr).to.not.be.ok();
											expect(updatedValue).to.be('fresh_updated_v2');
											expect(afterValue).to.be('after_value');
											expect(lastValue).to.be('val_25_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
											const dirKey = encodeURIComponent(String.fromCharCode(28));
											active = [];
											Radix.map(JSON.parse(splitFiles[dirKey]), (value, key) => {
												if (value) {
													active.push(key);
												}
											});
											active.sort();
											// Name of the file a key belongs in: the last file name that sorts at or before the key.
											function homeFile(key) {
												let file = '!';
												for (let fileIndex = 0; fileIndex < active.length; fileIndex++) {
													if (active[fileIndex] <= key) {
														file = active[fileIndex];
													}
												}
												return file;
											}
											let mislocated = 0;
											Object.keys(splitFiles).forEach((encodedFile) => {
												if (encodedFile === dirKey) {
													return;
												}
												const fileName = decodeURIComponent(encodedFile);
												Radix.map(JSON.parse(splitFiles[encodedFile]), (value, key) => {
													if (homeFile(key) !== fileName) {
														mislocated++;
													}
												});
											});
											expect(mislocated).to.be(0);
											done();
										} catch (e) {
											done(e);
										}
									});
								});
							});
						});
					}

					triggerMidSplitRead = function () {
						splitRad('a_0000', (errRead) => {
							try {
								expect(errRead).to.not.be.ok();
							} catch (e) {
								return done(e);
							}
							readDone = true;
							tryFinish();
						});
						setTimeout(() => {
							splitRad('a_0000', 'fresh_updated_v2', (errUpdate) => {
								try {
									expect(errUpdate).to.not.be.ok();
								} catch (e) {
									return done(e);
								}
								updateDone = true;
								tryFinish();
							});
						}, 30);
					};

					splitRad('a_0000', 'initial_v1', (errInit) => {
						try {
							expect(errInit).to.not.be.ok();
						} catch (e) {
							return done(e);
						}
						const writeCount = 30;
						let pending = writeCount;
						for (let i = 0; i < writeCount; i++) {
							const key = (i < 15 ? 'a_' : 'z_') + ('0000' + i).slice(-4);
							const value = 'val_' + i + '_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
							splitRad(key, value, (errWrite) => {
								try {
									expect(errWrite).to.not.be.ok();
								} catch (e) {
									return done(e);
								}
								if (--pending === 0) {
									splitDone = true;
									tryFinish();
								}
							});
						}
					});
				}
			});

			// Multi-wave burst interleaved across split ranges + concurrent overwrites + point/range reads + partition audit thanks to @SEBK4C & @mblaney
			it('in-memory async mock: multi-wave burst across splits preserves all 300 keys with zero mislocated duplicates', (done) => {
				let pendingReads;
				let pendingWrites;
				let expected;
				let total;
				const dir = 'rad_mem_multiwave_' + ++seq;
				const files = {};
				const store = {
					get: function (file, callback) {
						setTimeout(() => {
							callback(null, files[file]);
						}, 2);
					},
					put: function (file, content, callback) {
						setTimeout(() => {
							files[file] = content;
							callback(null, 1);
						}, 10);
					},
					list: function (onFile) {
						Object.keys(files).forEach((file) => {
							onFile(file);
						});
						onFile();
					}
				};
				const rad = Radisk({ file: dir, chunk: 500, until: 1, store });
				const waves = 6;
				const perWave = 50;
				total = waves * perWave;
				expected = {};
				pendingWrites = total + waves * 5;
				pendingReads = waves * 2;

				function tryFinish() {
					if (pendingWrites > 0 || pendingReads > 0) {
						return;
					}
					setTimeout(() => {
						delete Radisk.has[dir];
						const freshRad = Radisk({ file: dir, chunk: 500, until: 1, store });
						const keys = Object.keys(expected);
						let readsLeft = keys.length;
						const missing = [];
						keys.forEach((key) => {
							freshRad(key, (err, value) => {
								let activeFiles;
								if (err || value !== expected[key]) {
									missing.push(key);
								}
								if (--readsLeft === 0) {
									try {
										expect(missing).to.be.eql([]);
										// Partition & duplicate audit directly against backing files
										const dirKey = encodeURIComponent(String.fromCharCode(28));
										activeFiles = [];
										Radix.map(JSON.parse(files[dirKey]), (value, key) => {
											if (value) {
												activeFiles.push(key);
											}
										});
										activeFiles.sort();
										// Name of the file a key belongs in: the last file name that sorts at or before the key.
										function homeFile(key) {
											let file = '!';
											for (let fileIndex = 0; fileIndex < activeFiles.length; fileIndex++) {
												if (activeFiles[fileIndex] <= key) {
													file = activeFiles[fileIndex];
												}
											}
											return file;
										}
										const seen = {};
										let mislocated = 0;
										let duplicates = 0;
										let unparsable = 0;
										let onDiskCount = 0;
										Object.keys(files).forEach((encodedFile) => {
											if (encodedFile === dirKey) {
												return;
											}
											const fileName = decodeURIComponent(encodedFile);
											let parsed;
											try {
												parsed = JSON.parse(files[encodedFile]);
											} catch (e) {
												unparsable++;
												return;
											}
											Radix.map(parsed, (value, key) => {
												onDiskCount++;
												if (homeFile(key) !== fileName) {
													mislocated++;
												}
												if (seen[key]) {
													duplicates++;
												}
												seen[key] = value;
											});
										});
										expect(unparsable).to.be(0);
										expect(mislocated).to.be(0);
										expect(duplicates).to.be(0);
										expect(onDiskCount).to.be(total);
										done();
									} catch (e) {
										done(e);
									}
								}
							});
						});
					}, 30);
				}

				for (let wave = 0; wave < waves; wave++) {
					(function (waveIndex) {
						setTimeout(() => {
							for (let i = 0; i < perWave; i++) {
								const keyIndex = i * waves + waveIndex;
								const key = 'm_' + ('0000' + keyIndex).slice(-4);
								const value = 'val_' + keyIndex + '_w' + waveIndex + '_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
								expected[key] = value;
								rad(key, value, (err) => {
									expect(err).to.not.be.ok();
									if (--pendingWrites === 0) {
										tryFinish();
									}
								});
							}
							for (let updateIndex = 0; updateIndex < 5; updateIndex++) {
								const updateKey = 'm_' + ('0000' + updateIndex * 54).slice(-4);
								const updateValue = 'upd_w' + waveIndex + '_' + updateIndex + '_yyyyyyyyyyyyyyyyyyyyyyyyyyyy';
								expected[updateKey] = updateValue;
								rad(updateKey, updateValue, (errUpdate) => {
									expect(errUpdate).to.not.be.ok();
									if (--pendingWrites === 0) {
										tryFinish();
									}
								});
							}
							rad('m_' + ('0000' + waveIndex * 40).slice(-4), (errRead) => {
								expect(errRead).to.not.be.ok();
								if (--pendingReads === 0) {
									tryFinish();
								}
							});
							rad('m_01', (errRange) => {
								expect(errRange).to.not.be.ok();
								if (--pendingReads === 0) {
									tryFinish();
								}
							});
						}, waveIndex * 18);
					})(wave);
				}
			});
		});
	});
})();
