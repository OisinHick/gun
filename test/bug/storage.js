// Storage must not lose data, forget a callback or give a wrong answer when a write fails, a file is
// damaged or keys lie at the border of two files (lib/radisk.js, lib/store.js and the stores below them).
// Run with `npx mocha --exit test/bug/storage.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const expect = require('../expect');
const Gun = require('../../gun');
const Radisk = require('../../lib/radisk');
const mix = require('../../lib/rfsmix');

describe('Storage', function () {
	this.timeout(20 * 1000);

	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-storage-'));
	after(() => fs.rmSync(folder, { recursive: true, force: true }));
	const long = 'x'.repeat(30);
	let instances = 0;

	// A store in memory. `fails(name, text)` makes a write fail.
	function memoryStore(files, fails) {
		return {
			put(name, text, callback) {
				setImmediate(() => {
					if (fails && fails(name, text)) {
						return callback('disk full');
					}
					files[name] = text;
					callback(undefined, 1);
				});
			},
			get: (name, callback) => setImmediate(() => callback(undefined, files[name])),
			del(name, callback) {
				delete files[name];
				setImmediate(callback);
			},
			list(callback) {
				Object.keys(files).forEach((name) => callback(name));
				callback();
			}
		};
	}
	function radiskOn(store, options) {
		return Radisk({ file: path.join(folder, 'memory' + ++instances), until: 1, log() {}, store, ...options });
	}
	const put = (radisk, key, value) =>
		new Promise((resolve, reject) => radisk(key, value, (err, ok) => (err ? reject(err) : resolve(ok))));
	// All keys that a read of `key` gives, with their values.
	const read = (radisk, key, options) =>
		new Promise((resolve, reject) => {
			const found = {};
			radisk(
				key,
				(err, data, info) => {
					if (err) {
						return reject(err);
					}
					if (info && info.unit) {
						found[key] = data;
					} else {
						Radisk.Radix.map(data, (value, rest) => {
							found[key + rest] = value;
						});
					}
					if (!info || !info.more || info.parsed >= info.limit) {
						resolve(found);
					}
				},
				options
			);
		});

	describe('radisk', () => {
		it('lists a new file whose name is the beginning of another name', async () => {
			const files = {};
			const radisk = radiskOn(memoryStore(files), { chunk: 90 });
			for (const key of ['ab1', 'ab2', 'ab3', 'ab4', 'a', 'a0', 'ab']) {
				await put(radisk, key, key + long);
			}
			expect(Object.keys(files)).to.contain('ab');
			expect((await read(radisk, 'ab')).ab).to.be('ab' + long);
		});

		it('answers a limited read that begins in a file without a match', async () => {
			const radisk = radiskOn(memoryStore({}), { chunk: 60 });
			for (const key of ['a1', 'a2', 'b1', 'b2']) {
				await put(radisk, key, long);
			}
			expect(await read(radisk, 'b', { limit: 1 })).to.eql({ b1: long });
		});

		it('reads everything, or everything up to a key, from several files', async () => {
			const radisk = radiskOn(memoryStore({}), { chunk: 60 });
			for (const key of ['a', 'b', 'c', 'd']) {
				await put(radisk, key, long);
			}
			expect(await read(radisk, '')).to.eql({ a: long, b: long, c: long, d: long });
			expect(await read(radisk, '', { end: 'b' })).to.eql({ a: long, b: long });
			expect(Object.keys(await read(radisk, '', { reverse: 1 }))).to.eql(['d', 'c', 'b', 'a']);
		});

		it('finds a saved key while only longer keys wait to be saved', async () => {
			const radisk = radiskOn(memoryStore({}), { until: 50 });
			await put(radisk, 'na', 1);
			const waiting = put(radisk, 'name', 2);
			expect(await read(radisk, 'na')).to.eql({ na: 1 });
			await waiting;
		});

		it('reads back the values 0, false, null and empty text', async () => {
			const radisk = radiskOn(memoryStore({}));
			for (const [key, value] of [
				['a', 0],
				['b', false],
				['c', null],
				['d', '']
			]) {
				await put(radisk, key, value);
				expect(await read(radisk, key)).to.eql({ [key]: value });
			}
		});

		it('goes on after a value that cannot be saved', async () => {
			const radisk = radiskOn(memoryStore({}));
			const circular = {};
			circular.self = circular;
			await put(radisk, 'a', 1);
			const error = await put(radisk, 'b', circular).catch((err) => err);
			expect(error).to.be('Cannot radisk!');
			await put(radisk, 'c', 3);
			expect(await read(radisk, '')).to.eql({ a: 1, c: 3 });
		});

		it('runs the other callbacks when one throws', () => {
			const code = `
				const radisk = require(${JSON.stringify(path.resolve(__dirname, '../../lib/radisk'))})({
					file: 'throws', until: 1, store: require(${JSON.stringify(path.resolve(__dirname, '../../lib/rmem'))})()
				});
				process.on('uncaughtException', (err) => console.log('thrown ' + err.message));
				radisk('a', 1, () => { throw new Error('mine'); });
				radisk('b', 1, () => console.log('second'));
				setTimeout(() => radisk('c', 1, () => console.log('later')), 50);
				setTimeout(() => process.exit(), 200);`;
			const output = execFileSync(process.execPath, ['-e', code], { cwd: folder, encoding: 'utf8' });
			expect(output).to.contain('second');
			expect(output).to.contain('thrown mine');
			expect(output).to.contain('later');
		});

		it('keeps newer values when the last write of a split failed', async () => {
			const files = {};
			let failFirst = false;
			const radisk = radiskOn(
				memoryStore(files, (name) => failFirst && name === '!'),
				{ chunk: 200 }
			);
			for (const key of ['a', 'b', 'c', 'd']) {
				await put(radisk, key, long);
			}
			failFirst = true;
			expect(await put(radisk, 'e', long).catch((err) => err)).to.be('disk full');
			failFirst = false;
			const upper = Object.keys(files).filter((name) => name !== '!' && name !== '%1C');
			expect(upper.length).to.be(1);
			await put(radisk, upper[0], 'newer');
			// The first file still has the old copies on disk. Make it too big, so that it is split again.
			await put(radisk, 'a', long.repeat(4));
			radisk.disk = Object.create(null);
			expect((await read(radisk, upper[0]))[upper[0]]).to.be('newer');
		});

		it('leaves no new files behind when a split failed', async () => {
			const files = {};
			let full = false;
			const radisk = radiskOn(
				memoryStore(files, (name) => full && name === '%1C'),
				{ chunk: 200 }
			);
			for (const key of ['a', 'b', 'c', 'd']) {
				await put(radisk, key, long);
			}
			full = true;
			expect(await put(radisk, 'e', long).catch((err) => err)).to.be('disk full');
			expect(Object.keys(files).sort()).to.eql(['!', '%1C']);
		});

		it('sets a damaged first file aside, instead of refusing all writes', async () => {
			const files = { '!': 'no RAD file', '%1C': '{"!":{"":1}}' };
			const radisk = radiskOn(memoryStore(files), { migrate: false });
			await put(radisk, 'a', 1);
			expect(await read(radisk, 'a')).to.eql({ a: 1 });
			expect(files['.corrupt.!']).to.be('no RAD file');
		});

		it('moves misplaced keys, however many files have them, and never has them in no file', async () => {
			const files = {};
			const directory = Radisk.Radix();
			const name = (index) => 'k' + String(index).padStart(3, '0');
			const total = 300;
			directory('!', 1);
			for (let i = 0; i < total; i++) {
				// Every file also holds a key that belongs to the next one.
				const chunk = Radisk.Radix();
				chunk(name(i), 1);
				chunk(name(i + 1) + 'stray', i);
				files[name(i)] = JSON.stringify(chunk.$);
				directory(name(i), 1);
			}
			files['%1C'] = JSON.stringify(directory.$);
			const hasAll = () => {
				const text = Object.keys(files).map((file) => files[file]);
				const keys = new Set();
				text.forEach((json) => Radisk.Radix.map(JSON.parse(json), (value, key) => void keys.add(key)));
				return Array.from({ length: total }, (_, i) => name(i + 1) + 'stray').every((key) => keys.has(key));
			};
			const store = memoryStore(files);
			const save = store.put;
			let alwaysComplete = hasAll();
			store.put = (file, text, callback) =>
				save(file, text, (err, ok) => {
					alwaysComplete = alwaysComplete && hasAll();
					callback(err, ok);
				});
			const radisk = radiskOn(store);
			await put(radisk, name(0), 2);
			expect(alwaysComplete).to.be(true);
			radisk.disk = Object.create(null);
			for (const i of [1, 2, 200, 280, total]) {
				expect(await read(radisk, name(i) + 'stray')).to.eql({ [name(i) + 'stray']: i - 1 });
			}
		});

		it('leaves the temporary files of a store with a longer name alone', async () => {
			const base = path.join(folder, 'radata');
			fs.mkdirSync(base);
			fs.mkdirSync(base + '-2');
			const others = base + '-2-!-1abcd.tmp';
			const ours = base + '-!-1abcd.tmp';
			fs.writeFileSync(others, '{"theirs":{"":1}}');
			fs.writeFileSync(ours, '{"ours":{"":1}}');
			const radisk = Radisk({
				file: base,
				until: 1,
				log() {},
				store: require('../../lib/rfs')({ file: base })
			});
			expect(await read(radisk, '')).to.eql({ ours: 1 });
			expect(fs.existsSync(others)).to.be(true);
		});
	});

	describe('stores', () => {
		it('rfs reports a folder that it cannot list, and finds it after a change of folder', () => {
			const Store = require('../../lib/rfs');
			const names = (store) => {
				const calls = [];
				store.list((name, err) => calls.push(err ? err.code : name));
				return calls;
			};
			const failing = Object.assign({}, fs, {
				readdirSync() {
					throw Object.assign(new Error('too many open files'), { code: 'EMFILE' });
				}
			});
			expect(names(Store({ file: path.join(folder, 'unreadable'), fs: failing }))).to.eql(['EMFILE']);

			const before = process.cwd();
			process.chdir(folder);
			try {
				const store = Store({ file: 'relative' });
				fs.writeFileSync(path.join(folder, 'relative', 'a'), '{}');
				process.chdir(os.tmpdir());
				expect(names(store)).to.eql(['a', undefined]);
			} finally {
				process.chdir(before);
			}
		});

		it('rfsmix does not fail a write, or serve old data, when only the cache is full', (done) => {
			const cached = { a: 'old' };
			const saved = { a: 'old' };
			let full = true;
			const store = mix(
				memoryStore(cached, () => full),
				memoryStore(saved)
			);
			store.put('a', 'new', (err) => {
				expect(err).to.be(undefined);
				full = false;
				store.get('a', (err, data) => {
					expect(data).to.be('new');
					done();
				});
			});
		});

		it('rs3 gives a complete list to who asks during another listing', (done) => {
			const pages = {
				undefined: { Contents: [{ Key: 'd/a' }], IsTruncated: true, NextContinuationToken: 2 }
			};
			pages[2] = { Contents: [{ Key: 'd/b' }, { Key: 'd/deeper/c' }] };
			const client = {
				listObjectsV2(params, callback) {
					const page = pages[params.ContinuationToken];
					setImmediate(() => callback(null, page));
				}
			};
			const store = require('../../lib/rs3')({ file: 'd', rfs: false, s3: { s3: client, bucket: 'b' } });
			const second = [];
			let asked = false;
			store.list((name) => {
				if (name && !asked) {
					asked = true;
					setImmediate(() =>
						store.list((other) => {
							if (other) {
								return void second.push(other);
							}
							expect(second).to.eql(['a', 'b']);
							done();
						})
					);
				}
			});
		});

		it('rs3 works with version 3 of the AWS SDK', async () => {
			const objects = { 'v3/a': 'one' };
			const configs = [];
			const command = (name) =>
				function (input) {
					this.name = name;
					this.input = input;
				};
			const missing = () =>
				Object.assign(new Error('The specified key does not exist.'), { name: 'NoSuchKey' });
			const sdk = {
				S3Client: function (config) {
					configs.push(config);
					this.send = async ({ name, input }) => {
						if (name === 'get') {
							if (!(input.Key in objects)) {
								throw missing();
							}
							return {
								Body: { transformToByteArray: async () => new Uint8Array(Buffer.from(objects[input.Key])) }
							};
						}
						if (name === 'put') {
							objects[input.Key] = input.Body;
						}
						if (name === 'del') {
							delete objects[input.Key];
						}
						if (name === 'list') {
							return { Contents: Object.keys(objects).map((Key) => ({ Key })) };
						}
						return {};
					};
				},
				GetObjectCommand: command('get'),
				PutObjectCommand: command('put'),
				DeleteObjectCommand: command('del'),
				ListObjectsV2Command: command('list')
			};
			const RS3 = require('../../lib/rs3');
			const options = {
				endpoint: 'storage.example:9000',
				sslEnabled: false,
				accessKeyId: 'id',
				secretAccessKey: 'secret'
			};
			const client = RS3.wrapV3(sdk, options);
			expect(configs[0].endpoint).to.be('http://storage.example:9000');
			expect(configs[0].region).to.be('us-east-1');
			expect(configs[0].credentials).to.eql({ accessKeyId: 'id', secretAccessKey: 'secret' });
			expect(() => RS3.wrapV3(sdk, { endpoint: 'file:///etc' })).to.throwError();

			const store = RS3({ file: 'v3', rfs: false, s3: { s3: client, bucket: 'b' } });
			const call = (run) => new Promise((resolve) => run((err, data) => resolve({ err, data })));
			const read = await call((done) => store.get('a', done));
			expect(Buffer.isBuffer(read.data)).to.be(true);
			expect(String(read.data)).to.be('one');
			const none = await call((done) => store.get('none', done));
			expect(none.err).to.be(undefined);
			expect(none.data).to.be(undefined);
			expect((await call((done) => store.put('b', 'two', done))).err).to.be(undefined);
			expect(objects['v3/b']).to.be('two');
			const names = [];
			await new Promise((resolve) => store.list((name) => (name ? void names.push(name) : resolve())));
			expect(names.sort()).to.eql(['a', 'b']);
			expect((await call((done) => store.del('a', done))).err).to.be(undefined);
			expect('v3/a' in objects).to.be(false);
		});

		it('rls and ras report a failure', async () => {
			global.localStorage = {
				setItem() {
					throw new Error('QuotaExceededError');
				},
				getItem: () => null
			};
			try {
				const store = require('../../lib/rls')({ file: 'rls' });
				const error = await new Promise((resolve) => store.put('a', '{}', resolve));
				expect(error.message).to.be('QuotaExceededError');
			} finally {
				delete global.localStorage;
			}
			const failure = () => Promise.reject(new Error('no storage'));
			const store = require('../../lib/ras')({ AsyncStorage: { setItem: failure, getItem: failure } });
			const log = console.error;
			console.error = () => {};
			try {
				expect((await new Promise((resolve) => store.put('a', '{}', resolve))).message).to.be('no storage');
				expect((await new Promise((resolve) => store.get('a', resolve))).message).to.be('no storage');
			} finally {
				console.error = log;
			}
		});

		it('ropfs keeps the old file when the disk is full, without createWritable', (done) => {
			let content = Buffer.from('{"old":{"":1}}');
			const file = {
				createSyncAccessHandle: async () => ({
					getSize: () => content.length,
					truncate(size) {
						if (size > 20) {
							throw new Error('QuotaExceededError');
						}
						content = Buffer.concat([content, Buffer.alloc(size)]).slice(0, size);
					},
					write(bytes, { at }) {
						if (at + bytes.length > 20) {
							throw new Error('QuotaExceededError');
						}
						this.truncate(Math.max(content.length, at + bytes.length));
						content.set(bytes, at);
						return bytes.length;
					},
					flush() {},
					close() {}
				})
			};
			const directory = { getFileHandle: async () => file };
			const store = require('../../lib/ropfs')({ file: 'ropfs', opfs: directory });
			store.put('!', '{"a value that is too long":{"":1}}', (err) => {
				expect(err.message).to.be('QuotaExceededError');
				expect(content.toString()).to.be('{"old":{"":1}}');
				store.put('!', '{"b":{}}', (err) => {
					expect(err).to.be(null);
					expect(content.toString()).to.be('{"b":{}}');
					done();
				});
			});
		});

		// Runs in another process, because these plugins change every instance.
		const run = (code) =>
			execFileSync(process.execPath, ['-e', code], { cwd: folder, encoding: 'utf8', timeout: 15000 });
		const requireLib = (name) => `require(${JSON.stringify(path.resolve(__dirname, '../../lib', name))})`;

		it('level goes on after an error of the database', () => {
			const output = run(`
				const Gun = require(${JSON.stringify(path.resolve(__dirname, '../../gun'))});
				${requireLib('level')};
				const data = {};
				let failures = 1;
				const level = {
					get: (key, callback) => setImmediate(() => failures-- > 0 ? callback(new Error('broken')) : callback(null, data[key])),
					put: (key, value, callback) => { data[key] = value; setImmediate(callback); }
				};
				process.on('uncaughtException', (err) => console.log('uncaught ' + err.message));
				const gun = Gun({ level, localStorage: false });
				gun.get('a').put({ b: 1 }, (ack) => {
					console.log('first ' + ack.err);
					gun.get('a').put({ c: 1 }, (ack) => { console.log('second ' + ack.err); process.exit(); });
				});
				setTimeout(() => process.exit(), 3000);`);
			expect(output).to.contain('first Error: broken');
			expect(output).to.contain('second undefined');
			expect(output).not.to.contain('uncaught');
		});

		it('file keeps the old file when a write stops halfway', () => {
			fs.writeFileSync(path.join(folder, 'whole.json'), '{"old":{"_":{"#":"old",">":{"a":1}},"a":1}}');
			const output = run(`
				const fs = require('fs');
				const writeFile = fs.writeFile;
				fs.writeFile = (file, text, callback) =>
					writeFile(file, text.slice(0, 9), () => callback(new Error('ENOSPC')));
				const Gun = require(${JSON.stringify(path.resolve(__dirname, '../../gun'))});
				${requireLib('file')};
				const gun = Gun({ file: 'whole.json', localStorage: true });
				gun.get('new').put({ b: 1 }, (ack) => {
					console.log('error ' + !!ack.err);
					process.exit();
				});`);
			expect(output).to.contain('error true');
			expect(Object.keys(JSON.parse(fs.readFileSync(path.join(folder, 'whole.json'), 'utf8')))).to.eql([
				'old'
			]);
		});
	});

	describe('queries (lib/store.js)', () => {
		let root;
		let answers;
		before((done) => {
			require('../../lib/store');
			const store = memoryStore({});
			const options = { file: 'queries', store, localStorage: false, until: 1, rfs: false };
			const TESTING = Gun.TESTING;
			Gun.TESTING = false; // it would give every instance the same file
			const writer = Gun(options);
			let left = 0;
			const saved = () => --left || start();
			['a1', 'a2', 'a3', 'b1'].forEach((soul) => {
				left++;
				writer.get(soul).put({ x: 1, x1: 1, x2: 1, y: 1 }, saved);
			});
			left++;
			writer.get('c').put({ 'p\x1bq': 1 }, saved);
			// Another instance on the same data, with nothing in memory.
			function start() {
				root = Gun(options)._;
				Gun.TESTING = TESTING;
				const on = root.on;
				root.on = function (tag, msg) {
					if (tag === 'in' && msg && msg['@'] && answers) {
						answers.push(msg);
					}
					return on.apply(this, arguments);
				};
				done();
			}
		});
		// The answer as {soul: [fields]}, and whether there is more.
		async function ask(get) {
			answers = [];
			root.on('in', { '#': String.random(9), get });
			await new Promise((resolve) => setTimeout(resolve, 60));
			const found = {};
			let more;
			answers.forEach((msg) => {
				more = msg['%'];
				Object.keys(msg.put || {}).forEach((soul) => {
					found[soul] = Object.keys(msg.put[soul]).filter((key) => key !== '_');
				});
			});
			return { found, more };
		}
		const all = ['x', 'x1', 'x2', 'y'];

		it('finds a range of souls', async () => {
			expect((await ask({ '#': { '>': 'a2', '<': 'a3' } })).found).to.eql({ a2: all, a3: all });
			expect((await ask({ '#': { '*': 'a', '<': 'a2' }, '%': 9999 })).found).to.eql({ a1: all, a2: all });
			expect((await ask({ '#': { '*': 'a', '>': 'a3' }, '%': 9999 })).found).to.eql({ a3: all });
		});
		it('finds a range of fields, also when the prefix is a field itself', async () => {
			expect((await ask({ '#': 'a1', '.': { '*': 'x' }, '%': 9999 })).found).to.eql({
				a1: ['x', 'x1', 'x2']
			});
			expect((await ask({ '#': 'a1', '.': { '*': 'x', '>': 'x1' }, '%': 9999 })).found).to.eql({
				a1: ['x1', 'x2']
			});
			expect((await ask({ '#': 'a1', '.': { '*': 'x', '<': 'x1' }, '%': 9999 })).found).to.eql({
				a1: ['x', 'x1']
			});
		});
		it('says that there is more when the limit cut the answer off', async () => {
			expect(await ask({ '#': { '*': 'a' } })).to.eql({ found: { a1: ['x'] }, more: 1 });
			expect((await ask({ '#': { '*': 'a' }, '%': 9999 })).more).to.be(undefined);
		});
		it('survives bounds that are not text, and does not send everything', async () => {
			expect((await ask({ '#': 'a1', '.': { '>': 5, '<': {} } })).found).to.eql({ a1: all });
			expect((await ask({ '#': { '>': 5 } })).found).to.eql({ a1: ['x'] });
		});
		it('keeps the character ESC in a field, and refuses it in a soul', async () => {
			expect((await ask({ '#': 'c' })).found).to.eql({ c: ['p\x1bq'] });
			expect((await ask({ '#': 'c', '.': 'p\x1bq' })).found).to.eql({ c: ['p\x1bq'] });
			const ack = await new Promise((resolve) => root.$.get('a1\x1bz').put({ y: 'other' }, resolve));
			expect(ack.err).to.contain('cannot be stored');
		});
	});

	describe('errors of a store, as other peers see them', () => {
		require('../../lib/store');
		const errors = {
			'disk full': () => new Error('disk full'),
			'ENOSPC: no space left on device, write': () =>
				Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', errno: -28 }),
			'EACCES: permission denied, open': () =>
				Object.assign(new Error("EACCES: permission denied, open '/home/me/my data/!'"), { code: 'EACCES' }),
			'IO error:': () => new Error('IO error: C:\\\\Users\\\\me\\\\db LOCK'),
			'Storage error: EIO': () => Object.assign(new Error('/home/me/x failed'), { code: 'EIO' }),
			'Storage error': () => Object.freeze(new Error('')),
			'only text': () => 'only text'
		};
		Object.keys(errors).forEach((expected) => {
			['put', 'get'].forEach((action) => {
				it(action + ' sends "' + expected + '"', async () => {
					const error = errors[expected]();
					const logged = [];
					const store = {
						put: (name, text, callback) => setImmediate(callback, error),
						get: (name, callback) => setImmediate(callback, action === 'get' ? error : undefined)
					};
					const TESTING = Gun.TESTING;
					Gun.TESTING = false;
					const file = 'errors' + ++instances;
					const root = Gun({
						file,
						store,
						localStorage: false,
						until: 1,
						log: (...args) => logged.push(args)
					})._;
					Gun.TESTING = TESTING;
					const id = String.random(9);
					const answer = new Promise((resolve) => {
						const on = root.on;
						root.on = function (tag, msg) {
							if (tag === 'in' && msg && msg['@'] === id && msg.err) {
								resolve(msg.err);
							}
							return on.apply(this, arguments);
						};
					});
					const node = { _: { '#': 'a', '>': { b: 1 } }, b: 1 };
					root.on('in', action === 'put' ? { '#': id, put: { a: node } } : { '#': id, get: { '#': 'a' } });
					const err = await answer;
					expect(JSON.parse(JSON.stringify({ err })).err).to.be(expected);
					if (error instanceof Error && !Object.isFrozen(error)) {
						expect(err).to.be(error); // here it is still the Error itself
					}
					if (error instanceof Error) {
						expect(logged.some((args) => args.indexOf(error) >= 0)).to.be(true);
					}
				});
			});
		});
	});

	// Issue 692: jsdom and Jest make a global `window` in Node.
	[
		['works in memory', '', 'RAD is off', false],
		['stores files with `rfs: true`', 'rfs: true,', '', true]
	].forEach(([title, option, message, hasFiles], index) => {
		it('Node with a global `window` ' + title, () => {
			const file = 'window' + index;
			const code = `
				global.window = {};
				const Gun = require(${JSON.stringify(path.resolve(__dirname, '../..'))});
				const gun = Gun({ file: '${file}', ${option} service: false, multicast: false, axe: false });
				gun.get('a').put({ b: 1 });
				gun.get('a').get('b').once((data) => console.log('read ' + data));
				setTimeout(() => process.exit(), 1000);`;
			const output = execFileSync(process.execPath, ['-e', code], { cwd: folder, encoding: 'utf8' });
			expect(output).to.contain('read 1');
			expect(output).to.contain(message);
			expect(fs.existsSync(path.join(folder, file, '!'))).to.be(hasFiles);
		});
	});

	it('Lex.match has the same rules as String.match', () => {
		require('../../lib/lex');
		const match = Gun.Lex.match;
		expect(match('a9', { '>': 'a', '<': 'a5' })).to.be(false);
		expect(match('a4', { '>': 'a', '<': 'a5' })).to.be(true);
		expect(match('any', { '*': '' })).to.be(true);
		expect(Gun().lex().prefix('ab').match('abc')).to.be(true);
	});
});
