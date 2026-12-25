// Main GUN test suite: YSON, utilities, internal graph functions and the chain API.
// Run with `mocha test/abc.js` on Node (which also runs rad.js and sea.js) or open test/mocha.html in a browser.
//
// Many tests written for older GUN versions are switched off by a bare `return;` in the middle of a describe block:
// everything below such a line is kept for reference but never registered.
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
			require('../lib/fsrm')('radatatest');
		} catch (e) {}
		if (root.Gun) {
			root.Gun = root.Gun;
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
			indexedDB.deleteDatabase('radatatest').onsuccess = function (e) {
				done();
			};
		});

		describe('YSON', () => {
			it('parse', () => {});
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
				// below is OLD bloat, still available in lib/match.js
			});
			it('plain object', function () {
				expect(Object.plain({})).to.be(true);
				expect(Object.plain({ a: 1 })).to.be(true);
				expect(Object.plain(undefined)).to.be(false);
				expect(Object.plain()).to.be(false);
				expect(Object.plain(undefined)).to.be(false);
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
				if (this.document) {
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
				expect(Object.empty({ a: false }, ['a'])).to.be(true);
				expect(Object.empty({ a: false, b: 1 }, ['a'])).to.be(false);
				expect(Object.empty({ a: false, b: 1 }, ['a'])).to.be(false);
				expect(Object.empty({ a: false, b: 1 }, ['a', 'b'])).to.be(true);
				expect(Object.empty({ a: false, b: 1, c: 3 }, ['a', 'b'])).to.be(false);
				expect(Object.empty({ 1: 1 }, 'danger')).to.be(false);
			});
		});
		describe('Functions', () => {});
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
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', (event, listener) => {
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
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', (event, listener) => {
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
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', function (event, listener) {
					const nextListener = this.to;
					Object.keys(event.it).forEach((soul) => {
						const value = event.it[soul];
						setTimeout(() => {
							const emit = { field: 'where', soul: soul };
							nextListener.next(emit);
						}, 10);
					});
				});
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', function (event, listener) {
					const nextListener = this.to;
					Object.keys(event.node).forEach((soul) => {
						const value = event.node[soul];
						const emit = { field: 'where', soul: soul };
						nextListener.next(emit);
					});
				});
				emitter.on('foo', function (event, listener) {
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
				emitter.on('foo', function (event, listener) {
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
			let i = 0;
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
				step.flow((step) => {
					done();
				});
				setTimeout(() => {
					step({ hello: 'world' });
				}, 100);
			});
			i = 0;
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
				step.next((step) => {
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
			it.skip('is lex', () => {
				expect(Gun.is.lex({ '#': 'soul' })).to.eql({ soul: 'soul' });
				expect(Gun.is.lex({ '.': 'field' })).to.eql({ field: 'field' });
				expect(Gun.is.lex({ '=': 'value' })).to.eql({ value: 'value' });
				expect(Gun.is.lex({ '>': 'state' })).to.eql({ state: 'state' });
				expect(Gun.is.lex({ '#': { '=': 'soul' } })).to.eql({ soul: { '=': 'soul' } });
				expect(Gun.is.lex({ '#': { '=': 'soul' }, '.': [] })).to.be(false);
				expect(Gun.is.lex({ '#': { '=': 'soul' }, asdf: 'oye' })).to.be(false);
				expect(Gun.is.lex()).to.be(false);
				expect(Gun.is.lex('')).to.be(false);
			});
			it.skip('is lex ify', () => {
				expect(Gun.is.lex.ify({ '#': 'soul', '.': 'field', soul: 'foo', field: 'field', state: 0 })).to.eql({
					'#': 'soul',
					'.': 'field',
					'>': 0
				});
			});
		});
	});
	describe('ify', () => {
		console.log('TODO: BUG! Upgrade IFY tests to new internal API!');
		return;

		const gun = Gun();

		it('null', (done) => {
			Gun.ify(null, (err, ctx) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('basic', (done) => {
			const data = { a: false, b: true, c: 0, d: 1, e: '', f: 'g', h: null };
			Gun.ify(
				data,
				(err, ctx) => {
					expect(err).to.not.be.ok();
					expect(ctx.err).to.not.be.ok();
					expect(ctx.root).to.eql(data);
					expect(ctx.root === data).to.not.ok();
					done();
				},
				{ pure: true }
			);
		});

		it('basic soul', (done) => {
			const data = { _: { '#': 'SOUL' }, a: false, b: true, c: 0, d: 1, e: '', f: 'g', h: null };
			Gun.ify(
				data,
				(err, ctx) => {
					expect(err).to.not.be.ok();
					expect(ctx.err).to.not.be.ok();

					expect(ctx.root).to.eql(data);
					expect(ctx.root === data).to.not.be.ok();
					expect(Gun.node.soul(ctx.root) === Gun.node.soul(data));
					done();
				},
				{ pure: true }
			);
		});

		it('arrays', (done) => {
			const data = { before: { path: 'kill' }, one: { two: { lol: 'troll', three: [9, 8, 7, 6, 5] } } };
			Gun.ify(data, (err, ctx) => {
				expect(err).to.be.ok();
				expect((err.err || err).indexOf('one.two.three')).to.not.be(-1);
				done();
			});
		});

		it('undefined', (done) => {
			const data = { z: undefined, x: 'bye' };
			Gun.ify(data, (err, ctx) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('NaN', (done) => {
			const data = { a: NaN, b: 2 };
			Gun.ify(data, (err, ctx) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('Infinity', (done) => {
			// JSON has no Infinity, so it is rejected
			const data = { a: 1, b: Infinity };
			Gun.ify(data, (err, ctx) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('function', (done) => {
			const data = { c: function () {}, d: 'hi' };
			Gun.ify(data, (err, ctx) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('extraneous', (done) => {
			const data = { _: { '#': 'shhh', meta: { yay: 1 } }, sneak: true };
			Gun.ify(data, (err, ctx) => {
				expect(err).to.not.be.ok(); // extraneous metadata needs to be stored, but it can't be used for data.
				done();
			});
		});

		it('document', (done) => {
			const data = { users: { 1: { where: { lat: Math.random(), lng: Math.random(), i: 1 } } } };
			Gun.ify(data, (err, ctx) => {
				let soul;
				expect((soul = Gun.val.link.is(ctx.root.users))).to.be.ok();
				let node = ctx.graph[soul];
				expect((soul = Gun.val.link.is(node[1]))).to.be.ok();
				node = ctx.graph[soul];
				expect((soul = Gun.val.link.is(node.where))).to.be.ok();
				node = ctx.graph[soul];
				expect(node.lat).to.be.ok();
				expect(node.lng).to.be.ok();
				expect(node.i).to.be(1);
				done();
			});
		});

		return; // TODO! Fix GUN to handle this!
		data = {};
		data.sneak = false;
		data.both = { inside: 'meta data' };
		data._ = { '#': 'shhh', data: { yay: 1 }, spin: data.both };
		const test = Gun.ify(data);
		expect(test.err.meta).to.be.ok(); // TODO: Fail: this passes, somehow? Fix ify code!
	});

	describe('Schedule', () => {
		console.log('TODO: BUG! Upgrade SCHEDULE tests to new internal API!');
		return;
		it('one', (done) => {
			Gun.schedule(Gun.time.is(), () => {
				expect(true).to.be(true);
				done();
			});
		});

		it('many', (done) => {
			Gun.schedule(Gun.time.is() + 50, () => {
				done.first = true;
			});
			Gun.schedule(Gun.time.is() + 100, () => {
				done.second = true;
			});
			Gun.schedule(Gun.time.is() + 200, () => {
				done.third = true;
				expect(done.first).to.be(true);
				expect(done.second).to.be(true);
				expect(done.third).to.be(true);
				done();
			});
		});
	});

	describe('Union', () => {
		console.log('TODO: BUG! Upgrade UNION tests to new internal API!');
		return;
		const gun = Gun();

		it('fail', () => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							a: 'cheating'
						}
					},
					a: 0
				}
			};

			expect(gun.__.graph.asdf).to.not.be.ok();
			const ctx = Gun.HAM.graph(gun, prime);
			expect(ctx).to.not.be.ok();
		});
		return;

		it('basic', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							a: Gun.time.is()
						}
					},
					a: 0
				}
			};

			expect(gun.__.graph.asdf).to.not.be.ok();
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.asdf.a).to.be(0);
				done();
			});
		});

		it('disjoint', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							b: Gun.time.is()
						}
					},
					b: 'c'
				}
			};

			expect(gun.__.graph.asdf.a).to.be(0);
			expect(gun.__.graph.asdf.b).to.not.be.ok();
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.asdf.a).to.be(0);
				expect(gun.__.graph.asdf.b).to.be('c');
				done();
			});
		});

		it('mutate', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							b: Gun.time.is()
						}
					},
					b: 'd'
				}
			};

			expect(gun.__.graph.asdf.b).to.be('c');
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.asdf.b).to.be('d');
				done();
			});
		});

		it('disjoint past', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							x: 0 // beginning of time!
						}
					},
					x: 'hi'
				}
			};
			expect(gun.__.graph.asdf.x).to.not.be.ok();
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.asdf.x).to.be('hi');
				done();
			});
		});

		it('past', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							x: Gun.time.is() - 60 * 1000 // above lower boundary, below now or upper boundary.
						}
					},
					x: 'hello'
				}
			};

			expect(gun.__.graph.asdf.x).to.be('hi');
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.asdf.x).to.be('hello');
				done();
			});
		});

		it('future', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							x: Gun.time.is() + 200 // above now or upper boundary, aka future.
						}
					},
					x: 'how are you?'
				}
			};

			expect(gun.__.graph.asdf.x).to.be('hello');
			const now = Gun.time.is();
			const ctx = Gun.union(gun, prime, () => {
				expect(Gun.time.is() - now).to.be.above(100);
				expect(gun.__.graph.asdf.x).to.be('how are you?');
				done();
			});
		});
		const timer = 5000;
		it('disjoint future', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							y: Gun.time.is() + 200 // above now or upper boundary, aka future.
						}
					},
					y: 'goodbye'
				}
			};
			expect(gun.__.graph.asdf.y).to.not.be.ok();
			const now = Gun.time.is();
			const ctx = Gun.union(gun, prime, () => {
				expect(Gun.time.is() - now).to.be.above(100);
				expect(gun.__.graph.asdf.y).to.be('goodbye');
				done();
			});
		});

		it('disjoint future max', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							y: Gun.time.is() + 2, // above now or upper boundary, aka future.
							z: Gun.time.is() + 200 // above now or upper boundary, aka future.
						}
					},
					y: 'bye',
					z: 'who'
				}
			};

			expect(gun.__.graph.asdf.y).to.be('goodbye');
			expect(gun.__.graph.asdf.z).to.not.be.ok();
			const now = Gun.time.is();
			const ctx = Gun.union(gun, prime, () => {
				expect(Gun.time.is() - now).to.be.above(100);
				expect(gun.__.graph.asdf.y).to.be('bye');
				expect(gun.__.graph.asdf.z).to.be('who');
				done();
			});
		});

		it('future max', (done) => {
			const prime = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							w: Gun.time.is() + 2, // above now or upper boundary, aka future.
							x: Gun.time.is() - 60 * 1000, // above now or upper boundary, aka future.
							y: Gun.time.is() + 200, // above now or upper boundary, aka future.
							z: Gun.time.is() + 50 // above now or upper boundary, aka future.
						}
					},
					w: true,
					x: 'nothing',
					y: 'farewell',
					z: 'doctor who'
				}
			};

			expect(gun.__.graph.asdf.w).to.not.be.ok();
			expect(gun.__.graph.asdf.x).to.be('how are you?');
			expect(gun.__.graph.asdf.y).to.be('bye');
			expect(gun.__.graph.asdf.z).to.be('who');
			const now = Gun.time.is();
			const ctx = Gun.union(gun, prime, () => {
				expect(Gun.time.is() - now).to.be.above(100);
				expect(gun.__.graph.asdf.w).to.be(true);
				expect(gun.__.graph.asdf.x).to.be('how are you?');
				expect(gun.__.graph.asdf.y).to.be('farewell');
				expect(gun.__.graph.asdf.z).to.be('doctor who');
				done();
			});
		});

		it('two nodes', (done) => {
			// chat app problem where disk dropped the last data, turns out it was a union problem!
			const state = Gun.time.is();
			const prime = {
				sadf: {
					_: {
						'#': 'sadf',
						'>': {
							1: state
						}
					},
					1: { '#': 'fdsa' }
				},
				fdsa: {
					_: {
						'#': 'fdsa',
						'>': {
							msg: state
						}
					},
					msg: "Let's chat!"
				}
			};

			expect(gun.__.graph.sadf).to.not.be.ok();
			expect(gun.__.graph.fdsa).to.not.be.ok();
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.sadf[1]).to.be.ok();
				expect(gun.__.graph.fdsa.msg).to.be("Let's chat!");
				done();
			});
		});

		it('append third node', (done) => {
			// chat app problem where disk dropped the last data, turns out it was a union problem!
			const state = Gun.time.is();
			const prime = {
				sadf: {
					_: {
						'#': 'sadf',
						'>': {
							2: state
						}
					},
					2: { '#': 'fads' }
				},
				fads: {
					_: {
						'#': 'fads',
						'>': {
							msg: state
						}
					},
					msg: 'hi'
				}
			};

			expect(gun.__.graph.sadf).to.be.ok();
			expect(gun.__.graph.fdsa).to.be.ok();
			const ctx = Gun.union(gun, prime, () => {
				expect(gun.__.graph.sadf[1]).to.be.ok();
				expect(gun.__.graph.sadf[2]).to.be.ok();
				expect(gun.__.graph.fads.msg).to.be('hi');
				done();
			});
		});

		it('ify null', () => {
			const node = Gun.union.ify(null, 'pseudo');
			expect(Gun.node.soul(node)).to.be('pseudo');
		});

		it('ify node', () => {
			const graph = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							x: Gun.time.is(),
							y: Gun.time.is()
						}
					},
					x: 1,
					y: 2
				},
				soul: {
					_: {
						'#': 'soul',
						'~': 1,
						'>': {
							asdf: Gun.time.is()
						}
					},
					asdf: { '#': 'asdf' }
				}
			};
			const node = Gun.union.ify(graph, 'soul');
			expect(Gun.node.soul(node)).to.be('soul');
			expect(node.x).to.be(1);
			expect(node.y).to.be(2);
		});

		it('ify graph', () => {
			const graph = {
				asdf: {
					_: {
						'#': 'asdf',
						'>': {
							a: Gun.time.is() - 2,
							z: Gun.time.is() - 2
						}
					},
					a: 1,
					z: 1
				},
				fdsa: {
					_: {
						'#': 'fdsa',
						'>': {
							b: Gun.time.is() - 1,
							z: Gun.time.is() - 1
						}
					},
					b: 2,
					z: 2
				},
				sadf: {
					_: {
						'#': 'sadf',
						'>': {
							c: Gun.time.is(),
							z: Gun.time.is() - 100
						}
					},
					c: 3,
					z: 3
				},
				soul: {
					_: {
						'#': 'soul',
						'~': 1,
						'>': {
							asdf: Gun.time.is(),
							fdsa: Gun.time.is(),
							sadf: Gun.time.is()
						}
					},
					asdf: { '#': 'asdf' },
					fdsa: { '#': 'fdsa' },
					sadf: { '#': 'sadf' }
				}
			};
			const node = Gun.union.ify(graph, 'soul');
			expect(Gun.node.soul(node)).to.be('soul');
			expect(node.a).to.be(1);
			expect(node.b).to.be(2);
			expect(node.c).to.be(3);
			expect(node.z).to.be(2);
		});
	});

	describe('API', () => {
		const gunOptions = {
			wire: {
				put: function (nodes, callback) {
					callback();
				},
				get: function (key, callback) {
					callback();
				}
			}
		};
		if (Gun.window && location.search) {
		}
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

		it.skip('gun chain separation', (done) => {
			// TODO: enable again
			const gun = Gun();

			const first = gun.put({ hello: 'world' });

			const second = gun.put({ hi: 'earth' });

			first.on((value) => {
				expect(value.hi).to.not.be.ok();
			});

			second.on((value) => {
				expect(value.hello).to.not.be.ok();
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
		});

		describe.skip('timeywimey', () => {
			// TODO: enable again

			it('kitty', (done) => {
				const written = gun.put({ hey: 'kitty' }).key('timeywimey/kitty');

				const listening = gun.get('timeywimey/kitty').on((value) => {
					delete value._;
					expect(value.hey).to.be('kitty');
					expect(value.hi).to.not.be.ok();
					expect(value.hello).to.not.be.ok();
					expect(value.foo).to.not.be.ok();
					if (done.c) {
						return;
					}
					done();
					done.c = 1;
				});
			});

			it('kitty puppy', (done) => {
				const kitty = gun.put({ hey: 'kitty' }).key('timeywimey/kitty/puppy');

				const puppy = gun.put({ hi: 'puppy' }).key('timeywimey/kitty/puppy');

				const merged = gun.get('timeywimey/kitty/puppy').on((value) => {
					expect(value.hey).to.be('kitty');
					expect(value.hi).to.be('puppy');
					if (done.c) {
						return;
					}
					done();
					done.c = 1;
				});
			});

			it('hello', (done) => {
				gun.get('timeywimey/hello').on((value) => {
					expect(value.hello).to.be('world');
					if (done.c) {
						return;
					}
					done();
					done.c = 1;
				});

				gun.put({ hello: 'world' }).key('timeywimey/hello');
			});

			it('hello foo', (done) => {
				gun.get('timeywimey/hello/foo').on((value) => {
					expect(value.hello).to.be('world');
					if (value.foo) {
						expect(value.foo).to.be('bar');
						if (done.c) {
							return;
						}
						done();
						done.c = 1;
					}
				});

				gun.put({ hello: 'world' }).key('timeywimey/hello/foo');

				gun.put({ foo: 'bar' }).key('timeywimey/hello/foo');
			});

			it('all', (done) => {
				gun.put({ hey: 'kitty' }).key('timeywimey/all');

				gun.put({ hi: 'puppy' }).key('timeywimey/all');

				gun.get('timeywimey/all').on((value) => {
					expect(value.hey).to.be('kitty');
					expect(value.hi).to.be('puppy');
					if (value.hello) {
						expect(value.hello).to.be('world');
						done.hello = true;
					}
					if (value.foo) {
						expect(value.foo).to.be('bar');
						if (done.c || !done.hello) {
							return;
						}
						done();
						done.c = 1;
					}
				});

				gun.put({ hello: 'world' }).key('timeywimey/all');

				gun.put({ foo: 'bar' }).key('timeywimey/all');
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
					.put('yay', (ack) => {
						done.a = 1;
						end();
					});
				ref
					.get('foo')
					.get('ah')
					.put(1, (ack) => {
						done.b = 1;
						end();
					});
				function end(ack) {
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
					},
					1000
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
					},
					1000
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
							.on((value, key) => {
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
					},
					1000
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
					},
					1000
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
							.get((context, listener) => {
								const err = context.err;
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
					},
					1000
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
							.get((context, listener) => {
								const err = context.err;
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
					},
					1000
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
							Gun.statedisk(
								{ name: 'Alice Zzxyz' },
								'u/m/m/n/u/soul',
								() => {
									gun.get('u/m/mutate/n/u').put({
										alice: { '#': 'u/m/m/n/u/soul' }
									});
									setTimeout(() => {
										gun.get('umaliceo1').put({
											name: 'Alice Aabca'
										});
										done.last = true;
									}, 10);
								},
								1000
							);
						}, 300);
					},
					1000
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
							Gun.statedisk(
								{ name: 'Alice Zzxyz', age: 34 },
								'u/m/p/m/n/u/soul',
								() => {
									gun.get('u/m/p/mutate/n/u').put({
										alice: { '#': 'u/m/p/m/n/u/soul' }
									});
									setTimeout(() => {
										gun.get('umaliceo2').put({
											name: 'Alice Aabca'
										});
										done.last = true;
									}, 10);
								},
								1000
							);
						}, 300);
					},
					1000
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
								},
								1000
							);
						}, 300);
					},
					1000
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
						console.only(3, '.put z');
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
				.once((data) => {})
				.get((context) => {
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
			const check = {};
			const count = {};
			list.map().on((data, id) => {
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
			/*
				Have we asked for this yet? No.
				Do we have it cached? No.
				Is its parent cached? Yes.
				Reply immediately with that cache for map to process.
			*/

			/*
				chain has a root // all
				an ID // all
				a back // all
				inputs // all
				and outputs // all
				acks // any
				echo // any
				next // any
				cache or map of many ones // only a one can have a cache, only a map can have many, and they must be ones. However any chain might have neither. By default a chain is a many, unless it is designated as a one.

				gun.get('alice').also('bob').path('name').on(cb);
				gun.get('users').map().path('friends').map().on(cb);

				friends is a map, it has an echo
				{name: "alice", friends: []}
					{name: "xavier"}
					{name: "yara"}
					{name: "zack"}
				{name: "bob", friends: []}
					{name: "xavier"}
					{name: "yara"}
					{name: "zack"}
				{name: "carl", friends: []}
					{name: "xavier"}
					{name: "yara"}
					{name: "zack"}
			*/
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
						.get((context, listener) => {
							const err = context.err;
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
						.get((context, listener) => {
							const err = context.err;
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
						.get((context, listener) => {
							const err = context.err;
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
							.get((context, listener) => {
								const err = context.err;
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
				.get((context, listener) => {
					const err = context.err;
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
				.get((context, listener) => {
					const err = context.err;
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
				.get((context, listener) => {
					const err = context.err;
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
					.get((context, listener) => {
						const err = context.err;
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
					gun.get('full').get((context, listener) => {
						const err = context.err;
						const data = context.$._.put || context.put;
						const field = context.get;
						expect(data.hello).to.be('world');
						expect(data.goodbye).to.be('mars');
					});
					gun.get('full').get((context, listener) => {
						const err = context.err;
						const data = context.$._.put || context.put;
						const field = context.get;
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
					gun.get('full/later').get((context, listener) => {
						const err = context.err;
						const data = context.$._.put || context.put;
						const field = context.get;
						expect(data.hello).to.be('world');
						expect(data.goodbye).to.be('mars');
					});
					setTimeout(() => {
						gun.get('full/later').get((context, listener) => {
							const err = context.err;
							const data = context.$._.put || context.put;
							const field = context.get;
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
					.on((data, key) => {
						check.on[data.pub] = true;
					});
			}, 900);

			setTimeout(() => {
				gun
					.get('A')
					.map()
					.map()
					.once((data, key) => {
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

			Gun.statedisk(
				data,
				'level1',
				() => {
					const check = {};
					const log = function () {} || console.log;
					gun.get('level1').on((value, key) => {
						log(1, key, value);
						check[key] = value;
					});
					gun
						.get('level1')
						.map()
						.on((value, key) => {
							log('*', 2, key, value);
							check[key] = value;
						});
					gun
						.get('level1')
						.map()
						.map()
						.on((value, key) => {
							log('*', 3, key, value);
							check[key] = value;
						});
					gun
						.get('level1')
						.map()
						.map()
						.map()
						.on((value, key) => {
							log('*', 4, key, value);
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
					// see test below
					gun
						.get('level1')
						.map()
						.map()
						.map()
						.map()
						.on((value, key) => {
							log('*', 5, key, value);
							check[key] = value;
						});
				},
				1000
			);
		});

		it('many maps with @rogowski last value map', (done) => {
			const gun = Gun();
			const data = {
				levelA2: { levelA3: { levelA4: { levelA5: 'hello' } } },
				levelB2: { levelB3: { levelB4: { levelB5: 'world' } } }
			};

			Gun.statedisk(
				data,
				'level1p',
				() => {
					const check = {};
					const log = function () {} || console.log;
					gun
						.get('level1p')
						.map()
						.map()
						.map()
						.map()
						.on((value, key) => {
							log('level5', key, value);
							check[key] = value;
							check.to =
								check.to ||
								setTimeout(() => {
									expect(check.levelA5).to.be('hello');
									expect(check.levelB5).to.be('world');
									doneIfIdle(done, gun);
								}, 20);
						});
				},
				1000
			);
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
				},
				1000
			);
		});

		it('put on a put', (done) => {
			try {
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

				chainA.on((ack) => {
					bar.put({ c: 3 });
				});
				chainA.put({ b: 2 });
			} catch (e) {
				console.log('!!!!!!!!!!!', e);
			}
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
			// on put, table-scan flag doesn't get set, but is needed for initial!??
			list.set({ name: 'alice', age: 27 });
			list.set({ name: 'bob', age: 27 });
			list.set({ name: 'carl', age: 29 });
			list.set({ name: 'dave', age: 25 });
		});

		it('once map function once', (done) => {
			const gun = Gun();
			const soul = 'o/mf/o';
			let undef;
			const app = gun.get(soul);
			const list = app.get('list');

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
			let undef;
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
			list.map((value, id) => {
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
			try {
				require('fs').unlinkSync('bdata');
			} catch (e) {}
			try {
				require('fs').unlinkSync('ddata');
			} catch (e) {}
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
			chainD.map().on((value, field) => {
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
				.once((value, key) => {
					expect(value).to.be(undefined);
					done.fbb = true;
				});

			gun.get('nv/totesnothing').once((value, key) => {
				expect(value).to.be(undefined);
				done.t = true;
			});

			gun
				.get('nv/bz')
				.get('lul')
				.once((value, key) => {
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

			gun.get('ds/safe').once((data) => {
				expect(gun.back(-1)._.graph['ds/safe'].b).to.not.be.ok();
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			});
		});

		it('If chain cannot be called, ack', (done) => {
			Gun.statedisk(
				{ wat: 1, a: true },
				'nl/app',
				() => {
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
							.get((context) => {
								context = (context.$$ || context.$)._.put;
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
				},
				1000
			);
		});

		it('Chain on known nested object should ack', (done) => {
			Gun.statedisk(
				{ bar: { wat: 1 } },
				'nl/app',
				() => {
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
				},
				1000
			);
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
			let count = 0;
			gun
				.get('users/mm')
				.map()
				.map()
				.get('who')
				.get('said')
				.map()
				.on((msg) => {
					if (check[msg.num]) {
					}
					delete check[msg.num];
					count++;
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
			// TODO: It would be nice if we could change these numbers for different platforms/versions of javascript interpreters so we can squeeze as much out of them.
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
				// TODO: NOTE: BUG? using setInterval caused poor CPU scheduling that did fail this test, it is possible actual apps might use that approach even tho for now they should use this adjusted version, so maybe we need to review a test in future for that?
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
				many = setTimeout(writeNext, 1); // see above NOTE, increasing total runs to compensate.
			}, 1);
		});

		it('Check put callback', (done) => {
			const gun = Gun();

			gun
				.get('c/p/c')
				.get('a')
				.put('lol', (ack) => {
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

			gun.get('m/s/key').on((data, key) => {
				check['a' + data.property] = 1;
			});

			gun.get('m/s/key').on((data, key) => {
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
				.put({ what: 'hello world!', when: Gun.state() }, (ack) => {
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
				.set(msg, (ack) => {});
			gun
				.get('s/r/who')
				.get('said')
				.set(ref, (ack) => {});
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
			const node = app.get('watcher/1').put({ stats: { num: 3 }, name: 'trex' });
			let callCount = 0;

			app
				.get('watcher/1')
				.get('stats')
				.on((value, key) => {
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
			// Reported by @yokowasis.
			const gun = Gun();

			for (i = 0; i <= 100; i++) {
				gun
					.get('something')
					.get('level1')
					.put({
						[i]: i
					});
			}

			for (i = 0; i <= 100; i++) {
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
						.once((value) => {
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

			gunA.get('some path A').map((value, key) => {
				check.A = value;
			});
			gunB.get('some path B').map((value, key) => {
				check.B = value;
			});
			gunC.get('some path C').map((value, key) => {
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
			console.log('WORKS IN BROWSER, NOT SURE WHY NODEJS CONFUSED, CHECK LATER');
			done();
			return;
			const alice = Gun({ localStorage: false, file: false, rad: false, radisk: false });
			const bob = Gun({ localStorage: false, file: false, rad: false, radisk: false });
			const carl = Gun({ localStorage: false, file: false, rad: false, radisk: false });

			const adam = alice.back('opt.mesh');
			const aliceSay = adam.say;

			const bobMesh = bob.back('opt.mesh');
			const bobSay = bobMesh.say;

			const carlMesh = carl.back('opt.mesh');
			const carlSay = carlMesh.say;

			adam.say = function (raw, peer) {
				console.only(2, 'adam says:', raw);
				console.only(1, '...');
				bobMesh.hear((raw.length && raw) || JSON.stringify(raw), {});
				aliceSay(raw, peer);
			};
			bobMesh.say = function (raw, peer) {
				console.only(7, 'bob the relay is like YO', raw);
				adam.hear((raw.length && raw) || JSON.stringify(raw), {});
				carlMesh.hear((raw.length && raw) || JSON.stringify(raw), {});
				bobSay(raw, peer);
			};
			carlMesh.say = function (raw, peer) {
				console.only(4, 'carl speaks out:', raw);
				console.only(3, '...');
				bobMesh.hear((raw.length && raw) || JSON.stringify(raw), {});
				carlSay(raw, peer);
			};

			carl.on('put', async function (msg) {
				this.to.next(msg);

				const putData = msg.put;

				setTimeout(() => {
					carl.on('out', { '@': msg['#'] + '', ok: { BANANA: 9 } });
				}, 10);
			});

			alice.on('get', (msg) => {
				setTimeout(() => {
					Gun.on.get.ack(msg);
				}, 9);
			});

			setTimeout(async () => {
				const pair = await SEA.pair();
				const user = alice.user();
				setTimeout(() => {
					let count = 0;
					alice.get('test').put(
						{ a: 1, b: 2, c: 3 },
						(ack) => {
							if (ack.ok.BANANA && ++count === count) {
								done();
							}
						},
						{ acks: 99 }
					);
				}, 10);
			}, 100);
		});

		it('get any any none', (done) => {
			gun.get('full/none').get((context, listener) => {
				const err = context.err;
				const data = context.put;
				const field = context.get;
				expect(data).to.be(undefined);
			});
			gun.get('full/none').get((context, listener) => {
				const err = context.err;
				const data = context.put;
				const field = context.get;
				expect(data).to.be(undefined);
				if (done.c) {
					return;
				}
				done.c = 1;
				doneIfIdle(done, gun);
			});
		});

		it('get any any none later', (done) => {
			gun.get('full/none/later').get((context, listener) => {
				const err = context.err;
				const data = context.put;
				const field = context.get;
				expect(data).to.be(undefined);
			});
			setTimeout(() => {
				gun.get('full/none/later').get((context, listener) => {
					const err = context.err;
					const data = context.put;
					const field = context.get;
					expect(data).to.be(undefined);
					doneIfIdle(done, gun);
				});
			}, 400);
		});

		it('get get any parallel', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!' } },
				'parallel/get/get',
				() => {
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
				},
				1000
			);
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

		return;

		it('get get any parallel later', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!' } },
				'parallel/get/get/later',
				() => {
					gun
						.get('parallel/get/get/later')
						.path('bob')
						.any((err, data, field, context, listener) => {
							expect(data.age).to.be(29);
							expect(data.name).to.be('Bob!');
						});
					setTimeout(() => {
						gun
							.get('parallel/get/get/later')
							.path('bob')
							.any((err, data, field, context, listener) => {
								expect(data.age).to.be(29);
								expect(data.name).to.be('Bob!');
								done();
							});
					}, 400);
				},
				1000
			);
		});

		it('get get any none', (done) => {
			Gun.statedisk(
				{ alice: { age: 31, name: 'alice' } },
				'get/get/none',
				() => {
					let count = 0;
					let isSecond = 0;
					gun
						.get('get/get/none')
						.path('bob')
						.any((err, data, field, context, listener) => {
							count++;
							isSecond = 0;
							expect(data).to.be(undefined);
						});
					isSecond = 1;
					gun
						.get('get/get/none')
						.path('bob')
						.any((err, data, field, context, listener) => {
							count++;
							// TODO: unresolved whether this second reply should be counted separately.
							expect(data).to.be(undefined);
							if (count === 2) {
								// We want 2 replies for each `any`, once from LS replying with the soul (but not the field), and once from WSP replying that the soul couldn't be found.
								// The above may be outdated: localStorage alone may handle this now, without WSP.
								done();
							}
						});
				},
				1000
			);
		});

		it('get get any none later', (done) => {
			Gun.statedisk(
				{ alice: { age: 31, name: 'alice' } },
				'get/get/none/later',
				() => {
					let count = 0;
					gun
						.get('get/get/none/later')
						.path('bob')
						.any((err, data, field, context, listener) => {
							count++;
							expect(data).to.be(undefined);
						});
					setTimeout(() => {
						gun
							.get('get/get/none/later')
							.path('bob')
							.any((err, data, field, context, listener) => {
								count++;
								expect(data).to.be(undefined);
								// Active listeners cached waiting for data may already have received several "not found" replies, so this can be answered
								// immediately from the cache. It will still be called again if data arrives later.
								done();
							});
					}, 400);
				},
				1000
			);
		});

		it('get get primitive get any', (done) => {
			Gun.statedisk(
				{ bob: 'is awesome' },
				'get/get/prim',
				() => {
					gun
						.get('get/get/prim')
						.path('bob')
						.path('age')
						.any((err, data, field, context, listener) => {
							expect(data).to.be(undefined);
						});
					gun
						.get('get/get/prim')
						.path('bob')
						.path('age')
						.any((err, data, field, context, listener) => {
							expect(data).to.be(undefined);
							done();
						});
				},
				1000
			);
		});

		it('get put any', (done) => {
			Gun.statedisk(
				{ here: 'we go' },
				'get/put/any',
				() => {
					gun
						.get('get/put/any')
						.put({})
						.any((err, data, field, context, listener) => {
							done();
						});
				},
				1000
			);
		});
		return;
		it('get any, get put any', (done) => {
			Gun.statedisk(
				{ here: 'we go' },
				'get/any/get/put/any',
				() => {
					gun.get('get/any/get/put/any').any((err, data, field, context, listener) => {
						// it is okay for `any` to get called multiple times.
						if (done.first) {
							return;
						}
						expect(data.here).to.be('we go');
						if (done.first) {
							expect(data.yes).to.be('please');
						}
						done.first = 1;
					});
					setTimeout(() => {
						gun
							.get('get/any/get/put/any')
							.put({ yes: 'please' })
							.any((err, data, field, context, listener) => {
								// it is okay for `any` to get called multiple times.
								if (done.second) {
									return;
								}
								expect(data.here).to.be('we go');
								expect(data.yes).to.be('please');
								done();
								done.second = 1;
							});
					}, 400);
				},
				1000
			);
		});

		it('mutate pointer to primitive deep on', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'change/pointer',
				() => {
					gun
						.get('change/pointer')
						.path('bob')
						.path('pet')
						.any((err, data, field, context, listener) => {
							if (done.c) {
								expect(data).to.be(undefined);
								return;
							}
							expect(data.name).to.be('Fluffy');
							expect(data.species).to.be('kitty');
							done.c = 1;
						});
					setTimeout(() => {
						gun.get('change/pointer').put({
							bob: null
						});
						setTimeout(() => {
							gun.get('change/pointer').put({
								bob: 'hello!'
							});
						}, 400);
					}, 400);
					gun.get('change/pointer').any((err, data) => {
						if (done.e >= 2 && data.bob) {
							expect(data.bob).to.be('hello!');
							done();
							return;
						}
						if (done.e >= 1) {
							expect(data.bob).to.be(null);
							done.e = 2;
							return;
						}
						expect(Gun.val.link.is(data.bob)).to.be.ok();
						done.e = 1;
					});
				},
				1000
			);
		});

		it('get only soul', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'only/soul',
				() => {
					gun.get('only/soul').any(
						(err, data) => {
							expect(Gun.obj.empty(data, '_')).to.be.ok();
							done();
						},
						{ '.': null }
					);
				},
				1000
			);
		});

		it('get path only soul', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'only/p/soul',
				() => {
					gun
						.get('only/p/soul')
						.path('bob')
						.any(
							(err, data) => {
								expect(Gun.val.link.is(data)).to.be.ok();
								done();
							},
							{ '.': null }
						);
				},
				1000
			);
		});

		it('mutate pointer to self', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'change/pointer/point',
				() => {
					gun
						.get('change/pointer/point')
						.path('bob')
						.any((err, data) => {
							if (done.c) {
								expect(data.age).to.be(30);
								expect(data.name).to.be('Bob!');
								expect(Gun.val.link.is(data.pet)).to.be.ok();
								expect(done.c).to.be(1);
								done();
								done.c = 2;
								return;
							}
							expect(data.age).to.be(29);
							expect(data.name).to.be('Bob!');
							expect(Gun.val.link.is(data.pet)).to.be.ok();
							done.c = 1;
						});
					setTimeout(() => {
						gun.get('change/pointer/point').path('bob').put({ age: 30 });
					}, 400);
				},
				1000
			);
		});
		it('mutate pointer to self deep', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'change/pointer/point/deep',
				() => {
					gun
						.get('change/pointer/point/deep')
						.path('bob')
						.any((err, data) => {
							if (done.c) {
								expect(data.age).to.be(30);
								expect(data.name).to.be('Bob!');
								expect(Gun.val.link.is(data.pet)).to.be.ok();
								done();
								return;
							}
							expect(data.age).to.be(29);
							expect(data.name).to.be('Bob!');
							expect(Gun.val.link.is(data.pet)).to.be.ok();
							done.c = 1;
						});
					setTimeout(() => {
						gun.get('change/pointer/point/deep').path('bob').path('age').put(30);
					}, 400);
				},
				1000
			);
		});

		it('mutate pointer to primitive after any', (done) => {
			Gun.statedisk(
				{ bob: { _: { '#': 'asdffdsa' }, age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'change/pointer/to/prime',
				() => {
					const bob = gun.get('asdffdsa').any((err, data) => {});
					gun
						.get('change/pointer/to/prime')
						.path('bob')
						.any((err, data, field, context) => {
							if (!Gun.obj.is(data)) {
								expect(data).to.be(3);
								if (done.c) {
									return;
								}
								done();
								done.c = 1;
								return;
							}
							expect(data.age).to.be(29);
							expect(data.name).to.be('Bob!');
							expect(Gun.val.link.is(data.pet)).to.be.ok();
						});
					setTimeout(() => {
						gun.get('change/pointer/to/prime').path('bob').put(3);
						setTimeout(() => {
							bob.put({ age: 30 });
						}, 100);
					}, 400);
				},
				1000
			);
		});

		it('mutate pointer to primitive after any deep', (done) => {
			Gun.statedisk(
				{ bob: { age: 29, name: 'Bob!', pet: { _: { '#': 'sadffads' }, name: 'Fluffy', species: 'kitty' } } },
				'change/pointer/to/prime/deep',
				() => {
					const chain = gun.get('sadffads').any((err, data) => {});
					gun
						.get('change/pointer/to/prime/deep')
						.path('bob')
						.path('pet')
						.any((err, data) => {
							if (!Gun.obj.is(data)) {
								expect(data).to.be(undefined);
								if (done.c) {
									return;
								}
								done();
								done.c = 1;
								return;
							}
							expect(data.species).to.be('kitty');
							expect(data.name).to.be('Fluffy');
						});
					setTimeout(() => {
						gun.get('change/pointer/to/prime/deep').path('bob').put(3);
						setTimeout(() => {
							chain.put({ laser_eyes: true });
						}, 100);
					}, 400);
				},
				1000
			);
		});
		return;
		it.only('mutate pointer to another pointer after any', (done) => {
			Gun.statedisk(
				{ bob: { _: { '#': 'dafssfad' }, age: 29, name: 'Bob!', pet: { name: 'Fluffy', species: 'kitty' } } },
				'change/pointer/to/pointer',
				() => {
					const bob = gun.get('dafssfad').any((err, data) => {
						console.log('***', data);
					});
					console.debug.i = 1;
					console.log('--------------------');
					gun
						.get('change/pointer/to/pointer')
						.path('bob')
						.any((err, data) => {
							console.log('*********', data);
							return;
							if (done.soul && done.soul !== Gun.node.soul(data)) {
								expect(Gun.node.soul(data)).to.be('fsdaadsf');
								expect(data.cat).to.be(true);
								expect(data.age).to.not.be.ok();
								expect(data.name).to.not.be.ok();
								expect(data.pet).to.not.be.ok();
								if (done.c) {
									return;
								}
								done();
								done.c = 1;
								return;
							}
							expect((done.soul = Gun.node.soul(data))).to.be('dafssfad');
							expect(data.age).to.be(29);
							expect(data.name).to.be('Bob!');
							expect(Gun.val.link.is(data.pet)).to.be.ok();
						});
					return;
					setTimeout(() => {
						gun
							.get('change/pointer/to/pointer')
							.path('bob')
							.put(Gun.node.ify({ cat: true }, 'fsdaadsf'));
						setTimeout(() => {
							bob.put({ age: 30 });
						}, 100);
					}, 400);
				},
				1000
			);
		});
		return;
		it.only('deep freeze put', (done) => {
			gun.get('deep/freeze').put({
				bob: {
					age: 29,
					name: 'Bob!',
					pet: {
						name: 'Fluffy',
						species: 'kitty'
					}
				}
			});
			gun
				.get('deep/freeze')
				.path('bob')
				.path('pet')
				.any((err, data) => {
					console.log('********************', data);
					expect(data.name).to.be('Fluffy');
					expect(data.species).to.be('kitty');
					setTimeout(() => {
						done();
					}, 100);
				});
		});

		it('deep freezing put', (done) => {
			gun.get('deep/freeze/ing').put({
				bob: {
					age: 29,
					name: 'Bob!',
					pet: {
						name: 'Fluffy',
						species: 'kitty'
					}
				}
			});
			gun
				.get('deep/freeze/ing')
				.path('bob')
				.path('pet')
				.any((err, data) => {
					if (done.c) {
						expect(data).to.be(undefined);
						return;
					}
					expect(data.name).to.be('Fluffy');
					expect(data.species).to.be('kitty');
					done.c = 1;
				});
			gun.get('deep/freeze/ing').put({ bob: 'lol' });
			gun
				.get('deep/freeze/ing')
				.path('bob')
				.path('pet')
				.any((err, data) => {
					expect(data).to.be(undefined);
					done();
				});
		});
		return;
		it('put put put put', () => {
			const gun = Gun();
			const get = gun.get('put/put/put/put');
			get.put({});
			get.put({
				all: {
					the: {
						way: 'down'
					}
				}
			});
			get.put({ foo: 'bar' });
			get.any((err, data) => {
				expect(Gun.val.link.is(data.all)).to.be.ok();
				expect(data.foo).to.be('bar');
			});
		});

		it('perf put', (done) => {
			const gun = Gun();
			const hey = gun.get('heylo');
			hey.put({ hello: 'world' });
			hey.any((err, data) => {
				expect(data.hello).to.be('world');
				done();
			});
		});

		it('put', (done) => {
			gun.put('hello', (err, ok) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('put NaN', (done) => {
			gun.put({ num: NaN }, (err, ok) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('put date', (done) => {
			gun.put({ date: new Date() }, (err, ok) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('put regex', (done) => {
			gun.put({ reg: /regex/i }, (err, ok) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('put node', (done) => {
			gun.put({ hello: 'world' }, (err, ok) => {
				expect(err).to.not.be.ok();
				done();
			});
		});

		it('put node then value', (done) => {
			const ref = gun.put({ hello: 'world' });
			ref.put('hello', (err, ok) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('put node then put', (done) => {
			gun.put({ hello: 'world' }).put({ goodbye: 'world' }, (err, ok) => {
				expect(err).to.not.be.ok();
				done();
			});
		});

		it('put node with soul get soul', (done) => {
			gun.put({ _: { '#': 'foo' }, hello: 'world' }).get({ '#': 'foo' }, (err, node) => {
				expect(err).to.not.be.ok();
				expect(Gun.node.soul(node)).to.be('foo');
				expect(node.hello).to.be('world');
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
		});

		it('put node with soul get soul tweak', (done) => {
			Gun().put({ _: { '#': 'foo' }, hello: 'world' });
			setTimeout(() => {
				const gun = Gun();
				gun.put({ _: { '#': 'foo' }, boo: 'bear' }).get({ '#': 'foo' }, (err, node) => {
					if (done.c >= 1) {
						return;
					}
					expect(Gun.node.soul(node)).to.be('foo');
					expect(err).to.not.be.ok();
					expect(node.boo).to.be('bear');
					done();
					done.c = 2;
				});
			}, 100);
		});

		it('put node key get', (done) => {
			gun
				.put({ hello: 'key' })
				.key('yes/key', (err, ok) => {
					expect(err).to.not.be.ok();
					done.w = 1;
					if (done.c) {
						return;
					}
					if (done.r) {
						done();
						done.c = 1;
					}
				})
				.get('yes/key', (err, node) => {
					expect(err).to.not.be.ok();
					expect(Gun.node.soul(node)).to.be('yes/key');
					expect(node.hello).to.be('key');
					done.r = 1;
					if (done.c) {
						return;
					}
					if (done.w) {
						done();
						done.c = 1;
					}
				});
		});

		it('put node key gun get', (done) => {
			gun.put({ hello: 'a key' }).key('yes/a/key', (err, ok) => {
				expect(err).to.not.be.ok();
			});
			gun.get('yes/a/key', (err, node) => {
				expect(err).to.not.be.ok();
				expect(node.hello).to.be('a key');
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
		});

		it('gun key', () => {
			// Revisit this behavior?
			try {
				gun.key('fail/key');
			} catch (err) {
				expect(err).to.be.ok();
			}
		});

		it('get key no override', (done) => {
			const gun = Gun();
			gun
				.put({ cream: 'pie' })
				.key('cream/pie')
				.get('cream/pie', (err, node) => {
					expect(Gun.node.soul(node)).to.be('cream/pie');
					if (done.c) {
						return;
					}
					if (node.cream && node.pie) {
						expect(node.cream).to.be('pie');
						expect(node.pie).to.be('cream');
						done();
						done.c = 1;
					}
					return;
					if (done.c >= 2) {
						return;
					}
					if (done.c) {
						done();
						done.c = 2;
						return;
					}
					done.c = 1;
				});
			gun.get('cream/pie').key('pie/cream');
			gun.get('pie/cream').put({ pie: 'cream' });
		});

		it('get key', (done) => {
			gun
				.get('yes/key', (err, node) => {
					expect(err).to.not.be.ok();
					expect(node.hello).to.be('key');
				})
				.key('hello/key', (err, ok) => {
					expect(err).to.not.be.ok();
					done.key = true;
					if (!done.c && done.yes) {
						done();
						done.c = 1;
					}
				})
				.key('yes/hello', (err, ok) => {
					expect(err).to.not.be.ok();
					done.yes = true;
					if (!done.c && done.key) {
						done();
						done.c = 1;
					}
				});
		});

		it('get key null', (done) => {
			gun.get('yes/key').key('', (err, ok) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('key node has no key relations', (done) => {
			const gun = Gun();
			gun.put({ hello: 'world' }).key('hello/earth');
			gun.put({ continent: 'africa' }).key('hello/earth');
			gun.put({ place: 'asia' }).key('hello/earth');
			gun.put({ north: 'america' }).key('hello/galaxy');
			gun.put({ south: 'pole' }).key('hello/galaxy');
			gun.get('hello/earth').key('hello/galaxy', (err, ok) => {
				expect(err).to.not.be.ok();
			});
			// TODO: is this correct?
			const node = gun.back(-1)._.graph['hello/earth'] || {};
			expect(node['hello/galaxy']).to.not.be.ok();
			gun.get('hello/earth', (err, pseudo) => {
				expect(pseudo.hello).to.be('world');
				expect(pseudo.continent).to.be('africa');
				expect(pseudo.place).to.be('asia');
				expect(pseudo.north).to.not.be.ok();
			});
			// TODO: is this correct?
			const galaxy = gun.back(-1)._.graph['hello/galaxy'] || {};
			expect(galaxy['hello/earth']).to.not.be.ok();
			gun.get('hello/galaxy', (err, pseudo) => {
				if (done.c || !pseudo.hello || !pseudo.south || !pseudo.place || !pseudo.continent || !pseudo.north) {
					return;
				}
				expect(pseudo.hello).to.be('world');
				expect(pseudo.south).to.be('pole');
				expect(pseudo.place).to.be('asia');
				expect(pseudo.continent).to.be('africa');
				expect(pseudo.north).to.be('america');
				expect(pseudo['hello/earth']).to.not.be.ok();
				expect(pseudo['#hello/earth#']).to.not.be.ok();
				done();
				done.c = 1;
			});
		});

		// Collects the souls that a key node points to, following nested key nodes.
		function collectSouls(gun, keyNode, souls) {
			// TODO: WARNING! The key implementation has changed significantly and these tests are partly hardcoded to the old one.
			souls = souls || [];
			keyNode = Gun.obj.copy(keyNode);
			delete keyNode._;
			expect(Gun.obj.empty(keyNode, '##')).to.be.ok();
			keyNode = gun.back(-1)._.graph[Gun.val.link.is(keyNode['##'])];
			Gun.node.is(keyNode, (node, soul) => {
				const linkedNode = gun.back(-1)._.graph[soul];
				if (Gun.obj.has(linkedNode, '##')) {
					collectSouls(gun, linkedNode, souls);
					return;
				}
				souls.push(soul);
			});
			return souls;
		}

		it('get node put node merge', (done) => {
			gun
				.get('hello/key', (err, node) => {
					if (done.soul) {
						return;
					}
					expect(err).to.not.be.ok();
					expect(node.hello).to.be('key');
					done.soul = Gun.node.soul(node);
				})
				.put({ hi: 'you' }, (err, ok) => {
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph[done.soul];
					expect(keynode.hi).to.not.be.ok();
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
					const node = gun.back(-1)._.graph[soul];
					expect(node.hello).to.be('key');
					expect(node.hi).to.be('you');
				})
				.on((node) => {
					if (done.c) {
						return;
					}
					// TODO: the soul no longer equals done.soul here; unresolved whether that change was intended.
					expect(node.hi).to.be('you');
					expect(node.hello).to.be('key');
					done();
					done.c = 1;
				});
		});

		it('get null put node never', (done) => {
			// TODO: GET returns nothing, and then doing a PUT?
			gun
				.get(null, (err, ok) => {
					expect(err).to.be.ok();
					done.err = true;
				})
				.put({ hi: 'you' }, (err, ok) => {
					done.flag = true;
				});
			setTimeout(() => {
				expect(done.err).to.be.ok();
				expect(done.flag).to.not.be.ok();
				done();
			}, 500);
		});

		it('get key no data put', (done) => {
			const gun = Gun({ init: true });
			gun
				.get('this/key/definitely/does/not/exist', (err, data) => {
					done.gcb = true;
					done.err = err;
					expect(err).to.not.be.ok();
					expect(data).to.not.be.ok();
				})
				.put({ testing: 'stuff' }, (err, ok) => {
					done.flag = true;
				});
			setTimeout(() => {
				expect(done.gcb).to.be.ok();
				expect(done.err).to.not.be.ok();
				expect(done.flag).to.not.be.ok();
				done();
			}, 500);
		});

		it('get node put node merge conflict', (done) => {
			gun
				.get('hello/key', (err, node) => {
					if (done.soul) {
						return;
					}
					expect(err).to.not.be.ok();
					expect(node.hello).to.be('key');
					expect(node.hi).to.be('you');
					done.soul = Gun.node.soul(node);
				})
				.put({ hi: 'overwritten' }, (err, ok) => {
					if (done.c) {
						return;
					}
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph[done.soul];
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
					const node = gun.back(-1)._.graph[soul];
					expect(node.hello).to.be('key');
					expect(node.hi).to.be('overwritten');
					done.w = 1;
					if (done.r) {
						done();
						done.c = 1;
					}
				})
				.on((node) => {
					if (done.c) {
						return;
					}
					// Open question: since put has changed chains, do we keep the pseudomerge key context?
					expect(node.hello).to.be('key');
					expect(node.hi).to.be('overwritten');
					done.r = 1;
					if (done.w) {
						done();
						done.c = 1;
					}
				});
		});

		it('get key path put', (done) => {
			const gun = Gun().put({ foo: 'lol', extra: 'yes' }).key('key/path/put');
			const data = gun.get('key/path/put');
			data.path('foo').put('epic');
			data.once((value, field) => {
				expect(value.foo).to.be('epic');
				expect(Gun.node.soul(value)).to.be('key/path/put');
				done();
			});
		});

		it('put node path', (done) => {
			const gun = Gun();
			gun.put({ hello: 'world' }).path('hello', (err, value, field) => {
				// it is okay for path's callback to be called multiple times.
				if (done.end) {
					return;
				}
				expect(err).to.not.be.ok();
				expect(field).to.be('hello');
				expect(value).to.be('world');
				done();
				done.end = true;
			});
		});

		it('put node path path', (done) => {
			const gun = Gun();
			const chain = gun
				.put({ hello: { little: 'world' } })
				.path('hello')
				.path('little', (err, value, field, context) => {
					// it is okay for path's callback to be called multiple times.
					if (done.end) {
						return;
					}
					expect(err).to.not.be.ok();
					expect(field).to.be('little');
					expect(value).to.be('world');
					done();
					done.end = true;
				});
		});

		it('put node path rel', (done) => {
			gun.put({ foo: { bar: 'lol' } }).path('foo', (err, value, field) => {
				// it is okay for path's callback to be called multiple times.
				if (done.end) {
					return;
				}
				expect(err).to.not.be.ok();
				expect(field).to.be('foo');
				expect(value.bar).to.be('lol');
				done();
				done.end = true;
			});
		});

		it('get node path', (done) => {
			gun.get('hello/key').path('hi', (err, value, field) => {
				// it is okay for path's callback to be called multiple times.
				if (done.end) {
					return;
				}
				expect(err).to.not.be.ok();
				expect(field).to.be('hi');
				expect(value).to.be('overwritten');
				done();
				done.end = true;
			});
		});

		it('put node get field', (done) => {
			// future feature.
			const gun = Gun();
			gun.put({ _: { '#': 'soul/field' }, hi: 'lol', foo: 'bar' });
			gun.get({ '#': 'soul/field', '.': 'hi' }, (err, value) => {
				// TODO: revise the API? `value.hi` was once expected to be 'lol' here.
				expect(value).to.be('lol');
				done();
			});
		});

		it('get node path put value', (done) => {
			gun
				.get('hello/key', (err, node) => {
					expect(err).to.not.be.ok();
					if (done.soul) {
						return;
					}
					expect(node.hi).to.be('overwritten');
					done.soul = Gun.node.soul(node);
				})
				.path('hi')
				.put('again', (err, ok) => {
					if (done.c) {
						return;
					}
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph[done.soul];
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
					const node = gun.back(-1)._.graph[(done.sub = soul)];
					expect(node.hello).to.be('key');
					expect(node.hi).to.be('again');
					done.w = 1;
					if (done.r) {
						done();
						done.c = 1;
					}
				})
				.on((value, field) => {
					if (done.c) {
						return;
					}
					expect(value).to.be('again');
					expect(field).to.be('hi');
					done.r = 1;
					if (done.w) {
						done();
						done.c = 1;
					}
				});
		});

		it('get node path put object', (done) => {
			const pathChain = gun
				.get('hello/key', (err, node) => {
					if (done.soul) {
						return;
					}
					expect(err).to.not.be.ok();
					expect(node.hi).to.be('again');
					expect(node.hello).to.be('key');
					done.soul = Gun.node.soul(node);
				})
				.path('hi')
				.put({ yay: 'value' }, (err, ok) => {
					if (done.c) {
						return;
					}
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph[done.soul];
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
					const root = gun.back(-1)._.graph[soul];
					expect(root.hello).to.be('key');
					expect(root.yay).to.not.be.ok();
					expect(Gun.val.link.is(root.hi)).to.be.ok();
					expect(Gun.val.link.is(root.hi)).to.not.be(soul);
					const node = gun.back(-1)._.graph[Gun.val.link.is(root.hi)];
					expect(node.yay).to.be('value');
					if (done.sub) {
						expect(done.sub).to.be(Gun.val.link.is(root.hi));
					} else {
						done.sub = Gun.val.link.is(root.hi);
					}
					done.w = 1;
					if (done.r) {
						done();
						done.c = 1;
					}
				})
				.on((node, field) => {
					if (done.c) {
						return;
					}
					expect(field).to.be('hi');
					expect(node.yay).to.be('value');
					if (done.sub) {
						expect(done.sub).to.be(Gun.node.soul(node));
					} else {
						done.sub = Gun.node.soul(node);
					}
					done.r = 1;
					if (done.w) {
						done();
						done.c = 1;
					}
				});
		});

		it('get path wire', (done) => {
			const gun = Gun();
			const get = gun.get('shallow/path');
			const path = get.path('one');
			const put = path.put('good');
			put.once((value, field) => {
				expect(value).to.be('good');
				expect(field).to.be('one');
				done();
			});
		});

		it('get path wire shallow', (done) => {
			const gun = Gun();
			const get = gun.get('slightly/shallow/path');
			const path = get.path('one');
			const put = path.put({ you: 'are', here: 1 });
			put.once((value, field) => {
				expect(value.you).to.be('are');
				expect(value.here).to.be(1);
				expect(field).to.be('one');
				done();
			});
		});

		it('get put, Gun get path', (done) => {
			// For testing lazy eval that it works on cb style.
			const gun = Gun();
			gun.get('test').put({ you: { are: 'cool' } });
			// TODO: BUG? Occasionally has a stack overflow.
			setTimeout(() => {
				// TODO: NOTE! This will not work for in-memory only. This means it might not be viable as a test for core.
				const freshGun = Gun();
				freshGun.get('test').path('you', (err, data) => {
					if (!data || done.c) {
						return;
					}
					expect(data.are).to.be('cool');
					done.c = true;
					setTimeout(() => {
						done();
					}, 10);
				});
			}, 250);
		});

		it('get put, Gun get path to path', (done) => {
			// For testing lazy eval that it works on cb style.
			const gun = Gun();
			gun.get('test1').put({ you: { are: 'cool' } });
			setTimeout(() => {
				// TODO: NOTE! This will not work for in-memory only. This means it might not be viable as a test for core.
				const freshGun = Gun();
				const chain = freshGun.get('test1').path('you');
				setTimeout(() => {
					chain.path('are', (err, data) => {
						if (!data || done.c) {
							return;
						}
						expect(data).to.be('cool');
						done();
						done.c = true;
					});
				}, 100);
			}, 100);
		});

		it('get put, Gun get path path', (done) => {
			// For testing lazy eval that it works on cb style.
			const gun = Gun();
			gun.get('test2').put({ you: { are: 'cool' } });
			setTimeout(() => {
				// TODO: NOTE! This will not work for in-memory only. This means it might not be viable as a test for core.
				const freshGun = Gun();
				const chain = freshGun
					.get('test2')
					.path('you')
					.path('are', (err, data) => {
						if (!data || done.c) {
							return;
						}
						expect(data).to.be('cool');
						done();
						done.c = true;
					});
			}, 100);
		});

		it('get get not', (done) => {
			Gun.statedisk(
				{ b: 1, c: 2 },
				'a',
				() => {
					function callback(err, data, field, context) {
						if (field === 'b' && data === 1) {
							done.b = true;
						}
						if (field === 'c' && data === 2) {
							done.c = true;
						}
						if (field === 'd' && !data) {
							done.d = true;
						}
						if (done.done) {
							return;
						}
						if (done.b && done.c && done.d) {
							done.done = true;
							done();
						}
					}
					gun.get('a').path('b').get(callback);
					gun.get('a').path('c').get(callback);
					gun.get('a').path('d').get(callback);
				},
				1000
			);
		});

		it('any not any not any not', (done) => {
			function callback(err, data, field, context) {
				if (field === 'b' && !data) {
					done.b = true;
				}
				if (field === 'c' && !data) {
					done.c = true;
				}
				if (field === 'd' && !data) {
					done.d = true;
				}
				if (done.b && done.c && done.d) {
					done();
				}
			}
			gun.get('x').path('b').any(callback);
			gun.get('x').path('c').any(callback);
			gun.get('x').path('d').any(callback);
		});

		it('get put, put deep', (done) => {
			const gun = Gun();
			const get = gun.get('put/deep/ish');
			get.put({});
			get.once((data) => {
				// TODO: API CHANGE! Empty objects should react.
				expect(Gun.obj.empty(data, '_')).to.be.ok();
			});
			setTimeout(() => {
				const put = get.put({
					very: {
						deep: {
							ly: {
								oriented: true
							}
						}
					}
				});
				get.once((data) => {
					expect(Gun.val.link.is(data.very)).to.be.ok();
				});
				setTimeout(() => {
					put.once((data) => {
						expect(Gun.val.link.is(data.very)).to.be.ok();
						done.val = true;
					});
					const chain = put.path('very');
					chain.put({ we: 'have gone!' });
					setTimeout(() => {
						chain.once((data) => {
							expect(data.we).to.be('have gone!');
							expect(Gun.val.link.is(data.deep)).to.be.ok();
						});
						chain.put('EXPLODE');
						setTimeout(() => {
							expect(done.val).to.be.ok();
							done();
						}, 5);
					}, 150);
				}, 250);
			}, 110);
		});

		it('get path wire shallow swoop', (done) => {
			const gun = Gun();
			const get = gun.get('slightly/shallow/path/swoop');
			const path = get.path('one.two');
			const put = path.put({ oh: 'okay' });
			put.once((value, field) => {
				expect(value.oh).to.be('okay');
				expect(field).to.be('two');
				done();
			});
		});

		it('get path wiring', (done) => {
			const gun = Gun();
			const get = gun.get('deep/path');
			const path = get.path('one.two');
			const path3 = path.path('three');
			const put = path3.put({ you: 'found', the: 'bottom!' });
			put.once((value, field) => {
				expect(value.you).to.be('found');
				expect(value.the).to.be('bottom!');
				expect(field).to.be('three');
			});
			gun
				.get('deep/path')
				.path('one.two.three.you')
				.put('are')
				.once((value, field) => {
					expect(value).to.be('are');
					expect(field).to.be('you');
					done();
				});
		});

		it('get node path put object merge isolated', (done) => {
			// MORAL OF THE STORY: in KEY ON.GET check for change as NODE = AT.CHANGE || GUN.__.GRAPH[AT.soul] && Gun.node.soul(NODE, 'KEY') === 1; BAM!
			const gun = Gun();
			const put = gun.put({ hello: 'key' }).key('hello/key/iso');
			const get = gun.get('hello/key/iso');
			const puthi = get.put({ hi: 'you' });
			puthi.on((node) => {
				if (done.hi) {
					return;
				}
				expect(node.hello).to.be('key');
				expect(node.hi).to.be('you');
				done.hi = 1;
			});
			setTimeout(() => {
				const get2 = gun.get('hello/key/iso');
				const path2 = get2.path('hi');
				path2._.id = 'path2';
				const putyay = path2.put({ yay: 'value' });
				putyay.on((node, field) => {
					if (done.yay) {
						return;
					}
					expect(field).to.be('hi');
					expect(node.yay).to.be('value');
					done.yay = true;
				});
				setTimeout(() => {
					const get3 = gun.get('hello/key/iso');
					const path3 = get3.path('hi');
					path3._.id = 'path3';
					const puthappy = path3.put({ happy: 'faces' });
					puthappy.on((node, field) => {
						expect(field).to.be('hi');
						expect(node.happy).to.be('faces');
						expect(node.yay).to.be('value');
						setTimeout(() => {
							console.log('******************************');
							done();
						}, 200);
					});
				}, 100);
			}, 100);
		});

		it('get node path put object merge', (done) => {
			const chain = gun.get('hello/key', (err, node) => {
				if (done.soul) {
					return;
				}
				expect(err).to.not.be.ok();
				expect((done.ref = Gun.val.link.is(node.hi))).to.be.ok();
				done.soul = Gun.node.soul(node);
			});
			chain
				.path('hi')
				.put({ happy: 'faces' }, (err, ok) => {
					if (done.c) {
						return;
					}
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph[done.soul];
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
					const root = gun.back(-1)._.graph[soul];
					const sub = gun.back(-1)._.graph[done.ref];
					expect(root.hello).to.be('key');
					expect(root.yay).to.not.be.ok();
					expect(Gun.node.soul(sub)).to.be(done.ref);
					expect(sub.yay).to.be('value');
					expect(sub.happy).to.be('faces');
					if (done.sub) {
						expect(done.sub).to.be(done.ref);
					} else {
						done.sub = done.ref;
					}
					done.w = 1;
					if (done.r) {
						done();
						done.c = 1;
					}
				})
				.on((node, field) => {
					if (done.c) {
						return;
					}
					expect(field).to.be('hi');
					expect(node.happy).to.be('faces');
					expect(node.yay).to.be('value');
					if (done.sub) {
						expect(done.sub).to.be(Gun.node.soul(node));
					} else {
						done.sub = Gun.node.soul(node);
					}
					done.r = 1;
					if (done.w) {
						done();
						done.c = 1;
					}
				});
		});

		it('get node path put value conflict relation', (done) => {
			gun
				.get('hello/key', (err, node) => {
					if (done.soul) {
						return;
					}
					expect(err).to.not.be.ok();
					expect((done.ref = Gun.val.link.is(node.hi))).to.be.ok();
					done.soul = Gun.node.soul(node);
				})
				.path('hi')
				.put('crushed', (err, ok) => {
					if (done.c) {
						return;
					}
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph[done.soul];
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
					const root = gun.back(-1)._.graph[soul];
					const sub = gun.back(-1)._.graph[done.ref];
					expect(root.hello).to.be('key');
					expect(root.yay).to.not.be.ok();
					expect(Gun.node.soul(sub)).to.be(done.ref);
					expect(sub.yay).to.be('value');
					expect(sub.happy).to.be('faces');
					expect(root.hi).to.be('crushed');
					done.w = 1;
					if (done.r) {
						done();
						done.c = 1;
					}
				})
				.on((value, field) => {
					if (done.c) {
						return;
					}
					expect(field).to.be('hi');
					expect(value).to.be('crushed');
					done.r = 1;
					if (done.w) {
						done();
						done.c = 1;
					}
				});
		});

		it.skip('put gun node', (done) => {
			const mark = gun.put({ age: 23, name: 'Mark Nadal' });
			const timber = gun.put({ age: 3, name: 'Timber Nadal' });
			mark.path('boss').put(timber, (err) => {
				expect(err).to.not.be.ok();
			});
			mark.path('boss.name').once((value) => {
				expect(value).to.be('timber Nadal');
			});
		});

		it('put val', (done) => {
			gun.put({ hello: 'world' }).once((value) => {
				expect(value.hello).to.be('world');
				expect(done.c).to.not.be.ok();
				done.c = 1;
			});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('put key val', (done) => {
			gun
				.put({ hello: 'world' })
				.key('hello/world')
				.once((value, field) => {
					if (done.c) {
						return;
					}
					expect(value.hello).to.be('world');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('get val', (done) => {
			gun.get('hello/world').once((value, field) => {
				expect(value.hello).to.be('world');
				expect(done.c).to.not.be.ok();
				done.c = 1;
			});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('get path', (done) => {
			gun
				.get('hello/world')
				.path('hello')
				.once((value) => {
					expect(value).to.be('world');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 1900);
		});

		it('get put path', (done) => {
			gun
				.get('hello/world')
				.put({ hello: 'Mark' })
				.path('hello')
				.once((value, field) => {
					expect(value).to.be('Mark');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('get path put', (done) => {
			gun
				.get('hello/world')
				.path('hello')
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

		it('get empty put', (done) => {
			const gun = Gun({ init: true });
			gun.get('nothing/here').put({ far: 'wide' }, (err, ok) => {
				done.put = true;
			});
			gun.get({ '#': 'asdfoobar' }).put({ far: 'wide' }, (err, ok) => {
				done.put2 = true;
			});
			setTimeout(() => {
				expect(done.put).to.not.be.ok();
				expect(done.put2).to.not.be.ok();
				done();
			}, 100);
		});

		it('get path empty put val', (done) => {
			const gun = Gun({ init: true }).put({ hello: 'Mark' }).key('hello/world/not');
			gun
				.get('hello/world/not')
				.path('earth')
				.put('mars')
				.once((value) => {
					done.c = 1;
				});
			setTimeout(() => {
				// CHANGELOG: API 0.3 BREAKING CHANGE, .put is suppose to be dependent on the previous chain, which means it SHOULD NOT PUT on an empty path.
				expect(done.c).to.not.be.ok();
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

		it('get empty path put val implicit split', (done) => {
			const gun = Gun();
			const get = gun.get('hello/imp/where');
			const path = get.path('where');
			const put = path.put('the mars');
			const chain = put.once((chain, field) => {
				expect(field).to.be('where');
				expect(chain).to.be('the mars');
				done();
			});
		});

		it('get path empty put val implicit', (done) => {
			gun
				.get('hello/world')
				.path('earth')
				.put('mars')
				.once((value, field) => {
					expect(value).to.be('mars');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		it('get path val', (done) => {
			const gun = Gun({ init: true }).put({ hello: 'Mark' }).key('hello/world/not');
			gun.get('hello/world').path('earth').put('mars');
			gun
				.get('hello/world/not')
				.path('earth')
				.once((value) => {
					expect(value).to.be('mars');
					expect(done.c).to.not.be.ok();
					done.c = 1;
				});
			setTimeout(() => {
				expect(done.c).to.not.be.ok();
				done();
			}, 100);
		});

		it('get path val implicit', (done) => {
			gun
				.get('hello/world')
				.path('earth')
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

		describe('some nots', () => {
			it('get not kick val', (done) => {
				gun
					.get('some/empty/thing')
					.not(function (key, kick) {
						// that if you call not first
						// you can put stuff
						this.put({ now: 'exists' }).key(key);
					})
					.once((value) => {
						// and THEN still retrieve it.
						expect(value.now).to.be('exists');
						done();
					});
			});

			it('get not kick val when it already exists', (done) => {
				const emptyChain = gun.get('some/empty/thing');
				emptyChain
					.not(function (key, kick) {
						done.not = true;
						this.put({ now: 'THIS SHOULD NOT HAPPEN' }).key(key);
					})
					.once((value) => {
						expect(value.now).to.be('exists');
						expect(done.not).to.not.be.ok();
						done();
					});
			});
		});

		it('put path val sub', (done) => {
			gun
				.put({ last: { some: 'object' } })
				.path('last')
				.once((value) => {
					expect(value.some).to.be('object');
					done();
				});
		});
		it('chain ordering', (done) => {
			const second = gun.get('order/second');
			const resume = Gun.on.stun(second);
			gun.get('order/first', () => {
				// this has a race condition against the third get. However if it fulfills first...
				done.zero = true;
				expect(done.one).to.not.be.ok();
				expect(done.two).to.not.be.ok();
				resume(() => {
					second.any(() => {
						// then this guy should be run before the third get, since it is queued first relative to this soul.
						done.one = true;
						expect(done.zero).to.be.ok();
						expect(done.one).to.be.ok();
						expect(done.two).to.not.be.ok();
						resume();
					});
				});
			});

			gun.get('order/second', () => {
				done.two = true;
				expect(done.zero).to.be.ok();
				expect(done.one).to.be.ok();
				expect(done.two).to.be.ok();
				done();
			});
		});

		it('get put null', (done) => {
			gun
				.put({ last: { some: 'object' } })
				.path('last')
				.once((value, field) => {
					expect(field).to.be('last');
					expect(value.some).to.be('object');
				})
				.put(null)
				.once((value, field) => {
					expect(field).to.be('last');
					expect(value).to.be(null);
					done();
				});
		});

		it('Gun get put null', (done) => {
			// flip flop bug
			const gun = Gun();
			gun
				.put({ last: { some: 'object' } })
				.path('last')
				.once((value, field) => {
					done.some = true;
					expect(value.some).to.be('object');
				})
				.put(null)
				.once((value, field) => {
					expect(value).to.be(null);
					expect(done.some).to.be.ok();
					done();
				});
		});

		it('var put key path', (done) => {
			// contexts should be able to be saved to a variable
			const fooChain = gun.put({ foo: 'bar' }).key('foo/bar');
			fooChain.path('hello.world.nowhere'); // this should become a sub-context, that doesn't alter the original
			setTimeout(() => {
				fooChain.path('foo').once((value) => {
					// and then the original should be able to be reused later
					expect(value).to.be('bar'); // this should work
					done();
				});
			}, 500);
		});

		it('var get path', (done) => {
			// contexts should be able to be saved to a variable
			const fooChain = gun.get('foo/bar');
			fooChain.path('hello.world.nowhere'); // this should become a sub-context, that doesn't alter the original
			setTimeout(() => {
				fooChain.path('foo').once((value) => {
					// and then the original should be able to be reused later
					expect(value).to.be('bar'); // this should work
					done();
				});
			}, 500);
		});

		it('get not put val path val', (done) => {
			const todos = gun
				.get('examples/list/foobar')
				.not(function (key) {
					this.put({
						id: 'foobar',
						title: 'awesome title',
						todos: {}
					}).key(key);
				})
				.once((data) => {
					expect(data.id).to.be('foobar');
				})
				.path('todos')
				.once(
					(todos, field) => {
						expect(field).to.be('todos');
						expect(todos).to.not.have.property('id');
						done();
					},
					{ empty: true }
				); // API CHANGED! .val fires on empty by default now.
		});

		it('put circular ref', (done) => {
			const data = {};
			data[0] = 'DATA!';
			data.a = { c: 'd', e: 1, f: true };
			data.b = { x: 2, y: 'z' };
			data.a.kid = data.b;
			data.b.parent = data.a;
			gun
				.put(data, (err, ok) => {
					expect(err).to.not.be.ok();
				})
				.once((value) => {
					setTimeout(() => {
						// TODO: Is this cheating? I don't think so cause we are using things outside of the API!
						const nodeA = gun.back(-1)._.graph[Gun.val.link.is(value.a)];
						const nodeB = gun.back(-1)._.graph[Gun.val.link.is(value.b)];
						expect(Gun.val.link.is(value.a)).to.be(Gun.node.soul(nodeA));
						expect(Gun.val.link.is(value.b)).to.be(Gun.node.soul(nodeB));
						expect(Gun.val.link.is(nodeA.kid)).to.be(Gun.node.soul(nodeB));
						expect(Gun.val.link.is(nodeB.parent)).to.be(Gun.node.soul(nodeA));
						done();
					}, 10);
				});
		});

		it('gun put path and some changes node', (done) => {
			done.c = 0;
			const ref = gun.put({
				foo: { bar: 'lol' }
			});
			const sub = ref.path('foo').on((value) => {
				done.c++;
				if (value) {
					expect(value.extra).to.not.be.ok();
				}
				if (done.c === 1) {
					expect(value.bar).to.be('lol');
					ref.put({ foo: 'hi' });
					return;
				}
				if (done.c === 2) {
					expect(value).to.be('hi');
					done();
				}
			});
		});

		it('gun put two nodes, link one, path and detach', (done) => {
			done.c = 0;
			// this test is not written yet!
			const ref = gun.put({
				foo: { bar: 'lol' }
			});
			const sub = ref.path('foo').on((value) => {
				done.c++;
				if (value) {
					expect(value.extra).to.not.be.ok();
				}
				if (done.c === 1) {
					expect(value.bar).to.be('lol');
					ref.put({ foo: 'hi' });
					return;
				}
				if (done.c === 2) {
					expect(value).to.be('hi');
					done();
				}
			});
		});

		it('gun put path deep primitive', (done) => {
			gun
				.put({
					foo: {
						bar: {
							lol: true
						}
					}
				})
				.path('foo.bar.lol')
				.once((value) => {
					expect(value).to.be(true);
					done();
				});
		});

		it('gun put path deep node', (done) => {
			gun
				.put({
					foo: {
						bar: {
							lol: { ok: true }
						}
					}
				})
				.path('foo.bar.lol')
				.once((value) => {
					expect(value.ok).to.be(true);
					done();
				});
		});

		it('put circular deep', (done) => {
			const mark = {
				age: 23,
				name: 'Mark Nadal'
			};
			const timber = {
				age: 23,
				name: 'timber Nadal',
				phd: true
			};
			mark.boss = timber;
			timber.husband = mark;
			const catData = {
				age: 3,
				name: 'Hobbes'
			};
			mark.pet = catData;
			timber.pet = catData;
			catData.owner = mark;
			catData.master = timber;
			gun
				.put(mark, (err, ok) => {
					expect(err).to.not.be.ok();
				})
				.once((value) => {
					expect(value.age).to.be(23);
					expect(value.name).to.be('Mark Nadal');
					expect(Gun.val.link.is(value.boss)).to.be.ok();
					expect(Gun.val.link.is(value.pet)).to.be.ok();
				})
				.path('boss.pet.name')
				.once((value) => {
					expect(value).to.be('Hobbes');
				})
				.back()
				.path('pet.master')
				.once((value) => {
					expect(value.name).to.be('timber Nadal');
					expect(value.phd).to.be.ok();
					expect(value.age).to.be(23);
					expect(Gun.val.link.is(value.pet)).to.be.ok();
					done();
				});
		});

		it('key get', (done) => {
			const gun = Gun();
			gun.get('key/get').put({ yay: 'something' }).key('index/yay');
			gun.get('index/yay', (err, node) => {
				expect(node.yay).to.be('something');
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
		});

		it('put partial sub merge', (done) => {
			const gun = Gun();
			const mark = gun
				.put({ name: 'Mark', boss: { name: 'timber' } })
				.key('person/mark')
				.once((mark) => {
					done.marksoul = Gun.node.soul(mark);
					expect(mark.name).to.be('Mark');
				});
			mark.put({ age: 23, boss: { age: 3 } });
			setTimeout(() => {
				mark.put({ citizen: 'USA', boss: { citizen: 'USA' } }).once(function (mark) {
					expect(mark.name).to.be('Mark');
					expect(mark.age).to.be(23);
					expect(mark.citizen).to.be('USA');
					this.path('boss').on((timber) => {
						// TODO: turn this .on back into a .val
						if (done.c) {
							return;
						}
						expect(done.c).to.not.be.ok(); // RELATED TO BELOW #"CONTEXT NO DOUBLE EMIT".
						expect(timber.name).to.be('timber');
						expect(timber.age).to.be(23);
						expect(timber.citizen).to.be('USA');
						done();
						done.c = 1;
					});
				});
			}, 500);
		});

		it('path path', (done) => {
			const deep = gun.put({ some: { deeply: { nested: 'value' } } });
			deep.path('some.deeply.nested').once((value) => {
				expect(value).to.be('value');
			});
			deep
				.path('some')
				.path('deeply')
				.path('nested')
				.once((value) => {
					expect(value).to.be('value');
					done();
				});
		});

		it('context null put value val error', (done) => {
			gun.put('oh yes', (err) => {
				expect(err).to.be.ok();
				done();
			});
		});

		it('context no double emit', (done) => {
			// annoying problem where somehow the gun.path in a put starts subscribing and firing to its context if we let get handle emitting for the chain in put.
			let count = 0;
			const gun = Gun();
			const chain = gun.put({ fo: 'bar' });
			Gun.log.ba = 1;
			chain.put({ ba: {} }).once((obj, field) => {
				count += 1;
				expect(count).to.be(1);
				done();
			});
			Gun.log.ba = 0;
			const childChain = chain.path('ba');
			childChain.put({ co: 'do' });
		});

		describe('random', () => {
			let barChain;
			let fooChain;

			it('context null put node', (done) => {
				fooChain = gun.put({ foo: 'bar' }).once((value) => {
					expect(value.foo).to.be('bar');
					done();
				});
			});

			it('context node put val', (done) => {
				fooChain.put('banana', (err) => {
					expect(err).to.be.ok();
					done();
				});
			});

			it('context node put node', (done) => {
				fooChain.put({ bar: { zoo: 'who' } }).once((obj, field) => {
					expect(obj.foo).to.be('bar');
					expect(Gun.val.link.is(obj.bar)).to.ok();
					done();
				});
			});

			it('context node and field of relation put node', (done) => {
				barChain = fooChain.path('bar');
				expect(globalLeaks.check()).to.not.be.ok();
				barChain.put({ combo: 'double' }).once((obj, field) => {
					expect(obj.combo).to.be('double');
					done();
				});
			});

			it('context node and field put value', (done) => {
				const target = fooChain.path('tar');
				target.put('zebra').once((value) => {
					expect(value).to.be('zebra');
					done();
				});
			});

			it('context node and field, put node', (done) => {
				barChain
					.path('combo')
					.put({ another: 'node' })
					.once((obj) => {
						expect(obj.another).to.be('node');
						// double .vals here also RELATED to the #"context no double emit" but because of a faulty .not or .init system.
						barChain.once((node) => {
							expect(Gun.val.link.is(node.combo)).to.be.ok();
							expect(Gun.val.link.is(node.combo)).to.be(Gun.node.soul(obj));
							done();
						});
					});
			});
		});

		it('val path put val', (done) => {
			const gun = Gun();

			const alfredChain = gun.put({ gender: 'm', age: 30, name: 'alfred' }).key('user/alfred');
			const bethChain = gun.put({ gender: 'f', age: 22, name: 'beth' }).key('user/beth');

			alfredChain.once((alfred) => {
				bethChain
					.put({ friend: alfred }, (err, ok) => {
						expect(err).to.not.be.ok();
					})
					.path('friend')
					.once((friend) => {
						expect(Gun.node.soul(alfred)).to.be(Gun.node.soul(friend));
						done();
					});
			});
		});
		// TODO: Write a test that tests for keysoul has a key meta indicator.
		// TODO: A soulsoul does not have a key meta indicator.
		// TODO: Souls match their graph.
		it('val path put val key', function (done) {
			// bug discovered from Jose's visualizer
			const gun = Gun();
			const startTime = Gun.time.is();
			const now = function () {
				return Gun.time.is();
			};
			this.timeout(5000);

			gun.put({ gender: 'm', age: 30, name: 'alfred' }).key('user/alfred');
			gun.put({ gender: 'f', age: 22, name: 'beth' }).key('user/beth');
			gun.get('user/alfred').once((alfred) => {
				gun.get('user/beth').put({ friend: alfred }, (err, ok) => {
					// b - friend_of -> a
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph['user/alfred'];
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);
				});
				gun.get('user/beth').once((beth) => {
					gun
						.get('user/alfred')
						.put({ friend: beth })
						.once((alfred) => {
							// a - friend_of -> b
							gun
								.get('user/beth')
								.put({ cat: { name: 'fluffy', age: 3, coat: 'tabby' } })
								.once((beth) => {
									gun.get('user/alfred').path('friend.cat').key('the/cat');
									gun.get('the/cat').once((cat) => {
										expect(cat.name).to.be('fluffy');
										expect(cat.age).to.be(3);
										expect(cat.coat).to.be('tabby');
										done();
									});
								});
						});
				});
			});
		});

		it('map', (done) => {
			let count = 0;
			const set = gun.put({ a: { here: 'you' }, b: { go: 'dear' }, c: { sir: '!' } });
			set.map((value, field) => {
				count++;
				if (field === 'a') {
					expect(value.here).to.be('you');
				}
				if (field === 'b') {
					expect(value.go).to.be('dear');
				}
				if (field === 'c') {
					expect(value.sir).to.be('!');
				}
				if (count === 3) {
					done();
				}
			});
		});

		it.skip('key soul', (done) => {
			// TODO: Deprecated? Maybe.
			const gun = Gun();
			gun.key(
				'me',
				(err, ok) => {
					expect(err).to.not.be.ok();
					const keynode = gun.back(-1)._.graph.me;
					const souls = collectSouls(gun, keynode);
					const soul = souls[0];
					expect(souls.length).to.be(1);

					expect(soul).to.be('qwertyasdfzxcv');
					done();
				},
				'qwertyasdfzxcv'
			);
		});

		it.skip('no false positive null emit', (done) => {
			let soul; // TODO: the API has changed, redo this test.
			const gun = Gun({
				wire: {
					get: function (key, callback) {
						let graph = {};
						graph[soul] = { _: { '#': soul, '>': { a: 0 } }, a: 'b' };
						callback(null, graph);
						graph = {};
						graph[soul] = { _: { '#': soul, '>': { c: 0 } }, c: 'd' };
						callback(null, graph);
						graph = {};
						graph[soul] = { _: { '#': soul } };
						callback(null, graph);
						callback(); // false trigger!
					}
				}
			});
			soul = Gun.text.random();
			gun
				.get(soul)
				.not((err, ok) => {
					done.fail = true;
				})
				.once((value) => {
					setTimeout(() => {
						expect(value.a).to.be('b');
						expect(value.c).to.be('d');
						expect(done.fail).to.not.be.ok();
						done();
					}, 5);
				});
		});

		it.skip('unique val on stream', (done) => {
			let candidate; // TODO: the API has changed, redo this test.
			const gun = Gun({
				wire: {
					get: function (key, callback) {
						if (Gun.obj.has(key, '#')) {
							key = key['#'];
							const node = candidate.graph[key];
							callback(null, node);
							callback(null, Gun.is.node.ify({}, key));
							callback(null, {});
						}
					}
				}
			});
			candidate = { graph: {} };
			candidate.graph[(candidate.soul = Gun.text.random())] = candidate.node = { a: 'b', c: 'd' };
			Gun.is.node.ify(candidate.node, candidate.soul);

			candidate.graph.me = candidate.keynode = {};
			Gun.obj.put((candidate.rel = {}), '#', candidate.soul);
			candidate.keynode[candidate.soul] = candidate.rel;
			Gun.is.node.ify(candidate.keynode, 'me');
			candidate.keynode['#'].key = 1;

			gun
				.get('me', (err, data) => {})
				.once((value) => {
					done.count = (done.count || 0) + 1;
					setTimeout(() => {
						expect(value.a).to.be('b');
						expect(value.c).to.be('d');
						expect(done.count).to.be(1);
						done();
					}, 5);
				});
		});

		it.skip('unique path val on stream', (done) => {
			let soul; // TODO: the API has changed, redo this test.
			const gun = Gun({
				wire: {
					get: function (key, callback) {
						let node = {};
						node = { _: { '#': soul, '>': { a: 0 } }, a: 'a' };
						callback(null, node);
						node = {};
						node = { _: { '#': soul, '>': { a: 1 } }, a: 'b' };
						callback(null, node);
						node = {};
						node = { _: { '#': soul } };
						callback(null, node);
					}
				}
			});
			soul = Gun.text.random();

			gun
				.get(soul)
				.path('a')
				.once((value) => {
					done.count = (done.count || 0) + 1;
					setTimeout(() => {
						expect(value).to.be('b');
						expect(done.count).to.be(1);
						done();
					}, 5);
				});
		});

		it('double not', (done) => {
			// from the thought tutorial
			const gun = Gun(gunOptions)
				.get('thoughts')
				.not(function (key) {
					this.put({}).key(key);
				});

			setTimeout(() => {
				gun
					.not(() => {
						done.not = true;
					})
					.once(
						() => {
							expect(done.not).to.not.be.ok();
							done();
						},
						{ empty: true }
					);
			}, 10);
		});

		it('node path node path node path', (done) => {
			const gun = Gun();
			const data = gun.get('data');
			gun
				.put({
					a: 1,
					b: 2,
					c: 3
				})
				.key('data');
			data.path('a', (err, value, field) => {
				expect(done.D).to.not.be.ok();
				if (done.a) {
					return;
				}
				expect(done.a).to.not.be.ok();
				expect(value).to.be(1);
				done.a = true;
			});
			data.path('b', (err, value, field) => {
				expect(done.D).to.not.be.ok();
				if (done.b) {
					return;
				}
				expect(done.b).to.not.be.ok();
				expect(value).to.be(2);
				done.b = true;
			});
			data.path('c', (err, value, field) => {
				expect(done.D).to.not.be.ok();
				if (done.c) {
					return;
				}
				expect(done.c).to.not.be.ok();
				expect(value).to.be(3);
				done.c = true;
			});
			setTimeout(() => {
				done.D = true;
				data.put({ d: 4 });
				expect(done.a).to.be.ok();
				expect(done.b).to.be.ok();
				expect(done.c).to.be.ok();
				done();
			}, 250);
		});

		it('node path obj node path obj node path obj', (done) => {
			const gun = Gun();
			const data = gun.get('data1');
			gun
				.put({
					a: { v: 1 },
					b: { v: 2 },
					c: { v: 3 }
				})
				.key('data1');
			data.path('a', (err, value, field) => {
				expect(done.D).to.not.be.ok();
				if (done.a) {
					return;
				}
				expect(done.a).to.not.be.ok();
				expect(value.v).to.be(1);
				done.a = true;
			});
			data.path('b', (err, value, field) => {
				expect(done.D).to.not.be.ok();
				if (done.b) {
					return;
				}
				expect(done.b).to.not.be.ok();
				expect(value.v).to.be(2);
				done.b = true;
			});
			data.path('c', (err, value, field) => {
				expect(done.D).to.not.be.ok();
				if (done.c) {
					return;
				}
				expect(done.c).to.not.be.ok();
				expect(value.v).to.be(3);
				done.c = true;
			});
			setTimeout(() => {
				done.D = true;
				expect(done.a).to.be.ok();
				expect(done.b).to.be.ok();
				expect(done.c).to.be.ok();
				done();
			}, 100);
		});

		describe('prototype crash', () => {
			it('instance.key', (done) => {
				Gun().key('oye', (err) => {
					expect(err).to.be.ok();
					done();
				});
			});

			it('instance.on', (done) => {
				Gun().on();
				done();
			});

			it('instance.path', (done) => {
				Gun().path('oye', (err) => {
					expect(err).to.be.ok();
					done();
				});
			});

			it('instance.map', (done) => {
				Gun().map();
				done();
			});

			it('instance.not', (done) => {
				Gun().not();
				done();
			});

			it('instance.val', (done) => {
				Gun().once();
				done();
			});
		});

		it('implicit put on empty get', (done) => {
			const gun = Gun().get('init');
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

		it.skip('implicit put on empty get explicit not', (done) => {
			// This looks like wrong behaviour.
			const gun = Gun().get('init/not').not();
			gun.on((value) => {
				console.log('??', value);
				done.c = 1;
			});
			gun.put({ not: true });
			setTimeout(() => {
				expect(done.c).to.not.be.ok();
				done();
			}, 1);
		});

		it('no implicit put on empty get', (done) => {
			const gun = Gun({ init: true }).get('not/init');
			gun.on((value) => {
				console.log('hmmm???', value);
				expect(value.not).to.be(true);
				if (done.c) {
					return;
				}
				done.c = 1;
			});
			gun.put({ not: true });
			setTimeout(() => {
				expect(done.c).to.not.be.ok();
				done();
			}, 1);
		});

		it('no implicit put on empty get explicit init', (done) => {
			const gun = Gun({ init: true }).get('not/init/init').init();
			gun.on((value) => {
				if (value.not) {
					expect(value.not).to.be(true);
					if (done.c) {
						return;
					}
					done();
					done.c = 1;
					return;
				}
				expect(Gun.obj.empty(value, '_')).to.be.ok();
			});
			gun.put({ not: true });
		});

		it('init', (done) => {
			const gun = Gun().get('init/todo').init();
			gun.on((value) => {
				console.log('*******', value);
				if (done.c) {
					return;
				}
				if (value.data) {
					expect(value.data).to.be('initialized!');
					done();
					done.c = 1;
					return;
				}
				expect(Gun.obj.empty(value, '_')).to.be.ok();
			});
			gun.put({ data: 'initialized!' });
		});

		describe('map able', () => {
			it('map chain', (done) => {
				Gun()
					.put({ a: 1, b: 2 })
					.map()
					.on((value, key) => {
						done[key] = value;
						if (done.a && done.b) {
							done();
						}
					});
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
						if (
							Gun.obj.map(check, (value, key) => {
								if (value) {
									return true;
								}
							})
						) {
							return;
						}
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
						if (
							Gun.obj.map(check, (value, key) => {
								if (value) {
									return true;
								}
							})
						) {
							return;
						}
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
						if (
							Gun.obj.map(check, (value, key) => {
								if (value) {
									return true;
								}
							})
						) {
							return;
						}
						done();
					});
			});
		});

		it('init todo', (done) => {
			const gun = Gun();
			const todo = gun.get('init/todo/early');
			todo.path('random1').put('eat chocolate');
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
				todo.path('random1').put('eat chocolate');
			}, 100);
		});

		it('val should not print relation', (done) => {
			// #132
			const users = Gun().get('example').path('users');
			users.path(Gun.text.random()).put('bob');
			users.path(Gun.text.random()).put('sam');
			setTimeout(() => {
				users.once((value) => {
					expect(Gun.val.link.is(value)).to.not.be.ok();
					expect(Object.keys(value).length).to.be(3);
					done();
				});
			}, 100);
		});

		it('peer 1 get key, peer 2 put key, peer 1 val', (done) => {
			let gun1;
			const hooks = {
				get: function (key, callback, opt) {
					callback();
				},
				put: function (nodes, callback, opt) {
					Gun.union(gun1, nodes);
					callback();
				}
			};
			gun1 = Gun({ wire: { get: hooks.get } }).get('race');
			const gun2 = Gun({ wire: hooks });

			setTimeout(() => {
				gun2.put({ the: 'data' }).key('race');
				setTimeout(() => {
					gun1.on((value) => {
						expect(value.the).to.be('data');
						if (done.c) {
							return;
						}
						done();
						done.c = 1;
					});
				}, 10);
			}, 10);
		});

		it('get pseudo merge', (done) => {
			const gun = Gun();

			gun.put({ a: 1, z: -1 }).key('pseudo');
			gun.put({ b: 2, z: 0 }).key('pseudo');

			gun.get('pseudo').once((value) => {
				expect(value.a).to.be(1);
				expect(value.b).to.be(2);
				expect(value.z).to.be(0);
				done();
			});
		});

		it('get pseudo merge on', (done) => {
			const gun = Gun();

			gun.put({ a: 1, z: -1 }).key('pseudon');
			gun.put({ b: 2, z: 0 }).key('pseudon');

			gun.get('pseudon').on((value) => {
				// TODO: Maybe prevent repeat ons where there is no diff? (may not happen to after 1.0.0)
				if (done.val) {
					return;
				}
				done.val = value;
				expect(value.a).to.be(1);
				expect(value.b).to.be(2);
				expect(value.z).to.be(0);
				done();
			});
		});

		it.skip('get pseudo merge across peers', (done) => {
			let gun1;
			let gun2;
			let connect;
			let graphB;
			let graphA;
			let callbackB;
			let callbackA; // TODO: These tests should be replaced with PANIC tests!

			Gun.on('opt').event((gun, options) => {
				if (connect) {
					return;
				}
				gun.__.opt.wire = {
					get: function (key, callback, opt) {
						key = key['#'];
						if (options.alice) {
							callbackA = callback;
							graphA = gun.__.graph;
						} else {
							callbackB = callback;
							graphB = gun.__.graph;
						}
						const other = options.alice ? gun2 : gun1;
						if (connect) {
							const node = other.__.graph[key];
							callback(null, node);
						} else {
							callback();
						}
					},
					put: function (nodes, callback, opt) {
						const other = options.alice ? gun2 : gun1;
						if (connect) {
							Gun.union(other, nodes);
						}
						callback();
					}
				};
			});
			function pushAtoB(key) {
				const node = graphA[key];
				callbackB(null, node);
			}
			function pushBtoA(key) {
				const node = graphB[key];
				callbackA(null, node);
			}
			gun1 = Gun({ alice: true }).get('pseudo/merge').put({ hello: 'world!' });
			gun1.once((value) => {
				expect(value.hello).to.be('world!');
			});
			setTimeout(() => {
				gun2 = Gun({ bob: true }).get('pseudo/merge').put({ hi: 'mars!' });
				gun2.once((value) => {
					expect(value.hi).to.be('mars!');
				});
				setTimeout(() => {
					// connect the two peers
					connect = true;
					pushBtoA('pseudo/merge');
					pushAtoB('pseudo/merge');
					setTimeout(() => {
						gun1.once((value) => {
							expect(value.hello).to.be('world!');
							expect(value.hi).to.be('mars!');
							done.g1 = true;
						});
						gun2.once((value) => {
							expect(value.hello).to.be('world!');
							expect(value.hi).to.be('mars!');
							expect(done.g1).to.be.ok();
							Gun({});
							done();
						});
					}, 10);
				}, 10);
			}, 10);
		});

		it('get map val -> map val', (done) => {
			// Terje's bug
			const gun = Gun(); // we can test GUN locally.
			const passengers = gun.get('passengers').not(function (key) {
				this.put({
					randombob: {
						name: 'Bob',
						location: { lat: '37.6159', lng: '-128.5' },
						direction: '128.2'
					},
					randomfred: {
						name: 'Fred',
						location: { lat: 'f37.6159', lng: 'f-128.5' },
						direction: 'f128.2'
					}
				}).key(key);
			}); // this is now a list of passengers that we will map over.
			const ctx = { n: 0, d: 0, l: 0 };
			passengers.map().once(function (passenger, id) {
				this.map().once((change, field) => {
					if (field == 'name') {
						expect(change).to.be(passenger.name);
						ctx.n++;
					}
					if (field == 'direction') {
						expect(change).to.be(passenger.direction);
						ctx.d++;
					}
					if (field == 'location') {
						delete change._;
						ctx.l++;
						if (passenger.name == 'Bob') {
							expect(change).to.eql({ lat: '37.6159', lng: '-128.5' });
						} else {
							expect(change).to.eql({ lat: 'f37.6159', lng: 'f-128.5' });
						}
					}
					if (ctx.n == 2 && ctx.d == 2 && ctx.l == 2) {
						done();
					}
				});
			});
		});

		it('put map update sub', (done) => {
			const freshGun = Gun();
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
			list.path('a').path('w').put(2);
		});

		it('put map update sub val', (done) => {
			const freshGun = Gun();
			const list = gun.get('map/sub/val');
			list.put({ a: { x: 1 }, b: { y: 1 } });
			list.path('a').path('w').put(2);
			const check = {};
			list.map().once(
				(value, key) => {
					check[key] = value;
					console.log('*************************', key, value);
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

		it('put map update sub val after', (done) => {
			const freshGun = Gun();
			const list = gun.get('map/sub/val/after');
			const check = {};
			list.map().once((value, key) => {
				check[key] = value;
				if (check.a && check.b) {
					setTimeout(() => {
						expect(check.a.x).to.be(1);
						expect(check.b.y).to.be(1);
						expect(check.a.w).to.not.be.ok();
						expect(done.c).to.not.be.ok();
						done();
						done.c = 1;
					}, 400);
				}
			});
			list.put({ a: { x: 1 }, b: { y: 1 } });
			setTimeout(() => {
				list.path('a').path('w').put(2);
			}, 300);
		});

		it('put map update sub val after to', (done) => {
			const freshGun = Gun();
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
			list.path('a').path('w').put(2);
		});

		it('put map simple after', (done) => {
			const freshGun = Gun();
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
			list.path('a').put(2);
		});

		it('put map simple after to', (done) => {
			const freshGun = Gun();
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
				list.path('a').put(2);
			}, 300);
		});

		it('put map', (done) => {
			const gun = Gun();
			const get = gun.get('map/that');
			const put = gun.put({ a: 1, b: 2, c: 3 }).key('map/that');
			get.map((value, key) => {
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
		});

		it('put map before', (done) => {
			const gun = Gun();
			const get = gun.get('map/that/before');
			get.map((value, key) => {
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
			const put = get.put({ a: 1, b: 2, c: 3 });
		});

		it('get map map val', (done) => {
			// Terje's bug
			// we can test GUN locally.
			const gun = Gun();
			const passengers = gun.get('passengers/map').not((key) => {
				gun
					.put({
						randombob: {
							name: 'Bob',
							location: { lat: '37.6159', lng: '-128.5' },
							direction: '128.2'
						}
					})
					.key(key);
			}); // this is now a list of passengers that we will map over.
			const ctx = { n: 0, d: 0, l: 0 };
			passengers
				.map()
				.map()
				.once((value, field) => {
					if (field == 'name') {
						expect(value).to.be(!ctx.n ? 'Bob' : 'Fred');
						ctx.n++;
					}
					if (field == 'direction') {
						expect(value).to.be(!ctx.d ? '128.2' : 'f128.2');
						ctx.d++;
					}
					if (field == 'location') {
						delete value._;
						if (!ctx.l) {
							expect(value).to.eql({ lat: '37.6159', lng: '-128.5' });
						} else {
							expect(value).to.eql({ lat: 'f37.6159', lng: 'f-128.5' });
						}
						ctx.l++;
					}
					if (ctx.n == 2 && ctx.d == 2 && ctx.l == 2) {
						done();
					}
				});
			setTimeout(() => {
				passengers.put({
					randomfred: {
						name: 'Fred',
						location: { lat: 'f37.6159', lng: 'f-128.5' },
						direction: 'f128.2'
					}
				});
			}, 400);
		});

		it('not before map deep after conflict', (done) => {
			const gun = Gun();
			const chain = gun.get('n/b/l/a/c').not((key) => {
				console.log('not', key);
				gun
					.put({
						a: {
							x: 1,
							y: 1
						}
					})
					.key('n/b/l/a/c');
			});
			const check = { a: {}, b: {} };
			let current = 'a';
			chain
				.map()
				.map()
				.once((value, key) => {
					const seenHere = check[current];
					seenHere[key] = value;
					if (check.b && check.b.x && check.b.y) {
						expect(check.a.x).to.be(1);
						expect(check.a.y).to.be(1);
						expect(check.b.x).to.be(1);
						expect(check.b.y).to.be(1);
						done();
					}
				});
			setTimeout(() => {
				current = 'b';
				chain.put({ b: { x: 1, y: 1 } });
			}, 400);
		});

		it('not before map deep after', (done) => {
			const gun = Gun();
			const chain = gun.get('n/b/l/a').not((key) => {
				console.log('not', key);
				gun
					.put({
						a: {
							x: 1,
							y: 1
						}
					})
					.key('n/b/l/a');
			});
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
			}, 400);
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
			console.log(' // TODO: BUG!!! If you make them have the same fields, they do not both iterate.');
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

		it('get users map path path any', (done) => {
			const gun = Gun();
			const check = {};
			gun
				.get('g/n/m/f')
				.map()
				.path('spouse')
				.path('work')
				.any(function (err, value, field) {
					console.log('********', field, value, this);
					check[value.name] = true;
					if (check['ACME INC'] && check['GUN INC']) {
						done();
					}
				});
			gun.put({
				_: { '#': 'g/n/m/f' },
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
						work: {
							name: 'ACME INC'
						}
					}
				}
			});
		});

		it('get users map path path val after', (done) => {
			const gun = Gun();
			gun.put({
				_: { '#': 'g/n/m/f/a' },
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
						work: {
							name: 'ACME INC'
						}
					}
				}
			});
			setTimeout(() => {
				const check = {};
				gun
					.get('g/n/m/f/a')
					.map()
					.path('spouse')
					.path('work')
					.any(function (err, value, field) {
						console.log('********', field, value, this);
						check[value.name] = true;
						if (check['ACME INC'] && check['GUN INC']) {
							done();
						}
					});
			}, 100);
		});

		it('get users map path path any later', (done) => {
			const gun = Gun();
			gun.get('g/n/m/f/l').map().path('spouse').path('work');
			gun.put({
				_: { '#': 'g/n/m/f/l' },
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
						work: {
							name: 'ACME INC'
						}
					}
				}
			});
			setTimeout(() => {
				const work = {};
				console.log('..........', gun);
				return;
				gun
					.get('g/n/m/f')
					.map()
					.path('spouse')
					.path('work')
					.any(function (err, value, field) {
						console.log('********', field, value, this);
						return;
						check[value.name] = true;
						if (check['ACME INC'] && check['GUN INC']) {
							done();
						}
					});
			}, 100);
		});

		it('get graph node field ref', (done) => {
			const gun = Gun();
			gun.put({ data: { a: 1, b: 2 } }, null, 'g/n/f');
			console.debug.i = 1;
			console.log('-----------------');
			gun
				.get('g/n/f')
				.path('data')
				.path('a')
				.any((err, value) => {
					console.log(':D', value, err);
					expect(value).to.be(1);
					done();
				});
		});
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		return;
		it('get map path val', (done) => {
			// Terje's bug
			const gun = Gun();
			const ctx = { l: -1, d: 0 };
			const passengers = gun.get('passengers/path').not(function (key) {
				this.put({
					randombob: {
						name: 'Bob',
						location: { lat: '37.6159', lng: '-128.5' },
						direction: '128.2'
					}
				}).key(key);
			});
			passengers
				.map()
				.path('location.lng')
				.once((value, field) => {
					console.log('******', field, value);
					expect(field).to.be('lng');
					if (ctx.l) {
						expect(value).to.be('-128.5');
					} else {
						expect(value).to.eql('f-128.5');
					}
					ctx.l++;
					if (ctx.l) {
						done();
					}
				});
			setTimeout(() => {
				console.debug.i = 1;
				console.log('-------------------------------------');
				passengers.put({
					randomfred: {
						name: 'Fred',
						location: { lat: 'f37.6159', lng: 'f-128.5' },
						direction: 'f128.2'
					}
				});
			}, 300);
		});

		it('FILT ER FILTER', (done) => {
			const freshGun = Gun();
			const alice = gun.put({});
			const bob = gun.put({ age: 19, name: 'bob' });

			console.debug.i = 1;
			console.log('~~~~~~~~~~~~~~~~~~~~~~~~~');
			(window.ALICE = alice.filter()).path('spouse.name').on((value, key) => {
				console.log('1', key, value);
			});

			alice.put({ age: 24, name: 'alice', spouse: { name: 'carl' } });
			return;
			bob.filter().on((value, key) => {
				console.log('2', key, value);
			});
		});

		it('map path before', (done) => {
			const gun = Gun();
			const chain = gun.put({ a: { x: 1 }, b: { x: 2 }, c: { x: 3 } });
			let count = 0;
			const mapped = chain
				.map()
				.path('x')
				.on((value, key) => {
					console.log('*********************', key, value);
					if (++count === 3 && value === 3) {
						done();
					}
				});
		});

		it('map path', (done) => {
			const gun = Gun();
			const chain = gun.get('map/path/ing');
			let count = 0;
			const mapped = chain
				.map()
				.path('x')
				.on((value, key) => {
					if (++count === 3 && value === 3) {
						done();
					}
				});
			chain.put({ a: { x: 1 }, b: { x: 2 }, c: { x: 3 } });
		});

		it('map path path', (done) => {
			const gun = Gun();
			const chain = gun.get('map/path/path/ing');
			let count = 0;
			const mapped = chain
				.map()
				.path('x.y')
				.on((value, key) => {
					if (++count === 3 && value === 3) {
						done();
					}
				});
			chain.put({ a: { x: { y: 1 } }, b: { x: { y: 2 } }, c: { x: { y: 3 } } });
		});

		it('put path deep val -> path val', (done) => {
			// Terje's bug
			const gun = Gun();
			gun
				.put({ you: { have: { got: { to: { be: { kidding: 'me!' } } } } } })
				.path('you.have.got.to.be')
				.once(function (value, field) {
					expect(value.kidding).to.be('me!');
					this.path('kidding').once((value) => {
						expect(value).to.be('me!');
						done();
					});
				});
		});

		it('get set path put, map path val -> path val', (done) => {
			// Terje's bug
			const gun = Gun();
			const ctx = { l: -1, d: 0 };
			let passengers = gun;
			passengers = passengers.put({ randombob: { name: 'Bob', direction: {} } });
			passengers
				.path('randombob.direction', (err, ok, field) => {})
				.put({ lol: { just: 'kidding', dude: '!' } });
			passengers
				.map()
				.path('direction.lol')
				.once(function (value) {
					this.path('just')
						.once((value) => {
							expect(value).to.be('kidding');
						})
						.back()
						.path('dude')
						.once((value) => {
							expect(value).to.be('!');
							done();
						});
				});
		});

		it('path rel should not slowdown', function (done) {
			let many;
			let diff;
			let prev;
			this.timeout(5000);
			const gun = Gun().put({
				history: {}
			});
			const max = 100;
			const total = 20;
			let largest = -1;
			const gone = {};
			let run = 0;
			gun.path('history').map((entry, index) => {
				// TODO: known bug: `entry` can be missing here.
				++run;
				const i = run + '';
				expect(i).to.be(index + '');
				expect(i).to.be(entry.x + '');
				expect(i).to.be(entry.y + '');
				expect(i).to.be(entry.direction + '');
				expect(entry.axis).to.be.ok();
				expect(entry.direction).to.be.ok();
				if (run > total) {
					if (done.c) {
						return;
					}
					setTimeout(() => {
						done();
						done.c = true;
					}, 20);
				}
				return;
				gone[index] = diff;
				diff = Gun.time.is() - (entry.time || prev);
				largest = largest < diff ? diff : largest;
				expect(diff > max).to.not.be.ok();
			});

			let turns = 0;
			many = setInterval(() => {
				if (turns > total || diff > max + 5) {
					clearTimeout(many);
					return;
					expect(Gun.num.is(diff)).to.be.ok();
					if (done.c) {
						return;
					}
					done();
					done.c = 1;
					return;
				}
				prev = Gun.time.is();
				turns += 1;
				const entry = {
					x: turns,
					y: turns,
					axis: 'y',
					direction: turns,
					time: prev
				};
				const put = {};
				put[turns] = entry;
				gun.put({ history: put });
			}, 1);
		});

		it.skip('paths rel should not slowdown', function (done) {
			let many;
			let turns;
			let diff;
			let prev; // TODO: NEED TO ADD THIS NEW TEST!
			this.timeout(5000);

			const gun = Gun(gunOptions).put({
				history: {}
			});
			const max = 100;
			const total = 100;
			let largest = -1;
			const gone = {};
			gun.path('history').map((entry, index) => {
				// TODO: known bug: `entry` can be missing here.
				gone[index] = diff;
				diff = Gun.time.is() - (entry.time || prev);
				largest = largest < diff ? diff : largest;
				console.log('turn', turns, 'index', index, 'diff', diff, 'largest', largest);
				expect(diff > max).to.not.be.ok();
			});

			turns = 0;
			many = setInterval(() => {
				if (turns > total || diff > max + 5) {
					clearTimeout(many);
					expect(Gun.num.is(diff)).to.be.ok();
					if (done.c) {
						return;
					}
					done();
					done.c = 1;
					return;
				}
				prev = Gun.time.is();
				Gun.log.base = Gun.log.ref = Gun.log.fer = prev;
				const entry = {
					TURN: turns + 1,
					x: 1,
					y: 1,
					axis: 'y',
					direction: 1,
					time: prev
				};
				gun.path(['history', (turns += 1)]).put(entry);
			}, 1);
		});

		it('gun get on, later gun put key', (done) => {
			const gun = Gun();

			const keyC = gun.get('keyC').on((value) => {
				expect(value.hello).to.be('world');
				if (done.done) {
					return;
				}
				done.done = true;
				done();
			});

			setTimeout(() => {
				gun.put({ hello: 'world' }).key('keyC');
			}, 100);
		});

		it('gun get put, sub path put, original val', (done) => {
			// bug from Jesse working on Trace //
			const gun = Gun(gunOptions).get('players');

			gun.put({
				taken: true,
				history: { 0: {}, 1: {} }
			});

			gun.path('history').put(null).back().path('taken').put(false);

			// TODO: BUG! There is a variation of this, where we just do `.val` rather than `gun.val` and `.val` by itself (chained off of the sub-paths) doesn't even get called. :(
			gun.on((players) => {
				// this val is subscribed to the original put and therefore does not get any of the sub-path listeners, therefore it gets called EARLY with the original/old data rather than waiting for the sub-path data to "finish" and then get called.
				expect(players.history).to.be(null);
				expect(players.taken).to.be(false);
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
		});

		it('gun put recursive path slowdown', function (done) {
			let gun2;
			this.timeout(5000);
			const gun = Gun();
			gun.__.opt.wire.put = null;
			function writeSerialized(amount, unused) {
				const now = new Date().getTime();
				let callback;
				for (let i = 1; i <= amount; i++) {
					if (i === amount) {
						callback = function (err, ok) {
							console.log(amount + 'ops: ' + (new Date().getTime() - now) / 1000 + 's');
						};
					}
					Gun.ify({
						deeply: {
							nested: i
						}
					})(callback);
				}
				return new Date().getTime() - now;
			}
			writeSerialized(1000, true);

			gun2 = Gun();
			gun2.__.opt.wire.put = null;
			function writeWithApi(amount, isLast) {
				const now = new Date().getTime();
				let callback;
				for (let i = 1; i <= amount; i++) {
					if (i === amount) {
						callback = function () {
							console.log(amount + ' API ops: ' + (new Date().getTime() - now) / 1000 + 's');
							if (isLast) {
								done();
							}
						};
					}
					gun2.put(
						{
							deeply: {
								nested: i
							}
						},
						callback
					);
				}
				return new Date().getTime() - now;
			}
			Gun.log.start = Gun.time.is();
			writeWithApi(1);
			// TODO: BUG! Interesting! If you add another 0 it causes a stack overflow! If I make Gun.time.now() not recurse then it runs but takes 4x as long. Even on the 10k ops there seems to be about a 4x overhead with the API versus raw serializer.
			writeWithApi(1000);
			writeWithApi(1, true);
		});

		it('choke time.now by using a while loop', () => {
			let i = 10; // 100000 operations overflow the stack.
			while (--i) {
				Gun.time.now();
			}
		});
		it('gun get empty set, path not -> this put', (done) => {
			// Issue #99 #101, bug in survey and trace game.
			const test = { c: 0 };
			const gun = Gun();
			const game = gun.get('some/not/yet/set/put/thing').not((key) => {
				gun.put({ alias: {} }).key(key);
			});
			const playerChain = game.path('alias').on(function (value) {
				if (!done.put) {
					return;
				}
				expect(value).to.not.be(undefined);
				expect(value.a).to.be('b');
				const soul = Gun.node.soul(value);
				const self = this;
				if (done.c) {
					return;
				}
				done();
				done.c = 1;
			});
			setTimeout(() => {
				done.put = true;
				playerChain.put({ a: 'b' });
			}, 100);
		});

		it('gun get empty set path empty later path put multi', (done) => {
			let path; // Issue #99 #101, bug in survey and trace game.
			done.c = 0;
			const gun = Gun();
			const data = gun.get('some/not/yet/set/put/thing/2');
			path = data.path('sub');
			function putLater(value, delay, isLast) {
				setTimeout(() => {
					path.put(value, (err, ok) => {
						expect(err).to.not.be.ok();
						done.c++;
						if (isLast && done.c >= 3) {
							done();
						}
					});
				}, delay || 10);
			}
			putLater({ on: 'bus', not: 'transparent' });
			putLater({ on: null, not: 'torrent' }, 200);
			putLater({ on: 'sub', not: 'parent' }, 250, true);
		});

		it('ToDo', (done) => {
			// Simulate ToDo app!
			const gun = Gun().get('example/todo/data');
			gun.on((value) => {
				if (done.done) {
					return;
				}
				if (done.clear) {
					done.done = true;
					expect(value[done.id]).to.not.be.ok();
					return done();
				}
				delete value._;
				Gun.obj.map(value, (value, field) => {
					return (done.id = field);
				});
				expect(value[done.id]).to.be('groceries');
			});
			setTimeout(() => {
				// form submit
				gun.path('random1').put('groceries');
				setTimeout(() => {
					// clear off element
					done.clear = true;
					gun.path(done.id).put(null);
				}, 100);
			}, 200);
		});

		it('gun put null path on put sub object', (done) => {
			// consensus4's bug
			done.c = 1;
			const gun = Gun();
			const game = gun.put({ board: null, teamA: null, teamB: null, turn: null }).key('the/game');
			game.path('board').on((board, field) => {
				expect(field).to.be('board');
				if (done.c === 1) {
					expect(board).to.not.be.ok();
				}
				if (done.c === 2) {
					if (!board[11] || !board[22] || !board[33]) {
						return;
					}
					done.c++;
					delete board._;
					expect(board).to.be.eql({ 11: ' ', 22: ' ', 33: 'A' });
					done();
				}
			});
			setTimeout(() => {
				done.c++;
				game.put({ board: { 11: ' ', 22: ' ', 33: 'A' } });
			}, 100);
		});

		it('get init put map -> put, foreach gun path map', (done) => {
			let playerChain; // replicate Jesse's Trace game bug
			done.c = 0;
			const gun = Gun(gunOptions)
				.opt({ init: true })
				.get('players')
				.init()
				.put(
					{
						0: {
							num: 0
						},
						1: {
							num: 1
						},
						2: {
							num: 2
						},
						3: {
							num: 3
						}
					},
					(err, ok) => {
						expect(done.c++).to.be(0);
					}
				)
				.once((player) => {
					done.p = Gun.node.soul(player);
					done.m = Gun.val.link.is(player[0]);
					expect(Gun.val.link.is(player[0])).to.be.ok();
					expect(Gun.val.link.is(player[1])).to.be.ok();
					expect(Gun.val.link.is(player[2])).to.be.ok();
					expect(Gun.val.link.is(player[3])).to.be.ok();
				});

			const players = [];
			gun.map(function (player, number) {
				players[number] = player;
				players[number].history = [];
				if (!player.taken && !playerChain) {
					this.put(
						{
							taken: true,
							history: {
								0: { x: 1, y: 2 }
							}
						},
						(err, ok) => {}
					);
					playerChain = number;
				}
			});

			Gun.list.map([0, 1, 2, 3], (player, number) => {
				number = number - 1;
				gun.path(number + '.history').map((entry, logNum) => {
					done.c++;
					players[number].history[logNum] = entry;
					expect(entry.x).to.be(1);
					expect(entry.y).to.be(2);
					setTimeout(() => {
						expect(done.c).to.be(2);
						done();
					}, 100);
				});
			});
		});

		it('gun get path empty val', (done) => {
			// flip flop bug
			done.c = 0;

			const gun = Gun(gunOptions);
			const game = gun.get('game1/players');
			const playerChain = game.path('player1').once((value) => {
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

		it('gun get path empty on', (done) => {
			done.c = 0;

			const gun = Gun(gunOptions);
			const game = gun.get('game2/players');
			const playerChain = game.path('player2').on((value) => {
				if (!done.c) {
					done.fail = true;
				}
				expect(done.fail).to.not.be.ok();
				expect(value).to.not.be(undefined);
				// it is okay if ON gets called many times, this protects against that.
				if (done.done || !value.x || !value.y) {
					return;
				}
				// TODO: although it would be nice if we could minimize the amount of duplications. (may not happen to after 1.0.0)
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

		it('gun get path empty not', (done) => {
			let undef;
			const gun = Gun(gunOptions).opt({ init: true });
			const game = gun.get('game3/players').init();
			const playerChain = game.path('player3').not((field) => {
				expect(field).to.be('player3');
				done();
			});
		});

		it('gun get path empty init', (done) => {
			let undef;
			const gun = Gun(gunOptions).opt({ init: true });
			const game = gun.get('game4/players').init();
			const playerChain = game
				.path('player4')
				.init()
				.path('alias')
				.init()
				.put({ oh: 'awesome' })
				.once((value, field) => {
					expect(value.oh).to.be('awesome');
					expect(field).to.be('alias');
					done();
				});
		});

		it('no invalid graph', (done) => {
			const gun = Gun({
				wire: {
					put: function (graph) {
						expect(Gun.is.graph(graph)).to.be.ok();
						if (done.c) {
							return;
						}
						if (done.on) {
							done();
							done.c = 1;
						}
					}
				}
			}).get('example/todo/data/graph');
			gun.on((value) => {
				done.on = true;
			});
			setTimeout(() => {
				gun.path(Gun.text.random()).put('hoorah');
			}, 100);
		});

		it('no undefined field', (done) => {
			const gun = Gun();
			const chat = gun.get('example/chat/data/graph/field').not((key) => {
				gun.put({ 1: { who: 'Welcome', what: 'to the chat app!', when: 1 } }).key(key);
			});
			chat.map().once((value, field) => {
				expect(field).to.be.ok();
				expect(value.who).to.be.ok();
				expect(value.when).to.be.ok();
				expect(value.what).to.be.ok();
				if (done.c >= 2) {
					return;
				}
				if (done.c === 1) {
					done();
				}
				done.c = done.c || 0;
				done.c += 1;
			});
			setTimeout(() => {
				const msg = {};
				msg.when = Gun.time.is();
				msg.what = 'lol!';
				msg.who = 'Alice';
				chat.path(msg.when + '_' + Gun.text.random(4)).put(msg);
			}, 100);
		});
		it('simulate chat app', (done) => {
			const server = Gun();
			const gunOptions = {
				wire: {
					put: function (graph, callback) {
						Gun.union(server, graph);
						callback(null);
					},
					get: function (lex, callback) {
						setTimeout(() => {
							const soul = lex['#'];
							const graph = server.__.graph;
							if (!graph[soul]) {
								callback(null);
								callback(null, {});
								return;
							}
							const node = graph[soul];
							callback(null, node);
							callback(null, Gun.is.node.ify({}, soul));
							callback(null, {});
						}, 5);
					}
				}
			};
			const gun = Gun(gunOptions);
			const chat = gun.get('example/chat/data/graph/field').not((key) => {
				gun.put({ 1: { who: 'Welcome', what: 'to the chat app!', when: 1 } }).key(key);
			});
			chat.map().once((value, field) => {
				expect(field).to.be.ok();
				expect(value.who).to.be.ok();
				expect(value.when).to.be.ok();
				expect(value.what).to.be.ok();
			});
			setTimeout(() => {
				const gun2 = Gun(gunOptions);
				const chat2 = gun2.get('example/chat/data/graph/field').not((key) => {
					gun2.put({ 1: { who: 'Welcome', what: 'to the chat app!', when: 1 } }).key(key);
				});
				chat2.map().once((value, field) => {
					expect(field).to.be.ok();
					expect(value.who).to.be.ok();
					expect(value.when).to.be.ok();
					expect(value.what).to.be.ok();
					done();
				});
			}, 100);
		});

		it.skip('gun path via gun path', (done) => {
			// TODO: Future feature?
			const gun = Gun();
			const book = gun.put({ name: 'Potato Cooking' });
			const author = gun.put({ name: 'Bob Bobson' });
			author.path(book.path('name')).put(book);
		});

		it('gun set', (done) => {
			const gun = Gun();
			const users = gun.get('users/s');
			const alice = gun.put({ name: 'alice', birth: Math.random() }).key('person/alice');
			const bob = gun.put({ name: 'bob', birth: Math.random() }).key('person/bob');
			const carl = gun.put({ name: 'carl', birth: Math.random() }).key('person/carl');
			const dave = gun.put({ name: 'dave', birth: Math.random() }).key('person/dave');

			// Test set with new object
			const alan = users.set({ name: 'alan', birth: Math.random() }).key('person/alan');
			alan.once((alan) => {
				// Test set with node
				dave.path('friends').set(alan);
			});

			users.set(alice);
			users.set(bob);
			users.set(carl);
			users.set(dave);

			alice.path('friends').set(bob).back().set(carl);
			bob.path('friends').set(alice);
			dave.path('friends').set(alice).back().set(carl);

			const team = gun.get('team/lions').put({ name: 'Lions' });
			team.path('members').set(alice);
			team.path('members').set(bob);
			team.path('members').set(alan); // Test set with set

			alice.path('team').put(team);
			bob.path('team').put(team);

			dave
				.path('friends')
				.map()
				.path('team.members')
				.map()
				.once((member) => {
					if (member.name === 'alice') {
						done.alice = true;
					} else if (member.name === 'bob') {
						done.bob = true;
					} else if (member.name === 'alan') {
						done.alan = true;
					} else {
						expect(member).to.not.be.ok();
					}
					if (done.alice && done.bob && done.alan) {
						setTimeout(() => {
							done();
						}, 10);
					}
				});
		});

		it('get context', (done) => {
			// TODO: this randomly caused errors, reason unknown.
			const gun = Gun();
			const ref = gun.get('ctx/lol').get('ctx/foo').put({ hello: 'world' });
			gun.get('ctx/lol').once((implicit) => {
				done.fail = true;
				expect(implicit).to.not.be.ok();
			});
			gun.get('ctx/lol').not(() => {
				done.please = true;
			});
			gun.get('ctx/foo').once((data) => {
				expect(data.hello).to.be('world');
				expect(done.fail).to.not.be.ok();
				expect(done.please).to.be.ok();
				done();
			});
		});

		it.skip('chaining val', (done) => {
			// Not implemented yet!
			const gun = Gun();
			gun.get('users/cv').set(gun.put({ name: 'alice' }));
			gun.get('users/cv').set(gun.put({ name: 'bob' }));
			gun
				.get('users/cv')
				.once()
				.map((person) => {
					if (person.name === 'alice') {
						done.alice = true;
					}
					if (person.name === 'bob') {
						done.bob = true;
					}
					if (person.name === 'carl') {
						done.carl = true;
					}
				});
			gun.get('users/cv').set(gun.put({ name: 'carl' }));
			setTimeout(() => {
				console.log('wha?', done.alice, done.bob, done.carl);
				expect(done.alice).to.be.ok();
				expect(done.bob).to.be.ok();
				expect(done.carl).to.not.be.ok();
				done();
			}, 10);
		});

		it.skip('Deep async change not updating', (done) => {
			// Issue #167 TODO: NEEDS TO BE ADDED TO 0.5 BRANCH!
			// object nested three layers deep
			// must be at least three layers
			const obj = { 1: { 2: { data: false } } };

			// define gun and place the deep object
			gun = Gun().get('deep change').put(obj);

			// listen for changes
			Gun.log.debug = 1;
			console.log('------------------');
			gun.path('1.2.data').on((data) => {
				console.log('??????', data);
				if (data) {
					// gun will never receive the "true" update
					done();
				}
			});

			// asynchronously set data
			// synchronous deviations will succeed
			setTimeout(() => {
				obj[1][2].data = true;
				gun.put(obj);
			}, 50);
		});

		it('should allow more than 2 items depthwise', (done) => {
			// Issue #186
			const gun = Gun();
			const list = gun.get('list');
			// create a list two layers deep
			list.put({
				depth: 1,
				next: {
					depth: 2
				}
			});

			// append a third item
			list.path('next').put({
				to: {
					depth: 3
				}
			});
			setTimeout(() => {
				// try to read the third item
				list.path('next.to').once(() => {
					// TODO: BUG! If this is 'next.next' as with the data, then it fails.
					done();
				});
			}, 100);
		});

		it('Batch put status update not save', (done) => {
			// TODO: ADD TO 0.5 BRANCH. Stefdv's bug.
			const obj = {
				a: 1,
				b: 2,
				c: 3,
				d: 4,
				e: 5,
				f: 6,
				g: 7,
				h: 8,
				i: 9,
				j: 10,
				k: 11,
				l: 12,
				m: 13,
				n: 14,
				o: 15,
				p: 16,
				q: 17,
				r: 18,
				s: 19,
				t: 20
			};

			const bsmi = {
				group1: {
					item1: {
						10: Gun.obj.copy(obj)
					}
				}
			};

			const gun = Gun();
			const BSMI = gun.get('bsmi').put(bsmi);

			// path is <group><itemId><powerRail>
			//BSMI  is a set  holding all items
			const allPaths = ['group1.item1.10'];
			allPaths.forEach((path) => {
				BSMI.path(path).put({ status: false });
			});
			setTimeout(() => {
				BSMI.path(allPaths[0]).once((item, key, msg) => {
					expect(item.a).to.be(1);
					expect(item.b).to.be(2);
					expect(item.c).to.be(3);
					expect(item.d).to.be(4);
					expect(item.e).to.be(5);
					expect(item.f).to.be(6);
					expect(item.g).to.be(7);
					expect(item.h).to.be(8);
					expect(item.i).to.be(9);
					expect(item.j).to.be(10);
					expect(item.k).to.be(11);
					expect(item.l).to.be(12);
					expect(item.m).to.be(13);
					expect(item.n).to.be(14);
					expect(item.o).to.be(15);
					expect(item.p).to.be(16);
					expect(item.q).to.be(17);
					expect(item.r).to.be(18);
					expect(item.s).to.be(19);
					expect(item.t).to.be(20);
					expect(item.status).to.be(false);
					done();
				});
			}, 100);
		});

		it("Don't put on parents", (done) => {
			// TODO: ADD TO 0.5 BRANCH! // Another Stefdv find.
			const test = gun.get('test');
			test.path('try.this.at.lvl4').put({ msg: 'hoi' });
			test.once((node, key) => {
				delete node._;
				expect(Gun.obj.empty(node, 'try')).to.be.ok();
				node = Gun.obj.copy(gun.__.graph[Gun.val.link.is(node.try)]);

				delete node._;
				expect(Gun.obj.empty(node, 'this')).to.be.ok();
				node = Gun.obj.copy(gun.__.graph[Gun.val.link.is(node.this)]);

				delete node._;
				expect(Gun.obj.empty(node, 'at')).to.be.ok();
				node = Gun.obj.copy(gun.__.graph[Gun.val.link.is(node.at)]);

				delete node._;
				expect(Gun.obj.empty(node, 'lvl4')).to.be.ok();
				node = Gun.obj.copy(gun.__.graph[Gun.val.link.is(node.lvl4)]);

				delete node._;
				expect(Gun.obj.empty(node, 'msg')).to.be.ok();
				expect(node.msg).to.be('hoi');
				done();
			});
		});

		it('Deep not fails to fire', (done) => {
			// @d3x0r's bug!
			const gun = Gun().get('org.d3x0r.voxelarium.local.' + Gun.text.random());

			const player = gun.path('player');

			player
				.path('id')
				.not(() => {
					done.not = true;
					const id = 'fluffy';
					const world = 0;
					player.path('id').put(id);
					player.path('world_id').put(world);
				})
				.once((data) => {
					expect(done.not).to.be.ok();
					expect(data).to.be('fluffy');
					done();
				});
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
		it('err', function (done) {
			let localStorage;
			this.timeout(9000);
			localStorage = localStorage || { clear: function () {} };
			localStorage.clear();
			const gun = Gun();
			const text = String.random(1024 * 1024 * 6);
			gun.put({ i: text }, (ack) => {
				const err = ack.err;
				const ok = ack.ok;
				if (done.c) {
					return;
				}
				if (!err) {
					return done();
				}
				const text =
					'If you are seeing this message, it means the localStorage error was caught successfully rather than it crashing and stopping replication to peers. Also, the error is now reported back to you via the put callback. Here it is!';
				localStorage.clear();
				done();
				done.c = 1;
			});
		});
		it('ack', function (done) {
			let localStorage;
			this.timeout(9000);
			localStorage = localStorage || { clear: function () {} };
			localStorage.clear();
			const gun = Gun();
			let i = 999;
			const obj = {};
			while (--i) {
				obj[i] = String.random(99);
			}
			gun.get('lSack').put(obj, (ack) => {
				done();
				done.c = 1;
			});
		});
	});

	describe('Streams', () => {
		let ctx;
		console.log('TODO: BUG! Upgrade UNION tests to new internal API!');
		return;
		const gun = Gun();
		const openGun = function () {
			return Gun({ wire: { get: ctx.get } });
		};
		ctx = { gen: 9, extra: 100, network: 2 };

		it('prep hook', function (done) {
			let ref;
			this.timeout(ctx.gen * ctx.extra);
			const peer = Gun();
			ctx.get = function (key, callback) {
				let count = 0;
				callback = callback || function () {};
				key = key['#'];
				if (key !== 'big') {
					return callback(null);
				}
				setTimeout(function badNetwork() {
					count += 1;
					const soul = Gun.node.soul(ref);
					const graph = {};
					const data = { _: { '#': soul, '>': {} } };
					if (!ref['f' + count]) {
						callback(null, data);
						return callback(null, {});
					}
					data._[Gun._.state]['f' + count] = ref._[Gun._.state]['f' + count];
					data['f' + count] = ref['f' + count];
					callback(null, data);
					setTimeout(badNetwork, ctx.network);
				}, ctx.network);
			};
			ctx.get.fake = {};
			for (let i = 1; i < ctx.gen + 1; i++) {
				ctx.get.fake['f' + i] = i;
				ctx.length = i;
			}
			ctx.get.fake = Gun.is.node.ify(ctx.get.fake, 'big');
			const big = peer.put(ctx.get.fake).once((value) => {
				ref = value;
				ctx.get({ '#': 'big' }, (err, graph) => {
					if (Gun.obj.empty(graph)) {
						done();
					}
				});
				gun.opt({ wire: { get: ctx.get } });
			});
		});

		it('map chain', (done) => {
			const set = gun.put({ a: { here: 'you' }, b: { go: 'dear' }, c: { sir: '!' } });
			set.map().once((value, field) => {
				if (value.here) {
					done.a = value.here;
					expect(value.here).to.be('you');
				}
				if (value.go) {
					done.b = value.go;
					expect(value.go).to.be('dear');
				}
				if (value.sir) {
					done.c = value.sir;
					expect(value.sir).to.be('!');
				}
				if (done.a && done.b && done.c) {
					done();
				}
			});
		});

		it('map chain path', (done) => {
			const set = gun.put({
				a: { name: 'Mark', pet: { coat: 'tabby', name: 'Hobbes' } },
				b: { name: 'Alice', pet: { coat: 'calico', name: 'Cali' } },
				c: { name: 'Bob', pet: { coat: 'tux', name: 'Casper' } }
			});
			set
				.map()
				.path('pet')
				.once((value, field) => {
					if (value.name === 'Hobbes') {
						done.hobbes = value.name;
						expect(value.name).to.be('Hobbes');
						expect(value.coat).to.be('tabby');
					}
					if (value.name === 'Cali') {
						done.cali = value.name;
						expect(value.name).to.be('Cali');
						expect(value.coat).to.be('calico');
					}
					if (value.name === 'Casper') {
						done.casper = value.name;
						expect(value.name).to.be('Casper');
						expect(value.coat).to.be('tux');
					}
					if (done.hobbes && done.cali && done.casper) {
						done();
					}
				});
		});

		it('get big on', function (done) {
			this.timeout(ctx.gen * ctx.extra);
			const test = { c: 0, last: 0 };
			openGun()
				.get('big')
				.on((value) => {
					if (test.done) {
						return console.log('hey yo! you got duplication on your ons!');
					}
					delete value._;
					if (value['f' + (test.last + 1)]) {
						test.c += 1;
						test.last += 1;
					}
					const obj = {};
					for (let i = 1; i < test.c + 1; i++) {
						obj['f' + i] = i;
					}
					expect(value).to.eql(obj);
					if (test.c === ctx.length) {
						test.done = true;
						done();
					}
				});
		});

		it('get big on delta', function (done) {
			this.timeout(ctx.gen * ctx.extra);
			const test = { c: 0, seen: {} };
			openGun()
				.get('big')
				.on((value) => {
					delete value._;
					if (test.seen['f' + test.c]) {
						return;
					}
					test.seen['f' + test.c] = true;
					test.c += 1;
					const obj = {};
					obj['f' + test.c] = test.c;
					expect(value).to.eql(obj);
					if (test.c === ctx.length) {
						done();
					}
				}, true);
		});

		it('get val', function (done) {
			this.timeout(ctx.gen * ctx.extra);
			openGun()
				.get('big')
				.once((value) => {
					delete value._;
					expect(value.f1).to.be(1);
					expect(value['f' + ctx.length]).to.be(ctx.length);
					const raw = Gun.obj.copy(ctx.get.fake);
					delete raw._;
					expect(value).to.be.eql(raw);
					Gun.log.debug = 0;
					done();
				});
		});

		it('get big map val', function (done) {
			this.timeout(ctx.gen * ctx.extra);
			const test = { c: 0, seen: {} };
			openGun()
				.get('big')
				.map()
				.once((value, field) => {
					if (test.seen[field]) {
						return;
					}
					test.seen[field] = true;
					delete value._;
					expect(field).to.be('f' + (test.c += 1));
					expect(value).to.be(test.c);
					if (test.c === ctx.length) {
						done();
					}
				});
		});

		it('val emits all data', (done) => {
			// bug in chat app
			const chat = Gun()
				.get('example/chat/data')
				.not(function () {
					this.put({ 1: { who: 'Welcome', what: 'to the chat app!', when: 0 } }).key('example/chat/data');
				});
			chat.put({ random1: { who: 'mark', what: '1', when: 1 } });
			chat.put({ random2: { who: 'mark', what: '2', when: 2 } });
			chat.put({ random3: { who: 'mark', what: '3', when: 3 } });
			chat.put({ random4: { who: 'mark', what: '4', when: 4 } });
			chat.put({ random5: { who: 'mark', what: '5', when: 5 } });
			const seen = { 1: false, 2: false, 3: false, 4: false, 5: false };
			setTimeout(() => {
				chat
					.map((value) => {})
					.once((msg, field) => {
						msg = Gun.obj.copy(msg);
						if (msg.what) {
							expect(msg.what).to.be.ok();
							seen[msg.when] = true;
						}
						if (
							!Gun.obj.map(seen, (wasSeen) => {
								if (!wasSeen) {
									return true;
								}
							})
						) {
							done();
						}
					});
			}, 100);
		});
	});
});
