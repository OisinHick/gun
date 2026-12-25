// Main GUN test suite: YSON, utilities, internal graph functions and the chain API.
// Run with `mocha test/abc.js` on Node (which also runs rad.js and sea.js) or open test/mocha.html in a browser.
//
// Tests share one storage folder, so each uses its own keys. State shared by the callbacks of a test is stored as
// properties on its `done` function (done.c usually means "already finished").
describe('Gun', function () {
	let globalLeaks;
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
			require('fs').unlinkSync('data.json');
		} catch (e) {}
		try {
			require('../lib/fsrm')('', 'radatatest');
		} catch (e) {}
		if (root.Gun) {
			root.Gun.TESTING = true;
		} else {
			require('../lib/yson');
			root.Gun = require('../gun');
			root.Gun.TESTING = true;
			require('../lib/store');
			require('../lib/rfs');
			require('./rad/rad.js');
			require('./sea/sea.js');
		}
	})(this);
	// Detects leaked globals: check() returns the names added since the snapshot below, or undefined if there are none.
	globalLeaks = {
		globals: {},
		check: function () {
			// technique by tobyho
			const leaked = [];
			for (const key in globalLeaks.globe) {
				if (!(key in globalLeaks.globals)) {
					leaked.push(key);
				}
			}
			if (leaked.length > 0) {
				console.log('GLOBAL LEAK!', leaked);
				return leaked;
			}
		}
	};
	(function (env) {
		for (const key in (globalLeaks.globe = env)) {
			globalLeaks.globals[key] = true;
		}
	})(this);

	const texts = {};

	describe('Utility', () => {
		it('deleting old GUN tests (may take long time)', (done) => {
			done(); // Mocha doesn't print test until after its done, so show this first.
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

		describe('YSON', () => {
			it('parse', (done) => {
				JSON.parseAsync('{"a":[1,true,null,"b"]}', (err, data) => {
					expect(err).to.not.be.ok();
					expect(data).to.eql({ a: [1, true, null, 'b'] });
					done();
				});
			});
			it('backslash', (done) => {
				const original = { z: 'test"wow\\' };
				JSON.stringifyAsync(original, (err, text) => {
					JSON.parseAsync(text, (err, data) => {
						expect(data).to.be.eql(original);
						next();
					});
				});
				function next() {
					JSON.parseAsync('{"webRTCsdp":"v=0\\r\\no=-"}', (err, data) => {
						const original = { webRTCsdp: 'v=0\r\no=-' };
						expect(data).to.be.eql(original);
						JSON.stringifyAsync(original, (err, text) => {
							expect(JSON.parse(text)).to.be.eql(original);
							expect(text).to.be(JSON.stringify(original));
							expect(text).to.be('{"webRTCsdp":"v=0\\r\\no=-"}');
							JSON.parseAsync(text, (err, parsed) => {
								expect(parsed).to.be.eql(original);
								done();
							});
						});
					});
				}
			});
			it('stringify', (done) => {
				function Foo() {}
				Foo.prototype.toJSON = function () {};
				let obj = { what: { a: 1, b: true, c: false, d: null, wow: [{ z: 9 }, true, 'hi', 3.3] } };
				obj = [
					{
						x: 'test 😎\\😄🔥',
						z: 'test\\',
						'what"lol': { 0: 1.01 },
						a: true,
						b: new Foo(),
						c: 3,
						y: 'yes',
						get: { '#': 'chat' },
						wow: undefined,
						foo: [1, function () {}, function () {}, 'go'],
						blah: {
							a: 5,
							toJSON: function () {
								return 9;
							}
						}
					},
					{ webRTCsdp: 'v=0\r\no=-' },
					[[]],
					10e9,
					NaN
				];
				JSON.stringifyAsync(obj, (err, text) => {
					JSON.parseAsync(text, (err, data) => {
						expect(data).to.be.eql([
							{
								x: 'test 😎\\😄🔥',
								z: 'test\\',
								'what"lol': { 0: 1.01 },
								a: true,
								c: 3,
								y: 'yes',
								get: { '#': 'chat' },
								foo: [1, null, null, 'go'],
								blah: 9
							},
							{ webRTCsdp: 'v=0\r\no=-' },
							[[]],
							10e9,
							null
						]);
						const obj = {
							a: [],
							b: [''],
							c: ['', 1],
							d: [1, ''],
							e: { '': [] },
							'a"b': { 0: 1 },
							wow: { '': { cool: 1 } }
						};
						obj.lol = { 0: { sweet: 9 } };
						obj.wat = { '': 'cool' };
						obj.oh = { phew: {}, '': {} };
						JSON.stringifyAsync(obj, (err, text2) => {
							JSON.parseAsync(text2, (err, data) => {
								expect(data).to.be.eql(obj);
								done();
							});
						});
					});
				});
			});

			it('stringify serializes toJSON results like JSON.stringify', (done) => {
				const obj = {
					arr: [
						{
							toJSON: function () {
								return false;
							}
						},
						undefined,
						,
						function () {},
						Symbol('skip')
					],
					empty: {
						toJSON: function () {
							return '';
						}
					},
					nested: {
						toJSON: function () {
							return { x: [1, 2] };
						}
					},
					nil: {
						toJSON: function () {
							return null;
						}
					},
					quoted: {
						toJSON: function () {
							return 'a"b\nc';
						}
					},
					skip: {
						toJSON: function () {
							return undefined;
						}
					},
					when: new Date(0),
					zero: {
						toJSON: function () {
							return 0;
						}
					}
				};
				JSON.stringifyAsync(obj, (err, text) => {
					if (err) {
						return done(err);
					}
					try {
						expect(JSON.parse(text)).to.be.eql(JSON.parse(JSON.stringify(obj)));
					} catch (e) {
						return done(e);
					}
					done();
				});
			});

			// yson bug found thanks to @SEBK4C for finding
			it('preserves key names across slice yields', (done) => {
				const obj = {
					alpha: { ':': { '#': 'pub/123' }, '>': { state: 1700000000000 } },
					'quoted"key': { 'back\\slash': 'ok', flag: true, empty: null, num: 42.5 },
					nested: { deep: { keyName: 'value-one', anotherKey: 'value-two' } }
				};
				const text = JSON.stringify(obj);
				const sizes = [3, 5, 7, 11, 13];
				let i = 0;
				(function next() {
					if (i >= sizes.length) {
						const big = {};
						for (let keyIndex = 0; keyIndex < 600; keyIndex++) {
							big['key_' + keyIndex + '_alpha_beta'] =
								'payload_' + keyIndex + '_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
						}
						const bigText = JSON.stringify(big);
						expect(bigText.length).to.be.above(32768);
						return JSON.parseAsync(bigText, (err, data) => {
							expect(err).to.not.be.ok();
							expect(data).to.be.eql(big);
							expect('undefined' in data).to.be(false);
							done();
						});
					}
					const sliceSize = sizes[i++];
					JSON.parseAsync(
						text,
						(err, data) => {
							expect(err).to.not.be.ok();
							expect(data).to.be.eql(obj);
							next();
						},
						null,
						sliceSize
					);
				})();
			});

			it('yson.parseAsync handles malformed inputs and commas inside strings without crashing', (done) => {
				let i;
				let samples;
				if (!JSON.parseAsync) {
					return done();
				}
				samples = [
					{ input: '{"a":"hello, world","b":1}', ok: true, expectVal: { a: 'hello, world', b: 1 } },
					{ input: '["a,b","c"]', ok: true, expectVal: ['a,b', 'c'] },
					{ input: '[{"a":0},"with, comma"]', ok: true, expectVal: [{ a: 0 }, 'with, comma'] },
					{ input: '[[false],"x}y"]', ok: true, expectVal: [[false], 'x}y'] },
					{ input: '{"a":"unterminated', ok: false },
					{ input: '{"a":"', ok: false },
					{ input: '{"a":1', ok: false },
					{ input: '[1,2', ok: false },
					{ input: '[1}', ok: false },
					{ input: '{"a":1]', ok: false },
					{ input: '"\u001fc\\end', ok: false },
					{ input: '{"a":"\\x\x01bad"}', ok: false },
					{ input: '}}]]garbage', ok: false }
				];
				i = 0;
				function next() {
					if (i >= samples.length) {
						return done();
					}
					const sample = samples[i++];
					let settled = false;
					const timer = setTimeout(() => {
						if (!settled) {
							settled = true;
							done(new Error('yson.parseAsync timeout on: ' + sample.input));
						}
					}, 500);
					JSON.parseAsync(sample.input, (err, value) => {
						if (settled) {
							return;
						}
						settled = true;
						clearTimeout(timer);
						try {
							if (sample.ok) {
								expect(err).to.not.be.ok();
								expect(value).to.eql(sample.expectVal);
							} else {
								expect(err).to.be.ok();
							}
							next();
						} catch (e) {
							done(e);
						}
					});
				}
				next();
			});

			it('yson.parseAsync fuzz matches JSON.parse across nested objects, arrays, escapes, and small slice yields', function (done) {
				let seed;
				if (!JSON.parseAsync) {
					return done();
				}
				this.timeout(9000);
				seed = 1;
				// Seeded random generator (Lehmer), so that a failure can be reproduced.
				function random() {
					seed = (seed * 16807) % 2147483647;
					return seed / 2147483647;
				}
				function randomKey() {
					const keys = ['#', '>', ':', 'name', 'p' + Math.floor(random() * 1e4), 'a"b', 'k\\e', 'ü', ''];
					return keys[Math.floor(random() * keys.length)];
				}
				// Random JSON value, nested at most a few levels deep.
				function randomValue(depth) {
					const roll = random();
					if (depth > 3 || roll < 0.3) {
						const primitives = [
							1795043866633.1072,
							-2,
							0,
							'str',
							'with, comma',
							'x}y',
							'a]b',
							'a[b',
							true,
							false,
							null,
							''
						];
						return primitives[Math.floor(random() * primitives.length)];
					}
					if (roll < 0.45) {
						const list = [];
						const length = Math.floor(random() * 4);
						for (let itemIndex = 0; itemIndex < length; itemIndex++) {
							list.push(randomValue(depth + 1));
						}
						return list;
					}
					const object = {};
					const fieldCount = Math.floor(random() * 6);
					for (let fieldIndex = 0; fieldIndex < fieldCount; fieldIndex++) {
						object[randomKey() + fieldIndex] = randomValue(depth + 1);
					}
					return object;
				}
				const cases = [
					'[]',
					'{}',
					'[[]]',
					'[[[]],[],[1,[2,[3]]]]',
					'[{"a":0},"with, comma"]',
					'[[false],"x}y"]',
					'{"":{"":[1,{"":"x,y"}]}}'
				];
				for (let caseIndex = 0; caseIndex < 150; caseIndex++) {
					const obj =
						caseIndex % 6 === 0
							? randomValue(0)
							: { root: randomValue(0), ':': { '#': 'p' + caseIndex }, '>': 1795043866633.1 + caseIndex };
					cases.push(JSON.stringify(obj));
				}
				const sizes = [3, 5, 7, 11, 13];
				let caseIndex = 0;
				let sizeIndex = 0;
				(function next() {
					if (caseIndex >= cases.length) {
						return done();
					}
					const text = cases[caseIndex];
					const sliceSize = sizes[sizeIndex++];
					if (sizeIndex >= sizes.length) {
						sizeIndex = 0;
						caseIndex++;
					}
					JSON.parseAsync(
						text,
						(err, actual) => {
							try {
								const expected = JSON.parse(text);
								expect(err).to.not.be.ok();
								expect(JSON.stringify(actual)).to.be(JSON.stringify(expected));
								next();
							} catch (e) {
								done(
									new Error(
										'YSON fuzz mismatch M=' + sliceSize + ' text=' + text.slice(0, 120) + ': ' + e.message
									)
								);
							}
						},
						null,
						sliceSize
					);
				})();
			});
		});

		describe('Type Check', () => {
			it('random text', () => {
				expect(String.random().length).to.be(24);
				expect(String.random(11).length).to.be(11);
				expect(String.random(4).length).to.be(4);
				texts.tr = String.random(2, 'as');
				expect(texts.tr == 'as' || texts.tr == 'aa' || texts.tr == 'sa' || texts.tr == 'ss').to.be.ok();
			});
			it('match text', () => {
				expect(String.match('user/mark', 'user/mark')).to.be.ok();
				expect(String.match('user/mark/nadal', { '=': 'user/mark' })).to.not.be.ok();
				expect(String.match('user/mark/nadal', { '*': 'user/' })).to.be.ok();
				expect(String.match('email/mark@gunDB.io', { '*': 'user/' })).to.not.be.ok();
				expect(String.match('user/mark/nadal', { '>': 'user/j', '<': 'user/o' })).to.be.ok();
				expect(String.match('user/timber/nadal', { '>': 'user/c', '<': 'user/j' })).to.not.be.ok();
				expect(String.match('user/timber/nadal', { '>': 'user/m', '<': 'user/u' })).to.be.ok();
				expect(String.match('user/mark/nadal', { '>': 'user/a', '<': 'user/c' })).to.not.be.ok();
				expect(String.match('mary', { '<': 'm' })).to.not.be.ok();
				expect(String.match('mary', { '>': 'm' })).to.be.ok();
				// lex is inclusive because it evaluates stricter (=) to looser (>) comparisons, see docs.
				expect(String.match('m', { '>': 'm' })).to.be.ok();
				// lex is inclusive because it evaluates stricter (=) to looser (<) comparisons, see docs.
				expect(String.match('m', { '<': 'm' })).to.be.ok();
			});
			it('plain object', () => {
				expect(Object.plain({})).to.be(true);
				expect(Object.plain({ a: 1 })).to.be(true);
				expect(Object.plain(undefined)).to.be(false);
				expect(Object.plain()).to.be(false);
				expect(Object.plain(null)).to.be(false);
				expect(Object.plain(NaN)).to.be(false);
				expect(Object.plain(0)).to.be(false);
				expect(Object.plain(1)).to.be(false);
				expect(Object.plain('')).to.be(false);
				expect(Object.plain('a')).to.be(false);
				expect(Object.plain([])).to.be(false);
				expect(Object.plain([1])).to.be(false);
				expect(Object.plain(false)).to.be(false);
				expect(Object.plain(true)).to.be(false);
				expect(Object.plain(() => {})).to.be(false);
				expect(Object.plain(new Date())).to.be(false);
				expect(Object.plain(/regex/)).to.be(false);
				if (typeof document !== 'undefined') {
					expect(Object.plain(document.createElement('div'))).to.be(false);
				}
				expect(
					Object.plain(
						new (function Class() {
							this.x = 1;
							this.y = 2;
						})()
					)
				).to.be(true);
			});
			it('empty', () => {
				expect(Object.empty()).to.be(true);
				expect(Object.empty({ a: false })).to.be(false);
				expect(Object.empty({ a: false }, ['a'])).to.be(true);
				expect(Object.empty({ a: false, b: 1 }, ['a'])).to.be(false);
				expect(Object.empty({ a: false, b: 1 }, ['a', 'b'])).to.be(true);
				expect(Object.empty({ a: false, b: 1, c: 3 }, ['a', 'b'])).to.be(false);
				expect(Object.empty({ 1: 1 }, 'danger')).to.be(false);
			});
		});
		describe('On', () => {
			it('subscribe', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					done.first = true;
					expect(event).to.be(1);
					this.to.next(event);
				});
				emitter.on('foo', (event) => {
					expect(event).to.be(1);
					expect(done.first).to.be.ok();
					done();
				});
				emitter.on('foo', 1);
			});
			it('unsubscribe', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					this.off();
					done.first = event;
					expect(event).to.be(1);
					this.to.next(event);
				});
				emitter.on('foo', function (event) {
					const listener = this;
					expect(event).to.be(done.second ? 2 : 1);
					expect(done.first).to.be(1);
					done.second = true;
					if (event === 2) {
						setTimeout(() => {
							expect(emitter.tag.foo.to === listener).to.be.ok();
							done();
						}, 10);
					}
				});
				emitter.on('foo', 1);
				emitter.on('foo', 2);
			});
			it('stun', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					if (event === 2) {
						done.first2 = true;
						this.to.next(event);
						return;
					}
					setTimeout(() => {
						expect(done.second).to.not.be.ok();
						expect(done.second2).to.be.ok();
						expect(done.first2).to.be.ok();
						done();
					}, 10);
				});
				emitter.on('foo', (event) => {
					if (event === 2) {
						done.second2 = true;
					} else {
						done.second = true;
					}
				});
				emitter.on('foo', 1);
				emitter.on('foo', 2);
			});
			it('resume', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					setTimeout(() => {
						expect(done.second).to.not.be.ok();
						nextListener.next(event);
					}, 10);
				});
				emitter.on('foo', (event) => {
					done.second = true;
					expect(event).to.be(1);
					done();
				});
				emitter.on('foo', 1);
			});
			it('double resume', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					setTimeout(() => {
						if (event === 1) {
							done.first1 = true;
							expect(done.second).to.not.be.ok();
						}
						if (event === 2) {
							done.first2 = true;
						}
						nextListener.next(event);
					}, 10);
				});
				emitter.on('foo', (event) => {
					done.second = true;
					if (event === 1) {
						expect(done.first2).to.not.be.ok();
						done.second1 = true;
					}
					if (event === 2) {
						expect(done.first2).to.be.ok();
						if (done.second1) {
							done();
						}
					}
				});
				emitter.on('foo', 1);
				emitter.on('foo', 2);
			});
			it('double resume different event', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					setTimeout(() => {
						done.first1 = true;
						nextListener.next(event);
					}, 10);
				});
				emitter.on('foo', (event) => {
					if (event === 1) {
						expect(done.first1).to.be.ok();
						done();
					}
				});
				emitter.on('foo', 1);
				emitter.on('bar', 2);
			});
			it('resume params', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function () {
					const nextListener = this.to;
					setTimeout(() => {
						expect(done.second).to.not.be.ok();
						nextListener.next(0);
					}, 10);
				});
				emitter.on('foo', (event) => {
					done.second = true;
					expect(event).to.be(0);
					done();
				});
				emitter.on('foo', 1);
			});
			it('map', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					Object.keys(event.it).forEach((soul) => {
						setTimeout(() => {
							const emit = { field: 'where', soul: soul };
							nextListener.next(emit);
						}, 10);
					});
				});
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					setTimeout(() => {
						nextListener.next({ node: event.soul });
					}, 100);
				});
				emitter.on('foo', (event) => {
					if (event.node == 'a') {
						done.a = true;
					} else {
						expect(done.a).to.be.ok();
						done();
					}
				});
				emitter.on('foo', { field: 'where', it: { a: 1, b: 2 } });
			});
			it('map synchronous', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					Object.keys(event.node).forEach((soul) => {
						const emit = { field: 'where', soul: soul };
						nextListener.next(emit);
					});
				});
				emitter.on('foo', function (event) {
					const nextListener = this.to;
					setTimeout(() => {
						nextListener.next({ node: event.soul });
					}, 100);
				});
				emitter
					.on(
						'foo',
						function (event) {
							expect(this.as.hi).to.be(1);
							if (event.node == 'a') {
								done.a = true;
							} else {
								expect(done.a).to.be.ok();
								done();
							}
						},
						{ hi: 1 }
					)
					.on.on('foo', { field: 'where', node: { a: 1, b: 2 } });
			});
			it('synchronous async', (done) => {
				const emitter = { on: Gun.on };
				emitter.on('foo', function (event) {
					expect(event.b).to.be(5);
					done.first = true;
					this.to.next(event);
				});
				emitter.on('foo', function (event) {
					expect(event.b).to.be(5);
					done.second = true;
					const nextListener = this.to;
					setTimeout(() => {
						nextListener.next({ c: 9, again: event.again });
					}, 100);
				});
				emitter
					.on('foo', function (event) {
						this.off();
						expect(event.again).to.not.be.ok();
						expect(event.c).to.be(9);
						expect(done.first).to.be.ok();
						expect(done.second).to.be.ok();
						done();
					})
					.on.on('foo', { b: 5 })
					.on.on('foo', { b: 5, again: true });
			});
		});
		describe('flow', () => {
			// Prototype of a step queue in which every step can hold up the following ones and call the next with a value.
			function createFlow() {
				let lastStep;
				let step;
				step = function (arg) {
					const nextStep = step.cb ? step.cb.fn : step.fn;
					if (nextStep) {
						step.cb = nextStep;
						const childStep = createFlow();
						childStep.f = step;
						nextStep(childStep);
						return;
					}
					if (step.f) {
						step.f(arg);
						step.cb = 0;
					}
				};
				step.flow = function (handler) {
					lastStep = (lastStep || step).fn = handler;
					return step;
				};
				return step;
			}
			it('intermittent interruption', (done) => {
				const step = createFlow();
				step.flow((step) => {
					step.flow((step) => {
						step({ yes: 'please' });
					});
					setTimeout(() => {
						step.flow((step) => {
							step({ forever: 'there' });
						});
						step({ strange: 'places' });
						step({ earlier: 'location' });
					}, 100);
				});
				step.flow((step) => {
					step({ ok: 'now' });
				});
				step.flow(() => {
					done();
				});
				setTimeout(() => {
					step({ hello: 'world' });
				}, 100);
			});
			(function (exports) {
				// Same idea as createFlow, written as one shared method: next(function) adds a step, next(value) runs the chain.
				function next(arg) {
					const current = this;
					if (arg instanceof Function) {
						if (!current.fn) {
							current.fn = arg;
							return current;
						}
						const nextStep = { next, fn: arg, first: current.first || current };
						current.last = (current.last || current).to = nextStep;
						return current;
					}
					if (current.fn) {
						const branch = { next, from: current.to || (current.first || {}).from };
						current.fn(branch);
						return;
					}
					if (current.from) {
						current.from.next(arg);
					}
				}
				exports.next = next;
			})(Gun);
			it('intermittent interruptions', (done) => {
				const step = { next: Gun.next };
				step.next((step) => {
					step.next((step) => {
						step.next({ yes: 'please' });
					});
					setTimeout(() => {
						step.next((step) => {
							step.next({ forever: 'there' });
						});
						step.next({ strange: 'places' });
						step.next({ earlier: 'location' });
					}, 100);
				});
				step.next((step) => {
					step.next({ ok: 'now' });
				});
				step.next(() => {
					if (!done.a) {
						return (done.a = true);
					}
					done();
				});
				setTimeout(() => {
					step.next({ hello: 'world' });
				}, 100);
			});
		});
		describe('Gun Safety', () => {
			/* WARNING NOTE: Internal API has significant breaking changes! */

			const gun = Gun();
			it('is', () => {
				expect(Gun.is(gun)).to.be(true);
				expect(Gun.is(true)).to.be(false);
				expect(Gun.is(false)).to.be(false);
				expect(Gun.is(0)).to.be(false);
				expect(Gun.is(1)).to.be(false);
				expect(Gun.is('')).to.be(false);
				expect(Gun.is('a')).to.be(false);
				expect(Gun.is(Infinity)).to.be(false);
				expect(Gun.is(-Infinity)).to.be(false);
				expect(Gun.is(NaN)).to.be(false);
				expect(Gun.is([])).to.be(false);
				expect(Gun.is([1])).to.be(false);
				expect(Gun.is({})).to.be(false);
				expect(Gun.is({ a: 1 })).to.be(false);
				expect(Gun.is(() => {})).to.be(false);
			});
			it('valid', () => {
				expect(Gun.valid(false)).to.be(true);
				expect(Gun.valid(true)).to.be(true);
				expect(Gun.valid(0)).to.be(true);
				expect(Gun.valid(1)).to.be(true);
				expect(Gun.valid('')).to.be(true);
				expect(Gun.valid('a')).to.be(true);
				expect(Gun.valid({ '#': 'somesoulidhere' })).to.be('somesoulidhere');
				expect(Gun.valid({ '#': 'somesoulidhere', and: 'nope' })).to.be(false);
				expect(Gun.valid(Infinity)).to.be(false); // JSON has no Infinity
				expect(Gun.valid(-Infinity)).to.be(false); // JSON has no Infinity
				expect(Gun.valid(NaN)).to.be(false);
				expect(Gun.valid([])).to.be(false);
				expect(Gun.valid([1])).to.be(false);
				expect(Gun.valid({})).to.be(false);
				expect(Gun.valid({ a: 1 })).to.be(false);
				expect(Gun.valid(() => {})).to.be(false);
			});
			it('is link', () => {
				expect(Gun.valid({ '#': 'somesoulidhere' })).to.be('somesoulidhere');
				expect(Gun.valid({ '#': 'somethingelsehere' })).to.be('somethingelsehere');
				expect(typeof Gun.valid({ '#': 'somesoulidhere', and: 'nope' }) === 'string').to.be(false);
				expect(typeof Gun.valid({ or: 'nope', '#': 'somesoulidhere' }) === 'string').to.be(false);
				expect(typeof Gun.valid(false) === 'string').to.be(false);
				expect(typeof Gun.valid(true) === 'string').to.be(false);
				expect(typeof Gun.valid('') === 'string').to.be(false);
				expect(typeof Gun.valid('a') === 'string').to.be(false);
				expect(typeof Gun.valid(0) === 'string').to.be(false);
				expect(typeof Gun.valid(1) === 'string').to.be(false);
				expect(typeof Gun.valid(Infinity) === 'string').to.be(false); // JSON has no Infinity
				expect(typeof Gun.valid(-Infinity) === 'string').to.be(false); // JSON has no Infinity
				expect(typeof Gun.valid(NaN) === 'string').to.be(false);
				expect(typeof Gun.valid([]) === 'string').to.be(false);
				expect(typeof Gun.valid([1]) === 'string').to.be(false);
				expect(typeof Gun.valid({}) === 'string').to.be(false);
				expect(typeof Gun.valid({ a: 1 }) === 'string').to.be(false);
				expect(typeof Gun.valid(() => {}) === 'string').to.be(false);
			});
		});
	});
	describe('API', () => {
		const memoryOnly = { localStorage: false, file: false, radisk: false, axe: false, multicast: false };
		const diskGun = Gun();
		// Writes test data straight to storage through a separate instance, so that `gun` has not cached it yet.
		Gun.statedisk = function (data, soul, callback) {
			diskGun.get(soul).put(data, callback, {
				turn: function (callback) {
					callback();
				}
			});
		};
		let gun = Gun();

		// Finishes the test after checking that the chain's root left no temporary `pass` or `stun` state behind.
		// Pass a falsy `done` to only check; `target` defaults to the shared gun instance.
		const doneIfIdle = function (done, target) {
			target = (target || gun)._.root;
			setTimeout(() => {
				expect(target.pass).to.not.be.ok();
				expect(target.stun).to.not.be.ok();
				if (done) {
					done();
				}
			}, 9);
		};

		it('gun chain separation', (done) => {
			const gun = Gun();
			const first = gun.get('separate/first').put({ hello: 'world' });
			const second = gun.get('separate/second').put({ hi: 'earth' });

			first.on((value) => {
				expect(value.hello).to.be('world');
				expect(value.hi).to.not.be.ok();
				done.first = true;
			});
			second.on((value) => {
				expect(value.hi).to.be('earth');
				expect(value.hello).to.not.be.ok();
				expect(done.first).to.be.ok();
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			});
		});

		describe('predictable souls', () => {
			it('public', (done) => {
				gun
					.get('z')
					.get('y')
					.get('x')
					.put({ c: { b: { a: 1 } } }, () => {
						if (done.c) {
							return;
						}
						done.c = 1;
						const chain = gun._.graph;
						expect(chain.z).to.be.ok();
						expect(chain['z/y']).to.be.ok();
						expect(chain['z/y/x']).to.be.ok();
						expect(chain['z/y/x/c']).to.be.ok();
						expect(chain['z/y/x/c/b']).to.be.ok();
						doneIfIdle(done, gun);
					});
			});
			it('no not found on incremental write', (done) => {
				gun
					.get('nnfoiw')
					.get('y')
					.put({ a: 1 }, (ack) => {
						if (ack.err) {
							return;
						}
						doneIfIdle(done, gun);
					});
			});
			it('public mix', (done) => {
				const ref = gun.get('zasdf').put({ a: 9 });
				const deepChain = gun.get('zfdsa').get('y').get('x').get('c').put(ref);
				deepChain
					.get('foo')
					.get('bar')
					.put('yay', () => {
						done.a = 1;
						end();
					});
				ref
					.get('foo')
					.get('ah')
					.put(1, () => {
						done.b = 1;
						end();
					});
				function end() {
					if (!done.a || !done.b) {
						return;
					}
					if (done.c) {
						return;
					}
					done.c = 1;
					const chain = gun._.graph;
					expect(Object.keys(chain.zasdf || '').sort()).to.be.eql(['_', 'a', 'foo'].sort());
					expect(Object.keys(chain['zasdf/foo'] || '').sort()).to.be.eql(['_', 'bar', 'ah'].sort());
					doneIfIdle(done, gun);
				}
			});
		});

		describe('plural chains', function () {
			this.timeout(9000);
			it('uncached synchronous map on', (done) => {
				/*
					Biggest challenges so far:
					 - Unsubscribe individual mapped next. !
					 - Performance deduplication on asking relation's next. !
					 - Replying immediately to parent cached contexts.
					 - Performant read lock on write contexts.
					 - Proxying event across maps.
				*/
				Gun.statedisk(
					{
						alice: { age: 26, name: 'Alice', pet: { a: 1, name: 'Fluffy' } },
						bob: { age: 29, name: 'Bob!', pet: { b: 2, name: 'Frisky' } }
					},
					'u/m',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m')
							.map()
							.on((value, key) => {
								check[key] = value;
								count[key] = (count[key] || 0) + 1;
								if (check.alice && check.bob) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(check.alice.age).to.be(26);
										expect(check.alice.name).to.be('Alice');
										expect(typeof Gun.valid(check.alice.pet) === 'string').to.be.ok();
										expect(check.bob.age).to.be(29);
										expect(check.bob.name).to.be('Bob!');
										expect(typeof Gun.valid(check.bob.pet) === 'string').to.be.ok();
										doneIfIdle(done, gun);
									}, 10);
								}
							});
					}
				);
			});

			it('uncached synchronous map get on', (done) => {
				Gun.statedisk(
					{
						alice: {
							age: 26,
							name: 'alice',
							pet: { a: 1, name: 'Fluffy' }
						},
						bob: {
							age: 29,
							name: 'bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/p',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/p')
							.map()
							.get('name')
							.on((value, key) => {
								check[value] = key;
								count[value] = (count[value] || 0) + 1;
								if (check.alice && check.bob) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(check.alice).to.be('name');
										expect(check.bob).to.be('name');
										doneIfIdle(done, gun);
									}, 10);
								}
							});
					}
				);
			});

			it('uncached synchronous map get on node', (done) => {
				Gun.statedisk(
					{
						alice: {
							age: 26,
							name: 'alice',
							pet: { a: 1, name: 'Fluffy' }
						},
						bob: {
							age: 29,
							name: 'bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/p/n',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/p/n')
							.map()
							.get('pet')
							.on((value) => {
								check[value.name] = value;
								count[value.name] = (count[value.name] || 0) + 1;
								if (check.Fluffy && check.Frisky) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(check.Fluffy.a).to.be(1);
										expect(check.Frisky.b).to.be(2);
										if (done.c) {
											return;
										}
										done.c = 1;
										doneIfIdle(done, gun);
									}, 10);
								}
							});
					}
				);
			});

			it('uncached synchronous map get on node get', (done) => {
				const gun = Gun();
				Gun.statedisk(
					{
						alice: {
							age: 26,
							name: 'alice',
							pet: { a: 1, name: 'Fluffy' }
						},
						bob: {
							age: 29,
							name: 'bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/p/n/p',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/p/n/p')
							.map()
							.get('pet')
							.get('name')
							.on((value, key) => {
								check[value] = key;
								count[value] = (count[value] || 0) + 1;
								if (check.Fluffy && check.Frisky) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(check.Fluffy).to.be('name');
										expect(check.Frisky).to.be('name');
										Object.keys(gun._.graph).forEach((soul, node) => {
											node = gun._.graph[soul];
											if (soul === 'u/m/p/n/p') {
												return;
											}
											const keys = Object.keys(node);
											// make sure that ONLY the selected properties were loaded, not the whole node.
											expect(keys.length).to.be(2);
										});
										doneIfIdle(done, gun);
									}, 10);
								}
							});
					}
				);
			});

			it('uncached synchronous map on mutate', (done) => {
				Gun.statedisk(
					{
						alice: {
							age: 26,
							name: 'Alice',
							pet: { a: 1, name: 'Fluffy' }
						},
						bob: {
							age: 29,
							name: 'Bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/mutate',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/mutate')
							.map()
							.get('name')
							.get((context) => {
								const value = context.put;
								const key = context.get;
								check[value] = key;
								count[value] = (count[value] || 0) + 1;
								if (check.Alice && check.Bob && check.undefined) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										if (done.c) {
											return;
										}
										done.c = 1;
										doneIfIdle(done, gun);
									}, 10);
								}
							});
						setTimeout(() => {
							gun.get('u/m/mutate').get('alice').put(7);
						}, 300);
					}
				);
			});

			it('uncached synchronous map on mutate node', (done) => {
				Gun.statedisk(
					{
						alice: { _: { '#': 'umaliceo' }, age: 26, name: 'Alice', pet: { a: 1, name: 'Fluffy' } },
						bob: {
							age: 29,
							name: 'Bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/mutate/n',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/mutate/n')
							.map()
							.get('name')
							.get((context) => {
								const value = context.put;
								const key = context.get;
								check[value] = key;
								count[value] = (count[value] || 0) + 1;
								if (check.Alice && check.Bob && check.undefined && check['Alice Zzxyz']) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(done.last).to.be.ok();
										expect(check['Alice Aabca']).to.not.be.ok();
										expect(count.Alice).to.be(1);
										expect(count.Bob).to.be(1);
										expect(count.undefined).to.be(1);
										expect(count['Alice Zzxyz']).to.be(1);
										doneIfIdle(done, gun);
									}, 200);
								}
							});
						setTimeout(() => {
							gun
								.get('u/m/mutate/n')
								.get('alice')
								.put({
									_: { '#': 'u/m/m/n/soul' },
									name: 'Alice Zzxyz'
								});
							setTimeout(() => {
								gun.get('umaliceo').put({
									name: 'Alice Aabca'
								});
								done.last = true;
							}, 10);
						}, 300);
					}
				);
			});

			it('uncached synchronous map on mutate node uncached', (done) => {
				Gun.statedisk(
					{
						alice: { _: { '#': 'umaliceo1' }, age: 26, name: 'Alice', pet: { a: 1, name: 'Fluffy' } },
						bob: {
							age: 29,
							name: 'Bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/mutate/n/u',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/mutate/n/u')
							.map()
							.on((value, key) => {
								check[value.name] = key;
								count[value.name] = (count[value.name] || 0) + 1;
								if (check.Alice && check.Bob && check['Alice Zzxyz']) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(done.last).to.be.ok();
										if (done.c) {
											return;
										}
										done.c = 1;
										doneIfIdle(done, gun);
									}, 200);
								}
							});
						setTimeout(() => {
							Gun.statedisk({ name: 'Alice Zzxyz' }, 'u/m/m/n/u/soul', () => {
								gun.get('u/m/mutate/n/u').put({
									alice: { '#': 'u/m/m/n/u/soul' }
								});
								setTimeout(() => {
									gun.get('umaliceo1').put({
										name: 'Alice Aabca'
									});
									done.last = true;
								}, 10);
							});
						}, 300);
					}
				);
			});

			it('uncached synchronous map on get mutate node uncached', (done) => {
				Gun.statedisk(
					{
						alice: { _: { '#': 'umaliceo2' }, age: 26, name: 'Alice', pet: { a: 1, name: 'Fluffy' } },
						bob: {
							age: 29,
							name: 'Bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/p/mutate/n/u',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/p/mutate/n/u')
							.map()
							.get('name')
							.on((value, key) => {
								check[value] = key;
								count[value] = (count[value] || 0) + 1;
								if (check.Alice && check.Bob && check['Alice Zzxyz']) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										const keys = Object.keys(gun._.graph['u/m/p/m/n/u/soul']);
										expect(keys.length).to.be(2);
										expect(done.last).to.be.ok();
										expect(check['Alice Aabca']).to.not.be.ok();
										doneIfIdle(done, gun);
									}, 200);
								}
							});
						setTimeout(() => {
							Gun.statedisk({ name: 'Alice Zzxyz', age: 34 }, 'u/m/p/m/n/u/soul', () => {
								gun.get('u/m/p/mutate/n/u').put({
									alice: { '#': 'u/m/p/m/n/u/soul' }
								});
								setTimeout(() => {
									gun.get('umaliceo2').put({
										name: 'Alice Aabca'
									});
									done.last = true;
								}, 10);
							});
						}, 300);
					}
				);
			});

			it('uncached synchronous map on get node mutate node uncached', (done) => {
				Gun.statedisk(
					{
						alice: {
							_: { '#': 'umaliceo3' },
							age: 26,
							name: 'Alice',
							pet: { _: { '#': 'sflufso' }, a: 1, name: 'Fluffy' }
						},
						bob: {
							age: 29,
							name: 'Bob',
							pet: { b: 2, name: 'Frisky' }
						}
					},
					'u/m/p/n/mutate/n/u',
					() => {
						const check = {};
						const count = {};
						gun
							.get('u/m/p/n/mutate/n/u')
							.map()
							.get('pet')
							.on((value, key) => {
								check[value.name] = key;
								count[value.name] = (count[value.name] || 0) + 1;
								if (check.Fluffy && check.Frisky && check.Fuzzball) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(done.last).to.be.ok();
										expect(check.Fluffs).to.not.be.ok();
										expect(count.Fluffy).to.be(1);
										expect(count.Frisky).to.be(1);
										expect(count.Fuzzball).to.be(1);
										doneIfIdle(done, gun);
									}, 200);
								}
							});
						setTimeout(() => {
							Gun.statedisk(
								{
									name: 'Alice Zzxyz',
									age: 34,
									pet: { c: 3, name: 'Fuzzball' }
								},
								'alice/fuzz/soul',
								() => {
									gun.get('u/m/p/n/mutate/n/u').put({
										alice: { '#': 'alice/fuzz/soul' }
									});
									setTimeout(() => {
										gun.get('sflufso').put({
											name: 'Fluffs'
										});
										done.last = true;
									}, 10);
								}
							);
						}, 300);
					}
				);
			});

			it('unlink deeply nested', (done) => {
				Gun.statedisk(
					{
						a: {
							_: { '#': 'audn' },
							age: 26,
							name: 'Alice',
							b: { _: { '#': 'budn' }, c: { _: { '#': 'cudn' }, id: 'first', level: 3 }, level: 2 }
						}
					},
					'udn',
					() => {
						const check = {};
						const count = {};
						gun
							.get('udn')
							.get('a')
							.get('b')
							.get('c')
							.on((data) => {
								check[data.id] = 1;
								count[data.id] = (count[data.id] || 0) + 1;
								expect(data.foo).to.not.be.ok();
								if (check.first && check.other) {
									clearTimeout(done.to);
									done.to = setTimeout(() => {
										expect(done.last).to.be.ok();
										expect(check.firsta).to.not.be.ok();
										expect(count.first).to.be(1);
										expect(count.other).to.be(1);
										doneIfIdle(done, gun);
									}, 200);
								}
							});
						setTimeout(() => {
							Gun.statedisk(
								{
									name: 'Alice2',
									age: 34,
									b: { _: { '#': '2budn' }, c: { _: { '#': '2cudn' }, id: 'other', level: 3 }, level: 2 }
								},
								'2audn',
								() => {
									gun.get('udn').put({
										a: { '#': '2audn' }
									});
									setTimeout(() => {
										gun.get('cudn').put({ id: 'firsta', foo: 'bar' });
										done.last = 1;
									}, 50);
								}
							);
						}, 50);
					}
				);
			});

			it('get before put in memory', (done) => {
				const gun = Gun();
				const check = {};
				const count = {};
				gun
					.get('g/n/m/f/l/n/r')
					.map()
					.on((value, key) => {
						check[key] = value;
						count[key] = (count[key] || 0) + 1;
						if (check.alice && check.bob && check.alice.PhD) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice.age).to.be(24);
								expect(check.bob.age).to.be(26);
								expect(check.alice.PhD).to.be(true);
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 50);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/r' },
					alice: {
						_: { '#': 'GALICE1' },
						name: 'alice',
						age: 24,
						spouse: {
							name: 'carl',
							age: 25,
							work: {
								name: 'GUN INC'
							}
						},
						bout: { huh: 1 }
					},
					bob: {
						name: 'bob',
						age: 26,
						spouse: {
							name: 'diana',
							age: 27,
							work: {
								name: 'ACME INC'
							}
						}
					}
				});
				setTimeout(() => {
					gun.get('GALICE1').put({ PhD: true });
				}, 300);
			});

			it('in memory get after', (done) => {
				const gun = Gun();
				gun.put({
					_: { '#': 'g/n/m/f/l/n' },
					alice: {
						_: { '#': 'GALICE2' },
						name: 'alice',
						age: 24,
						spouse: {
							name: 'carl',
							age: 25,
							work: {
								name: 'GUN INC'
							}
						},
						bout: { huh: 1 }
					},
					bob: {
						name: 'bob',
						age: 26,
						spouse: {
							name: 'diana',
							age: 27,
							work: {
								name: 'ACME INC'
							}
						}
					}
				});
				const check = {};
				gun
					.get('g/n/m/f/l/n')
					.map()
					.on((value, key) => {
						check[key] = value;
						if (check.alice && check.bob && check.alice.PhD) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice.age).to.be(24);
								expect(check.bob.age).to.be(26);
								expect(check.alice.PhD).to.be(true);
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('GALICE2').put({ PhD: true });
				}, 300);
			});

			it('in memory get before map get', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/p')
					.map()
					.get('name')
					.on((value, key) => {
						check[value] = key;
						if (check.alice && check.bob && check.Alice) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice).to.be('name');
								expect(check.bob).to.be('name');
								expect(check.Alice).to.be('name');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/p' },
					alice: {
						_: { '#': 'GALICE3' },
						name: 'alice',
						age: 24,
						spouse: {
							name: 'carl',
							age: 25,
							work: {
								name: 'GUN INC'
							}
						},
						bout: { huh: 1 }
					},
					bob: {
						name: 'bob',
						age: 26,
						spouse: {
							name: 'diana',
							age: 27,
							work: {
								name: 'ACME INC'
							}
						}
					}
				});
				setTimeout(() => {
					gun.get('GALICE3').put({ name: 'Alice' });
				}, 300);
			});

			it('in memory get after map get', (done) => {
				const gun = Gun();
				gun.put({
					_: { '#': 'g/n/m/f/l/n/m/p' },
					alice: {
						_: { '#': 'GALICE4' },
						name: 'alice',
						age: 24,
						spouse: {
							name: 'carl',
							age: 25,
							work: {
								name: 'GUN INC'
							}
						},
						bout: { huh: 1 }
					},
					bob: {
						name: 'bob',
						age: 26,
						spouse: {
							name: 'diana',
							age: 27,
							work: {
								name: 'ACME INC'
							}
						}
					}
				});
				const check = {};
				gun
					.get('g/n/m/f/l/n/m/p')
					.map()
					.get('name')
					.on((value, key) => {
						check[value] = key;
						if (check.alice && check.bob && check.Alice) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice).to.be('name');
								expect(check.bob).to.be('name');
								expect(check.Alice).to.be('name');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('GALICE4').put({ name: 'Alice' });
				}, 300);
			});

			it('in memory get before map get get', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/p/p/p')
					.map()
					.get('spouse')
					.get('work')
					.on((value, key) => {
						check[value.name] = key;
						if (check['GUN INC'] && check['ACME INC'] && check['ACME INC.']) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check['GUN INC']).to.be('work');
								expect(check['ACME INC']).to.be('work');
								expect(check['ACME INC.']).to.be('work');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/p/p/p' },
					alice: {
						name: 'alice',
						age: 24,
						spouse: {
							name: 'carl',
							age: 25,
							work: {
								name: 'GUN INC'
							}
						},
						bout: { huh: 1 }
					},
					bob: {
						name: 'bob',
						age: 26,
						spouse: {
							name: 'diana',
							age: 27,
							work: { _: { '#': 'CCINEMA1' }, name: 'ACME INC' }
						}
					}
				});
				setTimeout(() => {
					gun.get('CCINEMA1').put({ name: 'ACME INC.' });
				}, 300);
			});

			it('in memory get after map get get', (done) => {
				const gun = Gun();
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/p/p/p/a' },
					alice: {
						name: 'alice',
						age: 24,
						spouse: {
							name: 'carl',
							age: 25,
							work: {
								name: 'GUN INC'
							}
						},
						bout: { huh: 1 }
					},
					bob: {
						name: 'bob',
						age: 26,
						spouse: {
							name: 'diana',
							age: 27,
							work: { _: { '#': 'CCINEMA2' }, name: 'ACME INC' }
						}
					}
				});
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/p/p/p/a')
					.map()
					.get('spouse')
					.get('work')
					.on((value, key) => {
						check[value.name] = key;
						if (check['GUN INC'] && check['ACME INC'] && check['ACME INC.']) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check['GUN INC']).to.be('work');
								expect(check['ACME INC']).to.be('work');
								expect(check['ACME INC.']).to.be('work');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('CCINEMA2').put({ name: 'ACME INC.' });
				}, 300);
			});

			it('in memory get before map map', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/a/m/m')
					.map()
					.map()
					.on((value, key) => {
						check[key] = value;
						if (check.alice && check.bob && check.GUN && check.ACME && check.ACME.corp) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice.name).to.be('alice');
								expect(check.alice.age).to.be(24);
								expect(typeof Gun.valid(check.alice.spouse) === 'string').to.be.ok();
								expect(check.bob.name).to.be('bob');
								expect(check.bob.age).to.be(26);
								expect(typeof Gun.valid(check.bob.spouse) === 'string').to.be.ok();
								expect(check.GUN.name).to.be('GUN');
								expect(check.ACME.name).to.be('ACME');
								expect(check.ACME.corp).to.be('C');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/a/m/m' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN'
						},
						ACME: { _: { '#': 'CCINEMA3' }, name: 'ACME' }
					}
				});
				setTimeout(() => {
					gun.get('CCINEMA3').put({ corp: 'C' });
				}, 300);
			});

			it('in memory get after map map', (done) => {
				const gun = Gun();
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/m/m' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN'
						},
						ACME: { _: { '#': 'CCINEMA4' }, name: 'ACME' }
					}
				});
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/m/m')
					.map()
					.map()
					.on((value, key) => {
						check[key] = value;
						if (check.alice && check.bob && check.GUN && check.ACME && check.ACME.corp) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice.name).to.be('alice');
								expect(check.alice.age).to.be(24);
								expect(typeof Gun.valid(check.alice.spouse) === 'string').to.be.ok();
								expect(check.bob.name).to.be('bob');
								expect(check.bob.age).to.be(26);
								expect(typeof Gun.valid(check.bob.spouse) === 'string').to.be.ok();
								expect(check.GUN.name).to.be('GUN');
								expect(check.ACME.name).to.be('ACME');
								expect(check.ACME.corp).to.be('C');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('CCINEMA4').put({ corp: 'C' });
				}, 300);
			});

			it('in memory get before map map get', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/m/m/p')
					.map()
					.map()
					.get('name')
					.on((value, key) => {
						check[value] = key;
						if (check.alice && check.bob && check.GUN && check.ACME && check.ACMEINC) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice).to.be('name');
								expect(check.bob).to.be('name');
								expect(check.GUN).to.be('name');
								expect(check.ACME).to.be('name');
								expect(check.ACMEINC).to.be('name');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/m/m/p' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN'
						},
						ACME: { _: { '#': 'CCINEMA5' }, name: 'ACME' }
					}
				});
				setTimeout(() => {
					gun.get('CCINEMA5').put({ name: 'ACMEINC' });
				}, 300);
			});

			it('in memory get after map map get', (done) => {
				const gun = Gun();
				const check = {};
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/a/m/m/p' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN'
						},
						ACME: { _: { '#': 'CCINEMA6' }, name: 'ACME' }
					}
				});
				gun
					.get('g/n/m/f/l/n/b/a/m/m/p')
					.map()
					.map()
					.get('name')
					.on((value, key) => {
						check[value] = key;
						if (check.alice && check.bob && check.GUN && check.ACME && check.ACMEINC) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.alice).to.be('name');
								expect(check.bob).to.be('name');
								expect(check.GUN).to.be('name');
								expect(check.ACME).to.be('name');
								expect(check.ACMEINC).to.be('name');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('CCINEMA6').put({ name: 'ACMEINC' });
				}, 300);
			});

			it('in memory get before map map get get', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/m/m/p/p')
					.map()
					.map()
					.get('address')
					.get('state')
					.on((value, key) => {
						check[value] = key;
						if (check.QR && check.NY && check.CA && check.TX && check.MA) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.QR).to.be('state');
								expect(check.NY).to.be('state');
								expect(check.CA).to.be('state');
								expect(check.TX).to.be('state');
								expect(check.MA).to.be('state');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/m/m/p/p' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: { _: { '#': 'QUANGO' }, state: 'MA' },
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: 'TX'
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: 'CA'
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: 'NY'
							}
						}
					}
				});
				setTimeout(() => {
					gun.get('QUANGO').put({ state: 'QR' });
				}, 300);
			});

			it('in memory get after map map get get', (done) => {
				const gun = Gun();
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/a/m/m/p/p' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: { _: { '#': 'QUANGO1' }, state: 'MA' },
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: 'TX'
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: 'CA'
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: 'NY'
							}
						}
					}
				});
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/a/m/m/p/p')
					.map()
					.map()
					.get('address')
					.get('state')
					.on((value, key) => {
						check[value] = key;
						if (check.QR && check.NY && check.CA && check.TX && check.MA) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.QR).to.be('state');
								expect(check.NY).to.be('state');
								expect(check.CA).to.be('state');
								expect(check.TX).to.be('state');
								expect(check.MA).to.be('state');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('QUANGO1').put({ state: 'QR' });
				}, 300);
			});

			it('in memory get before map map get get get', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/m/m/p/p/p')
					.map()
					.map()
					.get('address')
					.get('state')
					.get('code')
					.on((value, key) => {
						check[value] = key;
						if (check.QR && check.NY && check.CA && check.TX && check.MA) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.QR).to.be('code');
								expect(check.NY).to.be('code');
								expect(check.CA).to.be('code');
								expect(check.TX).to.be('code');
								expect(check.MA).to.be('code');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/m/m/p/p/p' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: {
								state: {
									_: { '#': 'HIPPOM' },
									code: 'MA',
									county: {
										MA1: 'First'
									}
								}
							},
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: {
									code: 'TX',
									county: {
										TX1: 'First'
									}
								}
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: {
									code: 'CA',
									county: {
										CA1: 'First'
									}
								}
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: {
									code: 'NY',
									county: {
										NY1: 'First'
									}
								}
							}
						}
					}
				});
				setTimeout(() => {
					gun.get('HIPPOM').put({ code: 'QR' });
				}, 300);
			});

			it('in memory get before after map map get get get', (done) => {
				const gun = Gun();
				const check = {};
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/a/m/m/p/p/p' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: {
								state: {
									_: { '#': 'HIPPOM1' },
									code: 'MA',
									county: {
										MA1: 'First'
									}
								}
							},
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: {
									code: 'TX',
									county: {
										TX1: 'First'
									}
								}
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: {
									code: 'CA',
									county: {
										CA1: 'First'
									}
								}
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: {
									code: 'NY',
									county: {
										NY1: 'First'
									}
								}
							}
						}
					}
				});
				gun
					.get('g/n/m/f/l/n/b/a/m/m/p/p/p')
					.map()
					.map()
					.get('address')
					.get('state')
					.get('code')
					.on((value, key) => {
						check[value] = key;
						if (check.QR && check.NY && check.CA && check.TX && check.MA) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.QR).to.be('code');
								expect(check.NY).to.be('code');
								expect(check.CA).to.be('code');
								expect(check.TX).to.be('code');
								expect(check.MA).to.be('code');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('HIPPOM1').put({ code: 'QR' });
				}, 300);
			});

			it('in memory get before map map get get node', (done) => {
				const gun = Gun();
				const check = {};
				gun
					.get('g/n/m/f/l/n/b/m/m/p/p/n')
					.map()
					.map()
					.get('address')
					.get('state')
					.on((value, key) => {
						check[value.code] = key;
						if (check.QR && check.NY && check.CA && check.TX && check.MA) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.QR).to.be('state');
								expect(check.NY).to.be('state');
								expect(check.CA).to.be('state');
								expect(check.TX).to.be('state');
								expect(check.MA).to.be('state');
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/m/m/p/p/n' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: {
								state: {
									_: { '#': 'HIPPOM3' },
									code: 'MA',
									county: {
										MA1: 'First'
									}
								}
							},
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: {
									code: 'TX',
									county: {
										TX1: 'First'
									}
								}
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: {
									code: 'CA',
									county: {
										CA1: 'First'
									}
								}
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: {
									code: 'NY',
									county: {
										NY1: 'First'
									}
								}
							}
						}
					}
				});
				setTimeout(() => {
					gun.get('HIPPOM3').put({ code: 'QR' });
				}, 300);
			});

			it('in memory get before after map map get get node', (done) => {
				const gun = Gun();
				const check = {};
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/a/m/m/p/p/n' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: {
								state: {
									_: { '#': 'HIPPOM4' },
									code: 'MA',
									county: {
										MA1: 'First'
									}
								}
							},
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: {
									code: 'TX',
									county: {
										TX1: 'First'
									}
								}
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: {
									code: 'CA',
									county: {
										CA1: 'First'
									}
								}
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: {
									code: 'NY',
									county: {
										NY1: 'First'
									}
								}
							}
						}
					}
				});
				gun
					.get('g/n/m/f/l/n/b/a/m/m/p/p/n')
					.map()
					.map()
					.get('address')
					.get('state')
					.on((value, key) => {
						check[value.code] = key;
						if (check.QR && check.NY && check.CA && check.TX && check.MA) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.QR).to.be('state');
								expect(check.NY).to.be('state');
								expect(check.CA).to.be('state');
								expect(check.TX).to.be('state');
								expect(check.MA).to.be('state');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('HIPPOM4').put({ code: 'QR' });
				}, 300);
			});

			it('in memory get after map map get get get map', (done) => {
				const gun = Gun();
				const check = {};
				gun.put({
					_: { '#': 'g/n/m/f/l/n/b/a/m/m/p/p/p/n' },
					users: {
						alice: {
							name: 'alice',
							age: 24,
							address: {
								state: {
									code: 'MA',
									county: {
										MA1: 'First',
										MA2: 'Second'
									}
								}
							},
							spouse: {
								name: 'carl',
								age: 25
							},
							bout: { huh: 1 }
						},
						bob: {
							name: 'bob',
							age: 26,
							address: {
								state: {
									code: 'TX',
									county: {
										TX1: 'First',
										TX2: 'Second'
									}
								}
							},
							spouse: {
								name: 'diana',
								age: 27
							}
						}
					},
					companies: {
						GUN: {
							name: 'GUN',
							address: {
								state: {
									code: 'CA',
									county: {
										CA1: 'First',
										CA2: 'Second'
									}
								}
							}
						},
						ACME: {
							name: 'ACME',
							address: {
								state: {
									code: 'NY',
									county: { _: { '#': 'NYCOUNT' }, NY1: 'First', NY2: 'Second' }
								}
							}
						}
					}
				});
				gun
					.get('g/n/m/f/l/n/b/a/m/m/p/p/p/n')
					.map()
					.map()
					.get('address')
					.get('state')
					.get('county')
					.map()
					.on((value, key) => {
						check[key] = value;
						if (
							check.MA1 &&
							check.MA2 &&
							check.TX1 &&
							check.TX2 &&
							check.CA1 &&
							check.CA2 &&
							check.NY1 &&
							check.NY2 &&
							check.NY3
						) {
							clearTimeout(done.to);
							done.to = setTimeout(() => {
								expect(check.MA1).to.be('First');
								expect(check.TX1).to.be('First');
								expect(check.CA1).to.be('First');
								expect(check.NY1).to.be('First');
								expect(check.MA2).to.be('Second');
								expect(check.TX2).to.be('Second');
								expect(check.CA2).to.be('Second');
								expect(check.NY2).to.be('Second');
								expect(check.NY3).to.be('Third');
								doneIfIdle(done, gun);
							}, 10);
						}
					});
				setTimeout(() => {
					gun.get('NYCOUNT').put({ NY3: 'Third' });
				}, 300);
			});
		});

		it('once put once', (done) => {
			gun.get('opo').get('a').put('yay!');
			const ref = gun.get('opo').get('a');
			setTimeout(() => {
				ref.once((data) => {
					expect(data).to.be('yay!');

					setTimeout(() => {
						gun.get('opo').get('a').put('z');

						setTimeout(() => {
							ref.once((data) => {
								expect(data).to.be('z');
								doneIfIdle(done);
							});
						}, 25);
					}, 25);
				});
			}, 25);
		});

		it('get node after recursive field', (done) => {
			const bob = { age: 29, name: 'Bob!' };
			const cat = { name: 'Fluffy', species: 'kitty' };
			const user = { bob };
			bob.pet = cat;
			cat.slave = bob;
			Gun.statedisk(user, 'nodecircle', () => {
				gun
					.get('nodecircle')
					.get('bob')
					.get('pet')
					.get('slave')
					.once((data) => {
						expect(done.to).to.not.be.ok();
						done.to = setTimeout(() => {
							expect(data.age).to.be(29);
							expect(data.name).to.be('Bob!');
							expect(typeof Gun.valid(data.pet) === 'string').to.ok();
							doneIfIdle(done);
						}, 300);
					});
			});
		});

		it('recursive put', (done) => {
			const gun = Gun();

			const parent = gun.get('parent');
			const child = gun.get('child');

			child.put({
				way: 'down'
			});

			parent.get('sub').put(child);
			parent.get('sub').on((data) => {
				done.sub = data;
			});
			child.on((data) => {
				done.child = data;
			});
			parent.on((data) => {
				done.parent = data;
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun); // TODO: Add more meaningful checks!
			});
		});

		it('empty val followed', (done) => {
			const gun = Gun();

			gun
				.get('val/follow')
				.once(() => {})
				.get(() => {
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
				});
		});

		it('map val get put', (done) => {
			const gun = Gun().get('chat/asdf');

			const check = {};
			const count = {};
			gun.map().once((value, key) => {
				check[key] = value;
				count[key] = (count[key] || 0) + 1;
				if (check['1-1'] && check['2-2']) {
					clearTimeout(done.to);
					done.to = setTimeout(() => {
						expect(check['1-1'].what).to.be('hi');
						expect(check['2-2'].what).to.be('you.');
						expect(count['1-1']).to.be(1);
						expect(count['2-2']).to.be(1);
						doneIfIdle(done, gun);
					}, 50);
				}
			});
			setTimeout(() => {
				gun.get('1-1').put({ what: 'hi' });
				setTimeout(() => {
					gun.get('2-2').put({ what: 'you.' });
				}, 40);
			}, 40);
		});

		it('get list set map simple', (done) => {
			const gun = Gun();

			const list = gun.get('list-s');

			list.set(gun.get('alice-s').put({ name: 'Alice', group: 'awesome', married: true }));
			list.map().on((data) => {
				expect(data.group).to.be('awesome');
				expect(data.married).to.be(true);
				expect(data.name).to.be('Alice');
				doneIfIdle(done, gun);
			});
		});

		it('get list set map val', (done) => {
			const gun = Gun();

			const list = gun.get('list');

			list.set(gun.get('alice').put({ name: 'Alice', group: 'awesome', married: true }));
			list.set(gun.get('bob').put({ name: 'Bob', group: 'cool', married: true }));
			list.set(gun.get('carl').put({ name: 'Carl', group: 'cool', married: false }));
			list.set(gun.get('dave').put({ name: 'Dave', group: 'awesome', married: true }));

			const check = {};
			const count = {};
			list.map().once((data, id) => {
				check[id] = data;
				count[id] = (count[id] || 0) + 1;
				if (check.alice && check.bob && check.carl && check.dave) {
					clearTimeout(done.to);
					done.to = setTimeout(() => {
						expect(count.alice).to.be(1);
						expect(check.alice.name).to.be('Alice');
						expect(check.alice.group).to.be('awesome');
						expect(check.alice.married).to.be(true);
						expect(count.bob).to.be(1);
						expect(check.bob.name).to.be('Bob');
						expect(check.bob.group).to.be('cool');
						expect(check.bob.married).to.be(true);
						expect(count.carl).to.be(1);
						expect(check.carl.name).to.be('Carl');
						expect(check.carl.group).to.be('cool');
						expect(check.carl.married).to.be(false);
						expect(count.dave).to.be(1);
						expect(check.dave.name).to.be('Dave');
						expect(check.dave.group).to.be('awesome');
						expect(check.dave.married).to.be(true);
						doneIfIdle(done, gun);
					}, 50);
				}
			});
		});

		it('get get get set root get put', (done) => {
			const gun = Gun().get('app');
			gun
				.get('alias')
				.get('mark')
				.set(
					gun.back(-1).get('pub').put({
						alias: 'mark',
						auth: 'encrypt',
						born: 1,
						pub: 'pub',
						salt: 'random'
					})
				);
			setTimeout(() => {
				gun.get((context) => {
					done.app = done.app || context.put.alias;
				});
				gun
					.back(-1)
					.get('pub')
					.get((context) => {
						done.pub = done.pub || context.put.auth;
					});
				gun
					.get('alias')
					.get((context) => {
						done.alias = done.alias || context.put.mark;
					})
					.get('mark')
					.on((data) => {
						clearTimeout(done.to);
						done.to = setTimeout(() => {
							done.mark = done.mark || data.pub;
							expect(Gun.valid(done.mark)).to.be('pub');
							expect(done.app).to.be.ok();
							expect(done.pub).to.be.ok();
							expect(done.alias).to.be.ok();
							if (done.c) {
								return;
							}
							done.c = 1;
							doneIfIdle(done, gun);
						}, 100);
					});
			}, 100);
		});

		it('get put get get put reload get get then get', function (done) {
			this.timeout(9000);
			const gun = Gun();

			gun.get('stef').put({ name: 'Stef' });
			const address = {
				country: 'Netherlands',
				zip: '999999'
			};
			gun.get('stef').get('address').put(address);

			// reload
			setTimeout(() => {
				const gun2 = Gun();
				gun2
					.get('stef')
					.get('address')
					.once((data) => {
						done.a = true;
						expect(data.country).to.be('Netherlands');
						expect(data.zip).to.be('999999');
						if (!done.s) {
							return;
						}
						if (done.c) {
							return;
						}
						done.c = 1;
						doneIfIdle(done, gun2);
					});
				gun2.get('stef').once((data) => {
					done.s = true;
					expect(data.name).to.be('Stef');
					expect(data.address).to.be.ok();
					if (!done.a) {
						return;
					}
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun2);
				});
			}, 1200);
		});

		it('get get get any parallel', (done) => {
			Gun.statedisk(
				{
					bob: {
						age: 29,
						name: 'Bob!'
					}
				},
				'parallel',
				() => {
					gun
						.get('parallel')
						.get('bob')
						.get('age')
						.get((context) => {
							const data = context.put;
							const field = context.get;
							expect(data).to.be(29);
							expect(field).to.be('age');
							done.age = true;
						});
					gun
						.get('parallel')
						.get('bob')
						.get('name')
						.get((context) => {
							const data = context.put;
							const field = context.get;
							expect(data).to.be('Bob!');
							expect(field).to.be('name');
							done.name = true;
							expect(done.age).to.be.ok();
							if (done.c) {
								return;
							}
							done.c = 1;
							doneIfIdle(done, gun);
						});
				}
			);
		});

		it('get get get any later', (done) => {
			Gun.statedisk(
				{
					bob: { _: { '#': 'ddfsa' }, age: 29, name: 'Bob!' }
				},
				'parallel/later',
				() => {
					gun
						.get('parallel/later')
						.get('bob')
						.get('age')
						.get((context) => {
							const data = context.put;
							const field = context.get;
							expect(data).to.be(29);
							expect(field).to.be('age');
							done.age = true;
						});
					setTimeout(() => {
						gun
							.get('parallel/later')
							.get('bob')
							.get('name')
							.get((context) => {
								const data = context.put;
								const field = context.get;
								expect(data).to.be('Bob!');
								expect(field).to.be('name');
								done.name = true;
								expect(done.age).to.be.ok();
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							});
					}, 400);
				}
			);
		});

		it('get get get any not', (done) => {
			gun
				.get('parallel/not')
				.get('bob')
				.get('age')
				.get((context) => {
					const data = context.put;
					const field = context.get;
					expect(data).to.be(undefined);
					expect(field).to.be('age');
					done.age = true;
				});
			gun
				.get('parallel/not')
				.get('bob')
				.get('name')
				.get((context) => {
					const data = context.put;
					const field = context.get;
					expect(data).to.be(undefined);
					expect(field).to.be('name');
					done.name = true;
					expect(done.age).to.be.ok();
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
				});
		});

		it('get get get any not later', (done) => {
			gun
				.get('parallel/not/later')
				.get('bob')
				.get('age')
				.get((context) => {
					const data = context.put;
					const field = context.get;
					expect(data).to.be(undefined);
					expect(field).to.be('age');
					done.age = true;
				});
			setTimeout(() => {
				gun
					.get('parallel/not/later')
					.get('bob')
					.get('name')
					.get((context) => {
						const data = context.put;
						const field = context.get;
						expect(data).to.be(undefined);
						expect(field).to.be('name');
						done.name = true;
						expect(done.age).to.be.ok();
						if (done.c) {
							return;
						}
						done.c = 1;
						doneIfIdle(done, gun);
					});
			}, 400);
		});

		it('get any any', (done) => {
			Gun.statedisk(
				{
					hello: 'world',
					goodbye: 'mars'
				},
				'full',
				() => {
					gun.get('full').get((context) => {
						const data = context.$._.put || context.put;
						expect(data.hello).to.be('world');
						expect(data.goodbye).to.be('mars');
					});
					gun.get('full').get((context) => {
						const data = context.$._.put || context.put;
						expect(data.hello).to.be('world');
						expect(data.goodbye).to.be('mars');
						if (done.c) {
							return;
						}
						done.c = 1;
						doneIfIdle(done, gun);
					});
				}
			);
		});

		it('get any any later', (done) => {
			Gun.statedisk(
				{
					hello: 'world',
					goodbye: 'mars'
				},
				'full/later',
				() => {
					gun.get('full/later').get((context) => {
						const data = context.$._.put || context.put;
						expect(data.hello).to.be('world');
						expect(data.goodbye).to.be('mars');
					});
					setTimeout(() => {
						gun.get('full/later').get((context) => {
							const data = context.$._.put || context.put;
							expect(data.hello).to.be('world');
							expect(data.goodbye).to.be('mars');
							if (done.c) {
								return;
							}
							done.c = 1;
							doneIfIdle(done, gun);
						});
					}, 400);
				}
			);
		});

		it('multiple times map', (done) => {
			const gun = Gun();

			gun.get('A').put({
				B: {
					C: {
						pub: 'fdsa',
						y: 'mark'
					}
				},
				timber: {
					asdf: {
						pub: 'asdf',
						name: 'timber'
					}
				}
			});

			const check = { on: {}, once: {} };
			setTimeout(() => {
				gun
					.get('A')
					.map()
					.map()
					.on((data) => {
						check.on[data.pub] = true;
					});
			}, 900);

			setTimeout(() => {
				gun
					.get('A')
					.map()
					.map()
					.once((data) => {
						check.once[data.pub] = true;
						if (check.on.asdf && check.on.fdsa && check.once.asdf && check.once.fdsa) {
							if (done.c) {
								return;
							}
							done.c = 1;
							doneIfIdle(done, gun);
						}
					});
			}, 1200);
		});

		it('many maps with @rogowski!', (done) => {
			const gun = Gun();
			const data = {
				levelA2: { levelA3: { levelA4: { levelA5: 'hello' } } },
				levelB2: { levelB3: { levelB4: { levelB5: 'world' } } }
			};

			Gun.statedisk(data, 'level1', () => {
				const check = {};
				gun.get('level1').on((value, key) => {
					check[key] = value;
				});
				gun
					.get('level1')
					.map()
					.on((value, key) => {
						check[key] = value;
					});
				gun
					.get('level1')
					.map()
					.map()
					.on((value, key) => {
						check[key] = value;
					});
				gun
					.get('level1')
					.map()
					.map()
					.map()
					.on((value, key) => {
						check[key] = value;
						check.to =
							check.to ||
							setTimeout(() => {
								expect(check.level1.levelA2).to.eql({ '#': 'level1/levelA2' });
								expect(check.level1.levelB2).to.eql({ '#': 'level1/levelB2' });

								expect(check.levelA2.levelA3).to.eql({ '#': 'level1/levelA2/levelA3' });
								expect(check.levelA3.levelA4).to.eql({ '#': 'level1/levelA2/levelA3/levelA4' });
								expect(check.levelA4.levelA5).to.be('hello');

								expect(check.levelB2.levelB3).to.eql({ '#': 'level1/levelB2/levelB3' });
								expect(check.levelB3.levelB4).to.eql({ '#': 'level1/levelB2/levelB3/levelB4' });
								expect(check.levelB4.levelB5).to.be('world');

								doneIfIdle(done, gun);
							}, 250);
					});
				gun
					.get('level1')
					.map()
					.map()
					.map()
					.map()
					.on((value, key) => {
						check[key] = value;
					});
			});
		});

		it('many maps with @rogowski last value map', (done) => {
			const gun = Gun();
			const data = {
				levelA2: { levelA3: { levelA4: { levelA5: 'hello' } } },
				levelB2: { levelB3: { levelB4: { levelB5: 'world' } } }
			};

			Gun.statedisk(data, 'level1p', () => {
				const check = {};
				gun
					.get('level1p')
					.map()
					.map()
					.map()
					.map()
					.on((value, key) => {
						check[key] = value;
						check.to =
							check.to ||
							setTimeout(() => {
								expect(check.levelA5).to.be('hello');
								expect(check.levelB5).to.be('world');
								doneIfIdle(done, gun);
							}, 20);
					});
			});
		});

		it('multiple map test with @rogowski!', (done) => {
			const check = {};
			const gun1 = Gun();
			gun1.get('mmA').put({
				B: {
					C: {
						pub: 'fdsa',
						y: 'mark'
					}
				},
				timber: {
					asdf: {
						pub: 'asdf',
						name: 'timber'
					}
				}
			});
			gun1
				.get('mmA')
				.map()
				.map()
				.on((data, has) => {
					check[has + 1] = data;
				});

			setTimeout(() => {
				const gun2 = Gun();
				gun2.get('2mmA').put({
					nest: {
						B: {
							C: {
								pub: 'fdsa',
								y: 'mark'
							}
						},
						timber: {
							asdf: {
								pub: 'asdf',
								name: 'timber'
							}
						}
					}
				});

				gun2
					.get('2mmA')
					.get('nest')
					.map()
					.map()
					.on((data, has) => {
						check[has + 2] = data;
						check.to =
							check.to ||
							setTimeout(() => {
								if (
									check.C1.pub === 'fdsa' &&
									check.C1.y === 'mark' &&
									check.asdf1.pub === 'asdf' &&
									check.asdf1.name === 'timber' &&
									check.C2.pub === 'fdsa' &&
									check.C2.y === 'mark' &&
									check.asdf2.pub === 'asdf' &&
									check.asdf2.name === 'timber'
								) {
									doneIfIdle(done, gun2);
								}
							}, 150);
					});
			}, 70);
		});

		it('multiple times', (done) => {
			let gun;
			gun = Gun();
			const app = gun.get('mult/times');

			app
				.get('alias')
				.get('mark')
				.set(
					gun.get('ASDF').put({
						pub: 'ASDF',
						alias: 'mark',
						born: 1
					})
				);

			gun.get('mult/times').get('alias').map().map().get('pub').on(onData);
			function onData(data) {
				done.one = done.one || data;
				if (!done.one || !done.two) {
					return;
				}
				expect(done.one).to.be('ASDF');
				expect(done.two).to.be('mark');
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			}

			setTimeout(() => {
				app
					.get('alias')
					.map()
					.map()
					.get('alias')
					.on((data) => {
						done.two = data;
						onData();
					});
			}, 10);
		});

		it('multiple times partial', (done) => {
			Gun.statedisk(
				{ alias: { mark: { pub: { _: { '#': 'PUB' }, pub: 'asdf', alias: 'mark', born: 1 } } } },
				'mult/times/part',
				() => {
					const gun = Gun();
					const app = gun.get('mult/times/part');

					app
						.get('alias')
						.get('mark')
						.map()
						.once((alias) => {
							done.alias = alias;
						});

					setTimeout(() => {
						app
							.get('alias')
							.map()
							.map()
							.get('born')
							.on((data) => {
								expect(data).to.be(1);
								expect(done.alias.pub).to.be('asdf');
								expect(done.alias.alias).to.be('mark');
								expect(done.alias.born).to.be(1);
								if (done.c) {
									return;
								}
								done.c = 1;
								doneIfIdle(done, gun);
							});
					}, 400);
				}
			);
		});

		it('put on a put', (done) => {
			const gun = Gun();
			const chainA = gun.get('put/on/put').get('a').get('b');
			const bar = gun.get('put/on/put/ok').get('a').get('b');

			bar.put({ a: 1 });
			bar.on((data) => {
				if (data.a === 1 && data.c === 3) {
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
				}
			});

			chainA.on(() => {
				bar.put({ c: 3 });
			});
			chainA.put({ b: 2 });
		});

		it('map with map function', (done) => {
			const gun = Gun();
			const soul = 'map/mapfunc';
			const app = gun.get(soul);
			const list = app.get('list');

			const check = {};
			list
				.map((user) => {
					return user.age === 27 ? user.name + 'thezombie' : undefined;
				})
				.on((data) => {
					check[data] = true;
					if (check.alicethezombie && check.bobthezombie) {
						if (done.c) {
							return;
						}
						done.c = 1;
						setTimeout(() => {
							doneIfIdle(done, gun);
						}, 99);
					}
				});
			list.set({ name: 'alice', age: 27 });
			list.set({ name: 'bob', age: 27 });
			list.set({ name: 'carl', age: 29 });
			list.set({ name: 'dave', age: 25 });
		});

		it('once map function once', (done) => {
			const gun = Gun();

			const check = {};
			gun.get('useromo').get('alice').put({ name: 'Alice', email: 'alice@example.com' });
			gun.get('useromo').get('bob').put({ name: 'Bob', email: 'bob@example.com' });
			gun.get('useromo').get('carl').put({ name: 'Carl', email: 'carl@example.com' });

			gun
				.get('useromo')
				.once()
				.map((value) => {
					return value;
				})
				.once((value, key) => {
					check[key] = (check[key] || 0) + 1;
					if (check.alice === 1 && check.bob === 1 && check.carl === 1) {
						if (done.c) {
							return;
						}
						done.c = 1;
						setTimeout(() => {
							doneIfIdle(done, gun);
						}, 9);
					}
				});
		});

		it('val and then map', (done) => {
			const gun = Gun();
			const soul = 'val/then/map';
			const list = gun.get(soul);

			list.set(gun.get('alice').put({ name: 'alice', age: 27 }));
			list.set(gun.get('bob').put({ name: 'bob', age: 27 }));
			list.set(gun.get('carl').put({ name: 'carl', age: 29 }));
			list.set(gun.get('dave').put({ name: 'dave', age: 25 }));

			const check = {};
			list
				.once()
				.map()
				.on((data, key) => {
					check[key] = data;
					clearTimeout(done.to);
					done.to = setTimeout(() => {
						if (check.alice && check.bob && check.carl && check.dave && done.last) {
							expect(check.alice.age).to.be(27);
							expect(check.bob.age).to.be(28);
							expect(check.carl.age).to.be(29);
							expect(check.dave.age).to.be(25);
							expect(check.eve).to.not.be.ok();
							if (done.c) {
								return;
							}
							done.c = 1;
							setTimeout(() => {
								doneIfIdle(done, gun);
							}, 9);
						}
					}, 600);
				});
			setTimeout(() => {
				list.set(gun.get('eve').put({ name: 'eve', age: 30 }));
				gun.get('bob').get('age').put(28);
				done.last = true;
			}, 300);
		});

		it('check null on map', (done) => {
			const list = gun.get('myList');
			list.map((value) => {
				if (value === 'hello world') {
					done.one = true;
				}
				if (value === null) {
					done.two = true;
				}
				if (done.one && done.two) {
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
				}
			});
			list.get('message').put('hello world'); // outputs "message: hello world"
			list.get('message').put(null); // throws Uncaught TypeError: Cannot read property '#' of null
		});

		it('Check multi instance message passing', (done) => {
			let gunD;
			let gunB;
			// NOTICE: The behavior of this test changed from v0.2020.520 to version after.
			if (!Gun.window) {
				require('../lib/fsrm')('', 'bdata');
				require('../lib/fsrm')('', 'ddata');
			}
			Gun.on('opt', (ctx) => {
				ctx.on('out', function (msg) {
					this.to.next(msg);
					const onGun = ctx;
					// copy message.
					const copy = {};
					Object.keys(msg).forEach((key) => {
						copy[key] = msg[key];
					});
					delete copy.out;
					delete copy._;
					msg = copy;
					if (onGun.$ === gunB) {
						if (gunD) {
							msg.$ = gunD;
							gunD.on('in', msg);
						}
					} else if (onGun.$ === gunD) {
						msg.$ = gunB;
						gunB.on('in', msg);
					}
				});
			});

			gunB = Gun({ file: 'bdata' });
			gunD = null;

			const chainB = gunB.get('key');
			chainB.put({ msg: 'hello' });

			gunD = Gun({ file: 'ddata' });
			const chainD = gunD.get('key');
			chainD.map().on((value) => {
				expect(value).to.be('hello');
				if (done.c) {
					return;
				}
				done.c = 1;
				setTimeout(() => {
					doneIfIdle(0, gunB);
					doneIfIdle(done, gunD);
				}, 1700);
			});
		});

		it('val should now get called if no data is found', (done) => {
			const gun = Gun();

			gun
				.get('nv/foo')
				.get('bar')
				.get('baz')
				.once((value) => {
					expect(value).to.be(undefined);
					done.fbb = true;
				});

			gun.get('nv/totesnothing').once((value) => {
				expect(value).to.be(undefined);
				done.t = true;
			});

			gun
				.get('nv/bz')
				.get('lul')
				.once((value) => {
					expect(value).to.be(undefined);
					done.bzl = true;
					setTimeout(() => {
						if (done.fbb && done.t && done.bzl) {
							if (done.c) {
								return;
							}
							done.c = 1;
							doneIfIdle(done, gun);
						}
					}, 100);
				});
		});

		it('Callbacks should have database safe data copies', (done) => {
			const gun = Gun();

			gun.get('ds/safe').put({ a: 1 });

			gun.get('ds/safe').on((data) => {
				data.b = 2;
			});

			gun.get('ds/safe').once(() => {
				expect(gun.back(-1)._.graph['ds/safe'].b).to.not.be.ok();
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			});
		});

		it('If chain cannot be called, ack', (done) => {
			Gun.statedisk({ wat: 1, a: true }, 'nl/app', () => {
				const gun = Gun();
				const app = gun.get('nl/app');

				app.get(
					(context) => {
						if (done.a) {
							return;
						}
						context = (context.$$ || context.$)._.put;
						expect(context.wat).to.be(1);
						expect(context.a).to.be(true);
						done.a = 1;
					},
					{ v2020: 1 }
				);

				app
					.get('a')
					.get('b')
					.get(
						(context) => {
							context = (context.$$ || context.$)._.put;
							expect(context).to.be(undefined);
							expect(done.a).to.be.ok();
							done.b = (done.b || 0) + 1;
						},
						{ v2020: 1 }
					);

				setTimeout(() => {
					app
						.get('a')
						.get('b')
						.get(() => {
							expect(done.b).to.be(1);
							done.c = (done.c || 0) + 1;
						});

					app.get('a').put('lol');

					setTimeout(() => {
						expect(done.c).to.be(1);
						if (done.d) {
							return;
						}
						done.d = 1;
						doneIfIdle(done, gun);
					}, 50);
				}, 50);
			});
		});

		it('Chain on known nested object should ack', (done) => {
			Gun.statedisk({ bar: { wat: 1 } }, 'nl/app', () => {
				const gun = Gun();
				const app = gun.get('nl/app').get('bar');

				app.get((context) => {
					if (!context || !context.put || !context.put.wat) {
						return;
					}
					expect(context.put.wat).to.be(1);
					done.a = 1;
					if (!done.u) {
						return;
					}
					expect(done.u).to.be.ok();
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
				});

				app
					.get('a')
					.get('b')
					.get(
						(context) => {
							expect(context.put).to.be(undefined);
							done.u = true;
							if (!done.a) {
								return;
							}
							expect(done.a).to.be.ok();
							if (done.c) {
								return;
							}
							done.c = 1;
							doneIfIdle(done, gun);
						},
						{ v2020: 1 }
					);
			});
		});

		it('Soul above but not beneath', function (done) {
			this.timeout(5000);
			const gun = Gun();
			const chain = gun.get('sabnb');
			chain.get('profile').put({ _: { '#': 'sabnbprofile' }, name: 'Plum' });

			setTimeout(() => {
				chain.get('profile').get('said').get('asdf').put('yes');
				setTimeout(() => {
					chain.once((data) => {
						expect(data.profile).to.be.eql({ '#': 'sabnbprofile' });
						if (done.c) {
							return;
						}
						done.c = 1;
						doneIfIdle(done, gun);
					});
				}, 100);
			}, 100);
		});

		it('users map map who said map on', function (done) {
			let timer;
			let saidList;
			let end;
			this.timeout(1000 * 9);
			const gun = Gun();

			gun.get('users/mm').put({
				alice: { _: { '#': 'alias/alice' }, 'pub/asdf': { _: { '#': 'pub/asdf' }, pub: 'asdf' } },
				bob: { _: { '#': 'alias/bob' }, 'pub/fdsa': { _: { '#': 'pub/fdsa' }, pub: 'fdsa' } }
			});

			const check = {};
			gun
				.get('users/mm')
				.map()
				.map()
				.get('who')
				.get('said')
				.map()
				.on((msg) => {
					delete check[msg.num];
					clearTimeout(end);
					end = setTimeout(() => {
						if (!Object.empty(check)) {
							return;
						}
						doneIfIdle(done, gun);
					}, 9);
				});

			saidList = gun.get('pub/asdf').get('who').get('said');

			function run(i) {
				saidList.set({
					what: i + ' Hello world!',
					num: i,
					who: 'asdf',
					id: 'alice'
				});
			}

			let i = 0;
			const total = 9;
			timer = setTimeout(function frame() {
				if (total <= i) {
					clearTimeout(timer);
					return;
				}
				i++;
				check[i] = true;
				run(i);
				setTimeout(frame, 1);
			}, 1);
		});

		it('get map should not slowdown', function (done) {
			let many;
			let diff;
			let prev;
			this.timeout(9000);
			const gun = Gun({ test_no_peer: true }).get('g/m/no/slow');
			const max = 90;
			const total = 500;
			let largest = -1;
			const gone = {};
			gun
				.get('history')
				.map()
				.on((time, index) => {
					diff = Date.now() - time;
					expect(gone[index]).to.not.be.ok();
					gone[index] = diff;
					largest = largest < diff ? diff : largest;
					expect(diff > max).to.not.be.ok();
				});
			let turns = 0;
			many = setTimeout(function writeNext() {
				// setTimeout rather than setInterval: an interval is scheduled less evenly, which failed this test.
				if (turns > total || (diff || 0) > max + 5) {
					if (diff === undefined) {
						return;
					}
					clearTimeout(many);
					expect(typeof diff === 'number').to.be.ok();
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
					return;
				}
				prev = Date.now();
				const put = {};
				put[(turns += 1)] = prev;
				gun.put({ history: put });
				many = setTimeout(writeNext, 1);
			}, 1);
		});

		it('Check put callback', (done) => {
			const gun = Gun();

			gun
				.get('c/p/c')
				.get('a')
				.put('lol', () => {
					doneIfIdle(done, gun);
				});
		});

		it('Resume reads after put error', (done) => {
			const gun = Gun();

			gun.get('r/r/a/p/e').put({ a: 1 });
			setTimeout(() => {
				gun
					.get('r/r/a/p/e')
					.get('a')
					.get('b')
					.get('c')
					.put([], (ack) => {
						expect(ack.err).to.be.ok();
						expect(ack.err.toLowerCase().indexOf('array') >= 0).to.be.ok();
						expect(ack.err.toLowerCase().indexOf('a.b.c') >= 0).to.be.ok();
						setTimeout(() => {
							gun.get('r/r/a/p/e').once((data) => {
								expect(data.a).to.be(1);
								doneIfIdle(done, gun);
							});
						}, 50);
					});
			}, 100);
		});

		it('bad key isolation: returns err ack to local and remote sender while forwarding/saving healthy keys', (done) => {
			const gun = Gun({
				radisk: false,
				localStorage: false,
				multicast: false,
				axe: false,
				peers: [],
				WebSocket: function () {}
			});
			const root = gun._;
			const mesh = root.opt.mesh;
			const localId = 'test_bad_local_' + Date.now();
			const localAllBadId = 'test_bad_local_all_' + Date.now();
			const wireId = 'test_bad_wire_' + Date.now();
			const wireAllBadId = 'test_bad_wire_all_' + Date.now();
			const localAcks = [];
			const putItems = {};
			const sentA = [];
			const sentC = [];

			function collect(target) {
				return function (raw) {
					const parsed = JSON.parse(raw);
					if (parsed instanceof Array) {
						parsed.forEach((msg) => {
							target.push(msg);
						});
					} else {
						target.push(parsed);
					}
				};
			}

			const peerA = { id: 'peerA', wire: { send: collect(sentA) } };
			const peerC = { id: 'peerC', wire: { send: collect(sentC) } };
			mesh.hi(peerA);
			mesh.hi(peerC);

			root.on('put', function (msg) {
				this.to.next(msg);
				if (!msg || !msg.put || !msg.put['#']) {
					return;
				}
				putItems[msg.put['#'] + '.' + msg.put['.']] = msg.put[':'];
				const messageId = msg['#'];
				setTimeout(() => {
					root.on('in', { '@': messageId, ok: 1 });
				}, 5);
			});

			root.on('in', function (msg) {
				if (msg && (msg['@'] === localId || msg['@'] === localAllBadId)) {
					localAcks.push(msg);
				}
				this.to.next(msg);
			});

			const now = Gun.state();
			// 1) Local mixed put (4 bad items + 3 healthy keys)
			root.on('in', {
				'#': localId,
				put: {
					node_a: {
						_: { '#': 'node_a', '>': { good_before: now, bad_val: now, good_after: now } },
						good_before: 'ok1',
						bad_nostate: 'should_skip_nostate',
						bad_val: [1, 2, 3],
						good_after: 'ok2'
					},
					bad_only: {
						_: { '#': 'bad_only', '>': {} },
						x: 'nostate'
					},
					bad_node: null,
					node_b: {
						_: { '#': 'node_b', '>': { healthy: now } },
						healthy: 'still_saved'
					}
				}
			});
			// 2) Remote peerA mixed put (4 bad items + 3 healthy keys)
			mesh.hear(
				JSON.stringify({
					'#': wireId,
					put: {
						r_node_a: {
							_: { '#': 'r_node_a', '>': { good_before: now, bad_val: now, good_after: now } },
							good_before: 'rok1',
							bad_nostate: 'r_skip',
							bad_val: [4, 5],
							good_after: 'rok2'
						},
						r_bad_only: {
							_: { '#': 'r_bad_only', '>': {} },
							x: 'r_nostate'
						},
						r_bad_node: null,
						r_node_b: {
							_: { '#': 'r_node_b', '>': { healthy: now } },
							healthy: 'r_saved'
						}
					}
				}),
				peerA
			);
			// 3) Remote peerA all-bad put
			mesh.hear(JSON.stringify({ '#': wireAllBadId, put: { only_bad: null } }), peerA);
			// 4) Local all-bad put
			root.on('in', { '#': localAllBadId, put: { only_bad_local: null } });

			setTimeout(() => {
				try {
					function filterMsg(list, matches) {
						const matching = [];
						for (let i = 0; i < list.length; i++) {
							if (matches(list[i])) {
								matching.push(list[i]);
							}
						}
						return matching;
					}
					// Local sender got exactly 1 err ack per bad message (no flooding) + ok ack from storage for localId
					expect(
						filterMsg(localAcks, (msg) => {
							return msg['@'] === localId && msg.err;
						}).length
					).to.be(1);
					expect(
						filterMsg(localAcks, (msg) => {
							return msg['@'] === localId && msg.ok;
						}).length
					).to.be(1);
					expect(
						filterMsg(localAcks, (msg) => {
							return msg['@'] === localAllBadId && msg.err;
						}).length
					).to.be(1);
					// Storage & graph saved only healthy keys/nodes
					expect(putItems['node_a.good_before']).to.be('ok1');
					expect(putItems['node_a.good_after']).to.be('ok2');
					expect(putItems['node_b.healthy']).to.be('still_saved');
					expect(putItems['node_a.bad_nostate']).to.be(undefined);
					expect(putItems['node_a.bad_val']).to.be(undefined);
					expect(putItems['r_node_a.good_before']).to.be('rok1');
					expect(putItems['r_node_a.good_after']).to.be('rok2');
					expect(putItems['r_node_b.healthy']).to.be('r_saved');
					expect(putItems['r_node_a.bad_nostate']).to.be(undefined);
					expect(putItems['r_node_a.bad_val']).to.be(undefined);
					expect(root.graph.bad_node).to.be(undefined);
					expect(root.graph.bad_only).to.be(undefined);
					expect(root.graph.r_bad_node).to.be(undefined);
					expect(root.graph.r_bad_only).to.be(undefined);
					expect(root.graph.node_a.good_after).to.be('ok2');
					expect(root.graph.node_b.healthy).to.be('still_saved');
					expect(root.graph.r_node_a.good_after).to.be('rok2');
					expect(root.graph.r_node_b.healthy).to.be('r_saved');
					// Remote sender peerA got exactly 1 err ack for wireId and wireAllBadId, and NOT its own wire1 put echoed back
					expect(
						filterMsg(sentA, (msg) => {
							return msg['@'] === wireId && msg.err;
						}).length
					).to.be(1);
					expect(
						filterMsg(sentA, (msg) => {
							return msg['@'] === wireAllBadId && msg.err;
						}).length
					).to.be(1);
					expect(
						filterMsg(sentA, (msg) => {
							return msg['#'] === wireId && msg.put;
						}).length
					).to.be(0);
					// Other peerC received cleaned local1 & wire1 puts with ONLY healthy keys/nodes and NO bad keys/nodes/err acks/all-bad puts
					const localSentToC = filterMsg(sentC, (msg) => {
						return msg['#'] === localId && msg.put;
					})[0];
					const wireSentToC = filterMsg(sentC, (msg) => {
						return msg['#'] === wireId && msg.put;
					})[0];
					expect(localSentToC).to.be.ok();
					expect(localSentToC.put.node_a.good_before).to.be('ok1');
					expect(localSentToC.put.node_a.good_after).to.be('ok2');
					expect(localSentToC.put.node_a.bad_nostate).to.be(undefined);
					expect(localSentToC.put.node_a.bad_val).to.be(undefined);
					expect(localSentToC.put.node_a._['>'].bad_val).to.be(undefined);
					expect((localSentToC.put.bad_only || {}).x).to.be(undefined);
					expect(localSentToC.put.bad_node).to.be(undefined);
					expect(localSentToC.put.node_b.healthy).to.be('still_saved');
					expect(wireSentToC).to.be.ok();
					expect(wireSentToC.put.r_node_a.good_before).to.be('rok1');
					expect(wireSentToC.put.r_node_a.good_after).to.be('rok2');
					expect(wireSentToC.put.r_node_a.bad_nostate).to.be(undefined);
					expect(wireSentToC.put.r_node_a.bad_val).to.be(undefined);
					expect(wireSentToC.put.r_node_a._['>'].bad_val).to.be(undefined);
					expect((wireSentToC.put.r_bad_only || {}).x).to.be(undefined);
					expect(wireSentToC.put.r_bad_node).to.be(undefined);
					expect(wireSentToC.put.r_node_b.healthy).to.be('r_saved');
					expect(
						filterMsg(sentC, (msg) => {
							return msg['#'] === localAllBadId || msg['#'] === wireAllBadId;
						}).length
					).to.be(0);
					expect(
						filterMsg(sentC, (msg) => {
							return msg['@'] === wireId || msg['@'] === wireAllBadId;
						}).length
					).to.be(0);
					done();
				} catch (e) {
					done(e);
				}
			}, 120);
		});

		it('Multiple subscribes should trigger', (done) => {
			// thanks to @ivkan for reporting and providing test.
			const gun = Gun();
			const check = {};
			gun.get('m/s/key').put({ property: 'value' });

			gun.get('m/s/key').on((data) => {
				check['a' + data.property] = 1;
			});

			gun.get('m/s/key').on((data) => {
				check['b' + data.property] = 1;
				if (check.avalue && check.bvalue && check.anewValue && check.bnewValue) {
					if (done.c) {
						return;
					}
					done.c = true;
					doneIfIdle(done, gun);
				}
			});

			setTimeout(() => {
				gun.get('m/s/key').put({ property: 'newValue' });
			}, 1000);
		});

		it('Deep puts with peer should work', (done) => {
			const gun = Gun();
			gun
				.get('who')
				.get('all')
				.put({ what: 'hello world!', when: Gun.state() }, () => {
					gun
						.get('who')
						.get('all')
						.once((data) => {
							expect(data.what).to.be.ok();
							expect(data.when).to.be.ok();
							doneIfIdle(done, gun);
						});
				});
		});

		it('Set a ref should be found', (done) => {
			const gun = Gun();
			const msg = { what: 'hello world' };
			const ref = gun
				.get('s/r/who')
				.get('all')
				.set(msg, () => {});
			gun
				.get('s/r/who')
				.get('said')
				.set(ref, () => {});
			gun
				.get('s/r/who')
				.get('said')
				.map()
				.once((data) => {
					expect(data.what).to.be.ok();
					doneIfIdle(done, gun);
				});
		});

		it('Nested listener should be called', (done) => {
			const gun = Gun();

			const app = gun.get('nl/app');
			app.get('watcher/1').put({ stats: { num: 3 }, name: 'trex' });
			let callCount = 0;

			app
				.get('watcher/1')
				.get('stats')
				.on((value) => {
					if (++callCount === 1) {
						expect(value.num).to.be(3);
						return;
					}
					expect(value.num).to.be(4);
					if (done.c) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, gun);
				});

			setTimeout(() => {
				app.get('watcher/1').put({ stats: { num: 4 }, name: 'trexxx' });
			}, 100);
		});

		it.skip('do not refire', (done) => {
			// Reported by @yokowasis. Fails: `on` runs once per batch the puts are split into (16 times here), not once.
			const gun = Gun();

			for (let i = 0; i <= 100; i++) {
				gun
					.get('something')
					.get('level1')
					.put({
						[i]: i
					});
			}

			for (let i = 0; i <= 100; i++) {
				gun
					.get('something')
					.get('level1')
					.get('level2')
					.put({
						[i]: i
					});
			}

			let count = 0;
			setTimeout(() => {
				gun
					.get('something')
					.get('level1')
					.on(() => {
						count++;
					});

				setTimeout(() => {
					gun
						.get('something')
						.get('level1')
						.once(() => {
							setTimeout(() => {
								expect(count).to.be(1);
								doneIfIdle(done, gun);
							}, 100);
						});
				}, 100);
			}, 100);
		});

		it('Check that events are called with multiple instances', (done) => {
			const gunA = Gun({ file: 'A.json' });
			const gunB = Gun({ file: 'B.json' });
			const gunC = Gun({ file: 'C.json' });

			const check = {};

			gunA.get('some path A').map((value) => {
				check.A = value;
			});
			gunB.get('some path B').map((value) => {
				check.B = value;
			});
			gunC.get('some path C').map((value) => {
				check.C = value;
			});

			gunA.get('some path A').put({ simple: 'message' });
			gunB.get('some path B').put({ simple: 'message' });
			gunC.get('some path C').put({ simple: 'message' });
			setTimeout(() => {
				expect(check.A).to.be('message');
				expect(check.B).to.be('message');
				expect(check.C).to.be('message');
				doneIfIdle(0, gunA);
				doneIfIdle(0, gunB);
				doneIfIdle(done, gunC);
			}, 100);
		});

		it('ack aggregation bypass', (done) => {
			// Alice <-> Bob (relay) <-> Carl. Carl's answer has to travel back to Alice through Bob.
			// The WebSocket stub makes GUN create a mesh on Node; the wires below replace the network.
			const create = () => Gun(Object.assign({ peers: [], WebSocket: function () {} }, memoryOnly));
			const alice = create();
			const bob = create();
			const carl = create();

			const connect = function (left, right) {
				const toRight = { id: String.random(9) };
				const toLeft = { id: String.random(9) };
				toRight.wire = { send: (raw) => setTimeout(() => right.hear(raw, toLeft), 1) };
				toLeft.wire = { send: (raw) => setTimeout(() => left.hear(raw, toRight), 1) };
				left.hi(toRight);
				right.hi(toLeft);
			};
			connect(alice.back('opt.mesh'), bob.back('opt.mesh'));
			connect(bob.back('opt.mesh'), carl.back('opt.mesh'));

			carl.on('put', function (msg) {
				this.to.next(msg);
				setTimeout(() => {
					carl.on('out', { '@': msg['#'], ok: { BANANA: 9 } });
				}, 10);
			});

			setTimeout(() => {
				alice.get('test').put(
					{ a: 1, b: 2, c: 3 },
					(ack) => {
						if (done.c || !ack.ok || !ack.ok.BANANA) {
							return;
						}
						done.c = 1;
						expect(ack.ok.BANANA).to.be(9);
						done();
					},
					{ acks: 99 }
				);
			}, 50);
		});

		it('get any any none', (done) => {
			gun.get('full/none').get((context) => {
				const data = context.put;
				expect(data).to.be(undefined);
			});
			gun.get('full/none').get((context) => {
				const data = context.put;
				expect(data).to.be(undefined);
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			});
		});

		it('get any any none later', (done) => {
			gun.get('full/none/later').get((context) => {
				const data = context.put;
				expect(data).to.be(undefined);
			});
			setTimeout(() => {
				gun.get('full/none/later').get((context) => {
					const data = context.put;
					expect(data).to.be(undefined);
					doneIfIdle(done, gun);
				});
			}, 400);
		});

		it('get get any parallel', (done) => {
			Gun.statedisk({ bob: { age: 29, name: 'Bob!' } }, 'parallel/get/get', () => {
				gun
					.get('parallel/get/get')
					.get('bob')
					.get((data) => {
						data = data.put;
						expect(data.age).to.be(29);
						expect(data.name).to.be('Bob!');
					});
				gun
					.get('parallel/get/get')
					.get('bob')
					.get((data) => {
						data = data.put;
						expect(data.age).to.be(29);
						expect(data.name).to.be('Bob!');
						if (done.c) {
							return;
						}
						done.c = 1;
						doneIfIdle(done, gun);
					});
			});
		});

		it('once on link to nothing @mimiza', (done) => {
			gun.get('oltn').put({ '#': 'this-does-not-exist' });

			gun.get('oltn').once((response) => {
				expect(response).to.not.be.ok();
				doneIfIdle(done, gun);
			});
		});

		it('once on link to nothing deep @mimiza', (done) => {
			gun.get('oltnd').get('deep').put({ '#': 'this-does-not-exist' });

			gun
				.get('oltnd')
				.get('deep')
				.once((response) => {
					expect(response).to.not.be.ok();
					doneIfIdle(done, gun);
				});
		});

		it('get get wire', (done) => {
			const gun = Gun();
			const get = gun.get('shallow/path');
			const path = get.get('one');
			const put = path.put('good');
			put.once((value, field) => {
				expect(value).to.be('good');
				expect(field).to.be('one');
				done();
			});
		});

		it('get get wire shallow', (done) => {
			const gun = Gun();
			const get = gun.get('slightly/shallow/path');
			const path = get.get('one');
			const put = path.put({ you: 'are', here: 1 });
			put.once((value, field) => {
				expect(value.you).to.be('are');
				expect(value.here).to.be(1);
				expect(field).to.be('one');
				done();
			});
		});

		it('get get wire shallow swoop', (done) => {
			const gun = Gun();
			const get = gun.get('slightly/shallow/path/swoop');
			const path = get.get('one').get('two');
			const put = path.put({ oh: 'okay' });
			put.once((value, field) => {
				expect(value.oh).to.be('okay');
				expect(field).to.be('two');
				done();
			});
		});

		it('get get wiring', (done) => {
			const gun = Gun();
			const put = gun
				.get('deep/path')
				.get('one')
				.get('two')
				.get('three')
				.put({ you: 'found', the: 'bottom!' });
			put.once((value, field) => {
				expect(value.you).to.be('found');
				expect(value.the).to.be('bottom!');
				expect(field).to.be('three');
				gun
					.get('deep/path')
					.get('one')
					.get('two')
					.get('three')
					.get('you')
					.put('are')
					.once((value, field) => {
						expect(value).to.be('are');
						expect(field).to.be('you');
						done();
					});
			});
		});

		it('get put get', (done) => {
			gun
				.get('hello/world/implicit')
				.put({ hello: 'Mark' })
				.get('hello')
				.once((value) => {
					expect(value).to.be('Mark');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('get get put', (done) => {
			gun
				.get('hello/world/implicit')
				.get('hello')
				.put('World')
				.once((value) => {
					expect(value).to.be('World');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('get empty put val implicit', (done) => {
			const gun = Gun();
			const get = gun.get('hello/imp/world');
			const put = get.put({ planet: 'the earth' });
			put.once((value) => {
				expect(value.planet).to.be('the earth');
				done();
			});
		});

		it('get empty get put val implicit split', (done) => {
			const gun = Gun();
			const get = gun.get('hello/imp/where');
			const path = get.get('where');
			const put = path.put('the mars');
			put.once((value, field) => {
				expect(field).to.be('where');
				expect(value).to.be('the mars');
				done();
			});
		});

		it('get get empty put val implicit', (done) => {
			gun
				.get('hello/world/implicit')
				.get('earth')
				.put('mars')
				.once((value) => {
					expect(value).to.be('mars');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('implicit put on empty get', (done) => {
			const gun = Gun().get('init/implicit');
			gun.on((value) => {
				expect(value.not).to.be(true);
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
			gun.put({ not: true });
		});

		it('map chain after', (done) => {
			const chain = Gun().get('m/c/a');
			chain.map().on((value, key) => {
				done[key] = value;
				if (done.a && done.b) {
					done();
				}
			});
			chain.put({ a: 1, b: 2 });
		});

		it('map chain map to', (done) => {
			const chain = Gun().get('m/c/m/to');
			const obj = {
				a: { x: 1, y: 2, z: 3 },
				b: { u: 4, v: 5, w: 6 }
			};
			const check = { x: 1, y: 1, z: 1, u: 1, v: 1, w: 1 };
			chain
				.map()
				.map()
				.on((value, key) => {
					check[key] = 0;
					if (Object.values(check).some(Boolean) || done.c) {
						return;
					}
					done.c = 1;
					done();
				});
			setTimeout(() => {
				chain.put(obj);
			}, 110);
		});

		it('map chain map', (done) => {
			const chain = Gun().get('m/c/m');
			const obj = {
				a: { x: 1, y: 2, z: 3 },
				b: { u: 4, v: 5, w: 6 }
			};
			const check = { x: 1, y: 1, z: 1, u: 1, v: 1, w: 1 };
			chain
				.map()
				.map()
				.on((value, key) => {
					check[key] = 0;
					if (Object.values(check).some(Boolean) || done.c) {
						return;
					}
					done.c = 1;
					done();
				});
			chain.put(obj);
		});

		it('map chain map before', (done) => {
			const chain = Gun().get('m/c/m/b');
			const obj = {
				a: { x: 1, y: 2, z: 3 },
				b: { u: 4, v: 5, w: 6 }
			};
			const check = { x: 1, y: 1, z: 1, u: 1, v: 1, w: 1 };
			chain.put(obj);
			chain
				.map()
				.map()
				.on((value, key) => {
					check[key] = 0;
					if (Object.values(check).some(Boolean) || done.c) {
						return;
					}
					done.c = 1;
					done();
				});
		});

		it('init todo', (done) => {
			const gun = Gun();
			const todo = gun.get('init/todo/early');
			todo.get('random1').put('eat chocolate');
			todo.map().on((value, field) => {
				expect(value).to.be('eat chocolate');
				expect(field).to.be('random1');
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
		});

		it('init todo defer', (done) => {
			const gun = Gun();
			const todo = gun.get('init/todo/defer');
			todo.map().on((value, field) => {
				expect(value).to.be('eat chocolate');
				expect(field).to.be('random1');
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
			setTimeout(() => {
				todo.get('random1').put('eat chocolate');
			}, 100);
		});

		it('put map update sub', (done) => {
			const list = gun.get('map/sub');
			list.put({ a: { x: 1 }, b: { y: 1 } });
			const check = {};
			list.map().on((value, key) => {
				check[key] = value;
				if (done.c) {
					return;
				}
				if (check.a && check.b && check.a.w) {
					expect(check.a.x).to.be(1);
					expect(check.b.y).to.be(1);
					expect(check.a.w).to.be(2);
					done.c = 1;
					done();
				}
			});
			list.get('a').get('w').put(2);
		});

		it('put map update sub val', (done) => {
			const list = gun.get('map/sub/val');
			list.put({ a: { x: 1 }, b: { y: 1 } });
			list.get('a').get('w').put(2);
			const check = {};
			list.map().once(
				(value, key) => {
					check[key] = value;
					if (check.a && check.b) {
						expect(check.a.w).to.be(2);
						expect(check.a.x).to.be(1);
						expect(check.b.y).to.be(1);
						done();
					}
				},
				{ wait: 400 }
			);
		});

		it('put map update sub val after to', (done) => {
			const list = gun.get('map/sub/val/after/to');
			const check = {};
			list.map().once((value, key) => {
				check[key] = value;
				if (check.a && check.b) {
					setTimeout(() => {
						expect(check.a.x).to.be(1);
						expect(check.b.y).to.be(1);
						expect(check.a.w).to.be(2);
						expect(done.c).to.not.be.ok();
						done();
						done.c = 1;
					}, 200);
				}
			});
			list.put({ a: { x: 1 }, b: { y: 1 } });
			list.get('a').get('w').put(2);
		});

		it('put map simple after', (done) => {
			const list = gun.get('map/simple/after');
			const check = {};
			list.map().once((value, key) => {
				check[key] = value;
				if (check.a && check.b) {
					setTimeout(() => {
						expect(check.a).to.be(2);
						expect(check.b).to.be(1);
						expect(done.c).to.not.be.ok();
						done();
						done.c = 1;
					}, 200);
				}
			});
			list.put({ a: 1, b: 1 });
			list.get('a').put(2);
		});

		it('put map simple after to', (done) => {
			const list = gun.get('map/simple/after/to');
			const check = {};
			list.map().once((value, key) => {
				check[key] = value;
				if (check.a && check.b) {
					setTimeout(() => {
						expect(check.a).to.be(1);
						expect(check.b).to.be(1);
						expect(done.c).to.not.be.ok();
						done();
						done.c = 1;
					}, 200);
				}
			});
			list.put({ a: 1, b: 1 });
			setTimeout(() => {
				list.get('a').put(2);
			}, 300);
		});

		it('put map before', (done) => {
			const gun = Gun();
			const get = gun.get('map/that/before');
			get.map((value) => {
				if (value === 1) {
					done.a = true;
				}
				if (value === 2) {
					done.b = true;
				}
				if (value === 3) {
					done.c = true;
				}
				if (done.a && done.b && done.c) {
					if (done.done) {
						return;
					}
					done();
					done.done = 1;
				}
			});
			get.put({ a: 1, b: 2, c: 3 });
		});

		it('before map after', (done) => {
			const gun = Gun();
			const chain = gun.get('b/l/a');
			chain.put({ a: { x: 1, y: 1 } });
			const check = {};
			chain
				.map()
				.map()
				.once((value, key) => {
					check[key] = value;
					if (check.x && check.y && check.w && check.u && check.z) {
						expect(check.x).to.be(1);
						expect(check.w).to.be(1);
						expect(check.u).to.be(1);
						expect(check.y).to.be(2);
						expect(check.z).to.be(1);
						done();
					}
				});
			setTimeout(() => {
				chain.put({ b: { w: 1, u: 1, y: 2, z: 1 } });
			}, 150);
		});

		it('before map deep after', (done) => {
			const gun = Gun();
			const chain = gun.get('b/d/l/a');
			chain.put({ a: { x: 1, y: 1 } });
			const check = {};
			chain
				.map()
				.map()
				.once((value, key) => {
					check[key] = value;
					if (check.x && check.y && check.w && check.u) {
						expect(check.x).to.be(1);
						expect(check.y).to.be(1);
						expect(check.w).to.be(1);
						expect(check.u.deep).to.be(true);
						done();
					}
				});
			setTimeout(() => {
				chain.put({ b: { w: 1, u: { deep: true } } });
			}, 150);
		});

		it('get map map map map', (done) => {
			const gun = Gun();
			const chain = gun.get('m/m/m/m');
			chain.put({
				a: {
					b: {
						c: {
							d: 1,
							e: 2,
							f: 3
						}
					}
				},
				u: {
					v: {
						w: {
							d: 1,
							e: 2,
							f: 3
						}
					}
				}
			});
			const check = {};
			chain
				.map()
				.map()
				.map()
				.map()
				.once((value, key) => {
					check[key] = (check[key] || 0) + 1;
					if (check.d === 2 && check.e === 2 && check.f === 2) {
						done();
					}
				});
		});

		it('map get', (done) => {
			const gun = Gun();
			const chain = gun.get('map/path/ing');
			let count = 0;
			chain
				.map()
				.get('x')
				.on((value) => {
					if (++count === 3 && value === 3) {
						done();
					}
				});
			chain.put({ a: { x: 1 }, b: { x: 2 }, c: { x: 3 } });
		});

		it('map get get', (done) => {
			const gun = Gun();
			const chain = gun.get('map/path/path/ing');
			let count = 0;
			chain
				.map()
				.get('x')
				.get('y')
				.on((value) => {
					if (++count === 3 && value === 3) {
						done();
					}
				});
			chain.put({ a: { x: { y: 1 } }, b: { x: { y: 2 } }, c: { x: { y: 3 } } });
		});

		it('gun get get empty val', (done) => {
			// flip flop bug
			done.c = 0;

			const gun = Gun();
			const game = gun.get('game1/players');
			const playerChain = game.get('player1').once((value) => {
				if (!done.c) {
					done.fail = true;
				}
				expect(value).to.not.be(undefined);
				expect(value.x).to.be(0);
				expect(value.y).to.be(0);
				expect(done.fail).to.not.be.ok();
				done();
			});
			setTimeout(() => {
				done.c++;
				expect(done.fail).to.not.be.ok();
				playerChain.put({ x: 0, y: 0 });
			}, 10);
		});

		it('gun get get empty on', (done) => {
			done.c = 0;

			const gun = Gun();
			const game = gun.get('game2/players');
			const playerChain = game.get('player2').on((value) => {
				if (!done.c) {
					done.fail = true;
				}
				expect(done.fail).to.not.be.ok();
				expect(value).to.not.be(undefined);
				// it is okay if ON gets called many times, this protects against that.
				if (done.done || !value.x || !value.y) {
					return;
				}
				expect(value.x).to.be(1);
				expect(value.y).to.be(1);
				done.done = true;
				done();
			});
			setTimeout(() => {
				done.c++;
				expect(done.fail).to.not.be.ok();
				playerChain.put({ x: 1, y: 1 });
			}, 10);
		});

		it('Deep async change should update', (done) => {
			// Issue #167: the listener once missed updates to objects nested three or more layers deep.
			const obj = { 1: { 2: { data: false } } };

			const gun = Gun().get('deep change').put(obj);

			gun
				.get('1')
				.get('2')
				.get('data')
				.on((data) => {
					if (data) {
						done();
					}
				});

			// Synchronous changes always worked, so change the data later.
			setTimeout(() => {
				obj[1][2].data = true;
				gun.put(obj);
			}, 50);
		});

		it('should allow more than 2 items depthwise', (done) => {
			// Issue #186
			const gun = Gun();
			const list = gun.get('linked/list');
			// create a list two layers deep
			list.put({
				depth: 1,
				next: {
					depth: 2
				}
			});

			// append a third item
			list.get('next').put({
				next: {
					depth: 3
				}
			});
			setTimeout(() => {
				// try to read the third item
				list
					.get('next')
					.get('next')
					.once((data) => {
						expect(data.depth).to.be(3);
						done();
					});
			}, 100);
		});

		it('refuses values that are not plain data', (done) => {
			const invalid = { number: NaN, date: new Date(), regex: /regex/i };
			const names = Object.keys(invalid);
			let refused = 0;
			names.forEach((name) => {
				gun.get('put/invalid/' + name).put({ value: invalid[name] }, (ack) => {
					expect(ack.err).to.be.ok();
					if (++refused === names.length) {
						doneIfIdle(done, gun);
					}
				});
			});
		});

		it('refuses a primitive at the root', (done) => {
			gun.put('hello', (ack) => {
				expect(ack.err).to.be.ok();
				done();
			});
		});

		it('put deep get primitive', (done) => {
			gun
				.get('put/deep/primitive')
				.put({ foo: { bar: { lol: true } } })
				.get('foo')
				.get('bar')
				.get('lol')
				.once((value) => {
					expect(value).to.be(true);
					doneIfIdle(done, gun);
				});
		});

		it('put deep get node', (done) => {
			gun
				.get('put/deep/node')
				.put({ foo: { bar: { lol: { ok: true } } } })
				.get('foo')
				.get('bar')
				.get('lol')
				.once((value) => {
					expect(value.ok).to.be(true);
					doneIfIdle(done, gun);
				});
		});

		it('replace a node with null', (done) => {
			const last = gun
				.get('put/node/null')
				.put({ last: { some: 'object' } })
				.get('last');
			last.once((value, field) => {
				expect(field).to.be('last');
				expect(value.some).to.be('object');
				last.put(null);
				last.once((value) => {
					expect(value).to.be(null);
					doneIfIdle(done, gun);
				});
			});
		});

		it('listener sees a node change into a primitive', (done) => {
			const ref = gun.get('put/node/primitive').put({ foo: { bar: 'lol' } });
			ref.get('foo').on((value) => {
				if (!done.replaced) {
					expect(value.bar).to.be('lol');
					done.replaced = true;
					setTimeout(() => {
						ref.put({ foo: 'hi' });
					}, 10);
					return;
				}
				expect(value).to.be('hi');
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			});
		});

		it('put circular deep', (done) => {
			const mark = { age: 23, name: 'Mark Nadal' };
			const timber = { age: 24, name: 'Timber Nadal' };
			const cat = { age: 3, name: 'Hobbes' };
			mark.boss = timber;
			timber.husband = mark;
			mark.pet = cat;
			timber.pet = cat;
			cat.owner = mark;
			cat.master = timber;

			const person = gun.get('circular/mark').put(mark);
			person
				.get('boss')
				.get('pet')
				.get('name')
				.once((name) => {
					expect(name).to.be('Hobbes');
					person
						.get('pet')
						.get('master')
						.once((value) => {
							expect(value.name).to.be('Timber Nadal');
							expect(value.age).to.be(24);
							expect(typeof Gun.valid(value.pet)).to.be('string');
							doneIfIdle(done, gun);
						});
				});
		});

		it('partial update keeps the other fields', (done) => {
			const item = gun
				.get('partial/update')
				.put({ group1: { item1: { a: 1, b: 2 } } })
				.get('group1')
				.get('item1');
			item.put({ status: false });
			setTimeout(() => {
				item.once((data) => {
					expect(data.a).to.be(1);
					expect(data.b).to.be(2);
					expect(data.status).to.be(false);
					doneIfIdle(done, gun);
				});
			}, 100);
		});

		it('deep put writes only links on the parents', (done) => {
			gun.get('parents').get('try').get('this').get('at').get('lvl4').put({ msg: 'hoi' });
			gun.get('parents').once(() => {
				const graph = gun._.graph;
				['parents', 'parents/try', 'parents/try/this', 'parents/try/this/at'].forEach((soul, i) => {
					const field = ['try', 'this', 'at', 'lvl4'][i];
					expect(Object.keys(graph[soul]).sort()).to.eql(['_', field].sort());
					expect(graph[soul][field]).to.eql({ '#': soul + '/' + field });
				});
				expect(graph['parents/try/this/at/lvl4'].msg).to.be('hoi');
				doneIfIdle(done, gun);
			});
		});

		it('todo list: add and remove an item', (done) => {
			const todo = Gun().get('example/todo/data');
			todo.on((value) => {
				if (done.clear) {
					if (done.c || value.random1 !== null) {
						return;
					}
					done.c = 1;
					doneIfIdle(done, todo);
					return;
				}
				expect(value.random1).to.be('groceries');
			});
			setTimeout(() => {
				todo.get('random1').put('groceries');
				setTimeout(() => {
					done.clear = true;
					todo.get('random1').put(null);
				}, 100);
			}, 200);
		});

		it('gun set', (done) => {
			const gun = Gun();
			const person = function (name) {
				return gun.get('person/' + name).put({ name });
			};
			const alice = person('alice');
			const bob = person('bob');
			const carl = person('carl');
			const dave = person('dave');
			const alan = gun.get('users/s').set({ name: 'alan' }); // set with a new object

			dave.get('friends').set(alice);
			dave.get('friends').set(carl);

			const team = gun.get('team/lions').put({ name: 'Lions' });
			team.get('members').set(alice);
			team.get('members').set(bob);
			team.get('members').set(alan); // set with the result of a set
			alice.get('team').put(team);

			const seen = {};
			dave
				.get('friends')
				.map()
				.get('team')
				.get('members')
				.map()
				.once((member) => {
					expect(['alice', 'bob', 'alan']).to.contain(member.name);
					seen[member.name] = true;
					if (seen.alice && seen.bob && seen.alan && !done.c) {
						done.c = 1;
						doneIfIdle(done, gun);
					}
				});
		});

		it('map once sees every message', (done) => {
			const chat = Gun().get('example/chat/data');
			const total = 5;
			for (let i = 1; i <= total; i++) {
				chat.put({ ['random' + i]: { who: 'mark', what: 'message ' + i, when: i } });
			}
			const seen = {};
			setTimeout(() => {
				chat.map().once((msg) => {
					expect(msg.what).to.be('message ' + msg.when);
					seen[msg.when] = true;
					if (Object.keys(seen).length === total && !done.c) {
						done.c = 1;
						doneIfIdle(done, chat);
					}
				});
			}, 100);
		});
	});

	describe('localStorage', () => {
		it('issue #1377: ignores unsolicited wire puts while saving local root and nested puts', (done) => {
			let readSaved;
			const storageKey = 'lS1377_' + String.random(6);
			let gun;
			if (Gun.window && Gun.window.localStorage) {
				Gun.window.localStorage.removeItem(storageKey);
				const prevTesting = Gun.TESTING;
				Gun.TESTING = false;
				try {
					gun = Gun({ file: storageKey, peers: [], radisk: false, localStorage: true });
				} finally {
					Gun.TESTING = prevTesting;
				}
				readSaved = function () {
					return JSON.parse(Gun.window.localStorage.getItem(storageKey) || '{}');
				};
			} else {
				const fs = require('fs');
				const path = require('path');
				const vm = require('vm');
				const store = {};
				const fakeStorage = {
					getItem: function (key) {
						return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
					},
					setItem: function (key, value) {
						store[key] = value;
					},
					removeItem: function (key) {
						delete store[key];
					}
				};
				const fakeWindow = { localStorage: fakeStorage, setTimeout, clearTimeout, console };
				fakeWindow.window = fakeWindow;
				fakeWindow.self = fakeWindow;
				vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../gun.js'), 'utf8'), fakeWindow);
				gun = fakeWindow.Gun({ file: storageKey, peers: [], localStorage: true });
				readSaved = function () {
					return JSON.parse(store[storageKey] || '{}');
				};
			}
			gun.get('myroot').put({ a: 1, nested: { x: 42 } });
			gun._.on('in', {
				'#': 'unsolicited-spam-msg',
				put: { 'spam-soul': { _: { '#': 'spam-soul', '>': { spam: Date.now() } }, spam: 'junk' } }
			});
			let tries = 0;
			(function checkSaved() {
				const saved = readSaved();
				if ((!saved.myroot || !saved['myroot/nested']) && ++tries < 20) {
					setTimeout(checkSaved, 50);
					return;
				}
				try {
					expect(saved.myroot).to.be.ok();
					expect(saved['myroot/nested']).to.be.ok();
					expect(saved['spam-soul']).to.be(undefined);
					done();
				} catch (e) {
					done(e);
				} finally {
					if (Gun.window && Gun.window.localStorage) {
						Gun.window.localStorage.removeItem(storageKey);
					}
				}
			})();
		});
		it('acks a very large value', function (done) {
			// The value does not fit into localStorage; the callback must still run, with or without an error.
			this.timeout(9000);
			Gun()
				.get('lSerr')
				.put({ i: String.random(1024 * 1024 * 6) }, () => {
					if (done.c) {
						return;
					}
					done.c = 1;
					done();
				});
		});
		it('acks many values', function (done) {
			this.timeout(9000);
			const obj = {};
			for (let i = 1; i < 999; i++) {
				obj[i] = String.random(99);
			}
			Gun()
				.get('lSack')
				.put(obj, () => {
					if (done.c) {
						return;
					}
					done.c = 1;
					done();
				});
		});
	});
});
