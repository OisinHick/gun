(function () {
	// Radix tree benchmarks, run in the browser by test/ptsd/radix.html (needs ptsd.js and lib/radix.js).
	//
	// Setup and cases are passed on as SOURCE TEXT, so a case can only use globals and its own locals.
	// Cases 1 to 6 are hand-made copies of the radix unit tests in test/rad/rad.js.
	if (!window.stool) {
		return;
	}
	setTimeout(() => {
		stool.run();
	}, 1);
	stool.setup(() => {
		window.BigText = String.random(1024, 'abcdef');
		window.jsonText = JSON.stringify(window.BigText);
		window.radText = Radisk.encode(window.BigText);

		window.namez = [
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
		window.radix = window.radix || Radix();
		window.ALLZ = window.ALLZ || {};
		window.namez.forEach((name, index) => {
			ALLZ[name] = index;
		});
	});
	stool.add('1 read and write', () => {
		const rad = Radix();
		rad('asdf.pub', 'yum');
		rad('ablah', 'cool');
		rad('ab', { yes: 1 });
		rad('node/circle.bob', 'awesome');

		if (JSON.stringify(rad('asdf.')) !== JSON.stringify({ pub: { '': 'yum' } })) {
			throw new Error('prefix read');
		}
		if (rad('nv/foo.bar') != undefined) {
			throw new Error('missing key');
		}
		if (JSON.stringify(rad('ab')) !== JSON.stringify({ yes: 1 })) {
			throw new Error('value with children');
		}
		if (
			JSON.stringify(rad()) !==
			JSON.stringify({
				a: { 'sdf.pub': { '': 'yum' }, b: { lah: { '': 'cool' }, '': { yes: 1 } } },
				'node/circle.bob': { '': 'awesome' }
			})
		) {
			throw new Error('whole tree');
		}
	});
	stool.add('2 write and map all names', () => {
		const all = {};
		namez.forEach((name, index) => {
			name = name.toLowerCase();
			all[name] = name;
			ALLZ[name] = index;
			radix(name, index);
		});
		if (Object.empty(all) === true) {
			throw new Error('no names');
		}
		Radix.map(radix, (value, key) => {
			delete all[key];
		});
		if (Object.empty(all) !== true) {
			throw new Error('names missing from the tree');
		}
	});
	stool.add('look up in an object', () => {
		return ALLZ.Rubia;
	});
	stool.add('look up in a list', () => {
		return namez.indexOf('Rubia');
	});
	stool.add('3 map all names', () => {
		const all = {};
		namez.forEach((name) => {
			name = name.toLowerCase();
			all[name] = name;
		});
		if (Object.empty(all) === true) {
			throw new Error('no names');
		}
		Radix.map(radix, (value, key) => {
			delete all[key];
		});
		if (Object.empty(all) !== true) {
			throw new Error('names missing from the tree');
		}
	});
	stool.add('4 map a range', () => {
		const all = {};
		const start = 'Warring'.toLowerCase();
		const end = 'Zamir'.toLowerCase();
		namez.forEach((name) => {
			name = name.toLowerCase();
			if (name < start) {
				return;
			}
			if (end < name) {
				return;
			}
			all[name] = name;
		});
		if (Object.empty(all) === true) {
			throw new Error('empty range');
		}
		Radix.map(
			radix,
			(value, key) => {
				delete all[key];
			},
			{ start, end }
		);
		if (Object.empty(all) !== true) {
			throw new Error('names missing from the range');
		}
	});
	stool.add('5 map a range between names', () => {
		const all = {};
		const start = 'Warrinf'.toLowerCase();
		const end = 'Zamis'.toLowerCase();
		namez.forEach((name) => {
			name = name.toLowerCase();
			if (name < start) {
				return;
			}
			if (end < name) {
				return;
			}
			all[name] = name;
		});
		if (Object.empty(all) === true) {
			throw new Error('empty range');
		}
		Radix.map(
			radix,
			(value, key) => {
				delete all[key];
			},
			{ start, end }
		);
		if (Object.empty(all) !== true) {
			throw new Error('names missing from the range');
		}
	});
	stool.add('reverse item', () => {
		Radix.map(
			radix,
			(value, key) => {
				if (key !== 'ieso') {
					throw new Error('reverse key');
				}
				if (value !== 96) {
					throw new Error('reverse value');
				}
				return true;
			},
			{ reverse: 1, end: 'iesogon' }
		);
	});
	stool.add('6 map in reverse', () => {
		let lastValue;
		const rad = Radix();
		rad('alice', 1);
		rad('bob', 2);
		rad('carl', 3);
		rad('carlo', 4);
		rad('dave', 5);
		rad('zach', 6);
		rad('zachary', 7);
		const expectedKeys = ['alice', 'bob', 'carl', 'carlo', 'dave', 'zach', 'zachary'];
		expectedKeys.forEach((key, index) => {
			rad(key, index + 1);
		});
		Radix.map(
			rad,
			(value, key) => {
				if (expectedKeys.pop() !== key) {
					throw new Error('reverse order');
				}
				lastValue = value;
			},
			{ reverse: 1 }
		);
		if (lastValue !== 1) {
			throw new Error('reverse did not end at the first key');
		}
		if (expectedKeys.length !== 0) {
			throw new Error('reverse skipped keys');
		}
		Radix.map(rad, (value) => {
			lastValue = value;
		});
		if (lastValue !== 7) {
			throw new Error('forward did not end at the last key');
		}
	});
	stool.add('JSON encode string', () => {
		JSON.stringify(window.BigText);
	});
	stool.add('RAD encode string', () => {
		Radisk.encode(window.BigText);
	});
	stool.add('JSON decode string', () => {
		JSON.parse(window.jsonText);
	});
	stool.add('RAD decode string', () => {
		Radisk.decode(window.radText);
	});
	stool.add('JSON null', () => {
		JSON.parse(JSON.stringify(null));
	});
	stool.add('RAD null', () => {
		Radisk.decode(Radisk.encode(null));
	});
	stool.add('JSON false', () => {
		JSON.parse(JSON.stringify(false));
	});
	stool.add('RAD false', () => {
		Radisk.decode(Radisk.encode(false));
	});
	stool.add('JSON true', () => {
		JSON.parse(JSON.stringify(true));
	});
	stool.add('RAD true', () => {
		Radisk.decode(Radisk.encode(true));
	});
	stool.add('JSON number', () => {
		JSON.parse(JSON.stringify(23));
	});
	stool.add('RAD number', () => {
		Radisk.decode(Radisk.encode(23));
	});
	stool.add('JSON text', () => {
		JSON.parse(JSON.stringify('hello world'));
	});
	stool.add('RAD text', () => {
		Radisk.decode(Radisk.encode('hello world'));
	});
	stool.add('JSON text big', () => {
		JSON.parse(JSON.stringify(window.BigText));
	});
	stool.add('RAD text big', () => {
		Radisk.decode(Radisk.encode(window.BigText));
	});
})();
