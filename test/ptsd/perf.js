(function () {
	// Micro-benchmarks behind GUN's performance choices, run in the browser by test/ptsd/ptsd.html (needs ptsd.js).
	// PTSD = "Performance Testing Stress/Speed/Style/Superior/... Development".
	//
	// stool.setup() takes the shared setup code and stool.add() one case each. Both are passed on as SOURCE TEXT, so
	// the locals declared directly in the setup function (gun, ok, data, f1, ...) are the variables the cases use:
	// renaming one means renaming it in every case as well.
	//
	// A bare `return;` switches off everything below it; move it down to run the older cases.

	// Start at the bottom and read up: the oldest experiments, and the notes on what they showed, come last.
	window.i = 1;
	if (!this.stool) {
		return;
	}
	setTimeout(() => {
		stool.run();
	}, 1);
	stool.setup(
		(window.setup = function () {
			let gun;
			const list = [1, 2, 3];
			const add = function (a, b) {
				return a + b;
			};
			const addprop = function (a, b) {
				return a.num + b.num;
			};
			const pos = { lat: Math.random(), lng: Math.random(), i };
			const f1 = function (a) {
				return a;
			};
			const f2 = function (a, b) {
				return b;
			};
			const f3 = function (a, b) {
				return a + b;
			};
			const f4 = function (a, b) {
				return b + a;
			};
			const f5 = function (a, b, c) {
				return a + b + c;
			};
			const g = (window.g = window.g || Gun());
			const on = Gun.on;
			on('data', (message) => {
				message.a = false;
			});
			on('data', (message) => {
				message.b++;
			});
			on('data', (message) => {
				message.c = 'Hi!';
			});
			on('data', (message) => {});
			const obj = { a: true, b: 1, c: 'Hello world!' };
			const data = { users: { 1: { where: { lat: Math.random(), lng: Math.random(), i: 1 } } } };

			const any = function (err, node) {};
			const ok = function (node, field) {};
			const err = function (err) {
				console.log(err);
			};
			function fn() {}

			function Thing() {
				this._ = {};
			}
			Thing.prototype.get = function (lex) {
				const gun = this;
				const context = gun._;
				return gun;
			};
			Thing.prototype.on = function (callback) {
				const gun = this;
				const context = gun._;
				if (context.cache) {
				}
				return gun;
			};
			const thing = new Thing();

			// The CHAIN... classes below are successive prototypes of the GUN chain API, each adding one feature to the one
			// before it. The notes with the (disabled) "chain ..." cases near the end record what each step cost.
			function CHAIN() {}
			CHAIN.chain = CHAIN.prototype;
			CHAIN.chain.get = function () {
				return this;
			};
			CHAIN.chain.path = function () {
				return this;
			};
			CHAIN.chain.put = function () {
				return this;
			};
			const chain = new CHAIN();

			function CHAIN2() {}
			CHAIN2.chain = CHAIN2.prototype;
			CHAIN2.chain.get = function (soul, callback, opt) {
				return this;
			};
			CHAIN2.chain.path = function (field, callback, opt) {
				return this;
			};
			CHAIN2.chain.put = function (data, callback, opt) {
				return this;
			};
			const chain2 = new CHAIN2();

			function CHAIN3() {}
			CHAIN3.chain = CHAIN3.prototype;
			CHAIN3.chain.get = function (soul, callback, opt) {
				this._ = { soul };
				return this;
			};
			CHAIN3.chain.path = function (field, callback, opt) {
				this._ = { field };
				return this;
			};
			CHAIN3.chain.put = function (data, callback, opt) {
				this._ = { put: data };
				return this;
			};
			const chain3 = new CHAIN3();

			function CHAIN4() {
				this._ = {
					soul: undefined,
					field: undefined
				};
			}
			CHAIN4.chain = CHAIN4.prototype;
			CHAIN4.chain.get = function (soul, callback, opt) {
				this._.soul = soul;
				return this;
			};
			CHAIN4.chain.path = function (field, callback, opt) {
				this._.field = field;
				return this;
			};
			CHAIN4.chain.put = function (data, callback, opt) {
				this._.put = data;
				return this;
			};
			const chain4 = new CHAIN4();

			function noop() {}
			function CHAIN5() {
				this._ = {
					soul: undefined,
					field: undefined
				};
				//this.back = this; // compare against CHAIN6!
			}
			CHAIN5.constructor = CHAIN5;
			CHAIN5.chain = CHAIN5.prototype;
			CHAIN5.chain.chain = function () {
				const chain = new CHAIN5();
				chain.back = this;
				return chain;
			};
			CHAIN5.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				chain._.soul = soul;
				return chain;
			};
			CHAIN5.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				chain._.field = field;
				return chain;
			};
			CHAIN5.chain.put = function (data, callback, opt) {
				this._.put = data;
				return this;
			};
			const chain5 = new CHAIN5();

			function noop() {}
			function CHAIN6() {
				this._ = {
					soul: undefined,
					field: undefined
				};
				this.back = this; // compare against CHAIN5!
			}
			CHAIN6.constructor = CHAIN6;
			CHAIN6.chain = CHAIN6.prototype;
			CHAIN6.chain.chain = function () {
				const chain = new CHAIN6();
				chain.back = this;
				return chain;
			};
			CHAIN6.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				chain._.soul = soul;
				return chain;
			};
			CHAIN6.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				chain._.field = field;
				return chain;
			};
			CHAIN6.chain.put = function (data, callback, opt) {
				this._.put = data;
				return this;
			};
			const chain6 = new CHAIN6();

			function noop() {}
			function CHAIN7() {
				this._ = {
					soul: undefined,
					field: undefined
				};
			}
			CHAIN7.constructor = CHAIN7;
			CHAIN7.chain = CHAIN7.prototype;
			CHAIN7.chain.chain = function () {
				const chain = new CHAIN7();
				chain.back = this;
				return chain;
			};
			CHAIN7.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				chain._.soul = soul;
				return chain;
			};
			CHAIN7.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				chain._.field = field = '' + field;
				return chain;
			};
			CHAIN7.chain.put = function (data, callback, opt) {
				this._.put = data;
				return this;
			};
			const chain7 = new CHAIN7();

			function noop() {}
			function CHAIN8() {
				this._ = {
					soul: undefined,
					field: undefined,
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAIN8.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAIN8.constructor = CHAIN8;
			CHAIN8.chain = CHAIN8.prototype;
			CHAIN8.chain.chain = function () {
				const chain = new CHAIN8();
				chain.back = this;
				return chain;
			};
			CHAIN8.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				chain._.soul = soul;
				return chain;
			};
			CHAIN8.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				chain._.field = field = '' + field;
				return chain;
			};
			CHAIN8.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAIN8.state();
				return chain;
			};
			const chain8 = new CHAIN8();

			function noop() {}
			function CHAIN9() {
				this._ = {
					soul: undefined,
					field: undefined
				};
			}
			CHAIN9.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAIN9.constructor = CHAIN9;
			CHAIN9.chain = CHAIN9.prototype;
			CHAIN9.chain.chain = function () {
				const chain = new CHAIN9();
				chain.back = this;
				return chain;
			};
			CHAIN9.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				chain._.soul = soul;
				return chain;
			};
			CHAIN9.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				chain._.field = field = '' + field;
				return chain;
			};
			function PUT() {
				this.data = undefined;
				this.state = undefined;
			}
			CHAIN9.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = (this._.put = new PUT());
				put.data = data;
				put.state = CHAIN9.state();
				return chain;
			};
			const chain9 = new CHAIN9();

			function noop() {}
			function CHAINA1() {
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAINA1.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA1.constructor = CHAINA1;
			CHAINA1.chain = CHAINA1.prototype;
			CHAINA1.chain.chain = function () {
				const chain = new CHAINA1();
				chain.back = this;
				return chain;
			};
			CHAINA1.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA1.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				return chain;
			};
			CHAINA1.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA1.state();
				return chain;
			};
			const chaina1 = new CHAINA1();

			function noop() {}
			function CHAINA2() {
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAINA2.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA2.constructor = CHAINA2;
			CHAINA2.chain = CHAINA2.prototype;
			CHAINA2.chain.chain = function () {
				const chain = new CHAINA2();
				chain.back = this;
				return chain;
			};
			CHAINA2.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA2.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const parentLex = this._.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				if (!parentLex.field) {
					lex.soul = parentLex.soul;
				}
				return chain;
			};
			CHAINA2.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA2.state();
				return chain;
			};
			const chaina2 = new CHAINA2();

			function noop() {}
			function CHAINA3() {
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAINA3.get = function (lex, callback) {};
			CHAINA3.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3.constructor = CHAINA3;
			CHAINA3.chain = CHAINA3.prototype;
			CHAINA3.chain.chain = function () {
				const chain = new CHAINA3();
				chain.__ = this.__ = this.__ || this._;
				chain.back = this;
				return chain;
			};
			CHAINA3.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA3.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const parentLex = this._.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				if (!parentLex.field) {
					lex.soul = parentLex.soul;
				}
				return chain;
			};
			CHAINA3.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA3.state();
				return chain;
			};
			const chaina3 = new CHAINA3();

			function noop() {}
			function CHAINA3A() {
				if (!(this instanceof CHAINA3A)) {
					return new CHAINA3A();
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAINA3A.is = function (chain) {
				return chain instanceof CHAINA3A;
			};
			CHAINA3A.get = function (lex, callback) {};
			CHAINA3A.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3A.constructor = CHAINA3A;
			CHAINA3A.chain = CHAINA3A.prototype;
			CHAINA3A.chain.chain = function () {
				const chain = new CHAINA3A();
				chain.__ = this.__ = this.__ || this._;
				chain.back = this;
				return chain;
			};
			CHAINA3A.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA3A.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const parentLex = this._.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				if (!parentLex.field) {
					lex.soul = parentLex.soul;
				}
				return chain;
			};
			CHAINA3A.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA3A.state();
				return chain;
			};
			const chaina3a = CHAINA3A();

			function noop() {}
			function CHAINA3B() {
				if (!CHAINA3B.is(this)) {
					return new CHAINA3B();
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAINA3B.is = function (chain) {
				return chain instanceof CHAINA3B;
			};
			CHAINA3B.get = function (lex, callback) {};
			CHAINA3B.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3B.constructor = CHAINA3B;
			CHAINA3B.chain = CHAINA3B.prototype;
			CHAINA3B.chain.chain = function () {
				const chain = new CHAINA3B();
				chain.__ = this.__ = this.__ || this._;
				chain.back = this;
				return chain;
			};
			CHAINA3B.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA3B.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const parentLex = this._.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				if (!parentLex.field) {
					lex.soul = parentLex.soul;
				}
				return chain;
			};
			CHAINA3B.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA3B.state();
				return chain;
			};
			const chaina3b = CHAINA3B();

			function noop() {}
			function CHAINA3C(parent) {
				if (!(this instanceof CHAINA3C)) {
					return new CHAINA3C(parent);
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
			}
			CHAINA3C.is = function (chain) {
				return chain instanceof CHAINA3C;
			};
			CHAINA3C.get = function (lex, callback) {};
			CHAINA3C.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3C.constructor = CHAINA3C;
			CHAINA3C.chain = CHAINA3C.prototype;
			CHAINA3C.chain.opt = function () {
				const chain = this;
				return chain;
			};
			CHAINA3C.chain.chain = function () {
				const chain = new CHAINA3C(this);
				chain.__ = this.__ = this.__ || this._;
				chain.back = this;
				return chain;
			};
			CHAINA3C.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA3C.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const parentLex = this._.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				if (!parentLex.field) {
					lex.soul = parentLex.soul;
				}
				return chain;
			};
			CHAINA3C.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA3C.state();
				return chain;
			};
			const chaina3c = CHAINA3C();

			function noop() {}
			function CHAINA3D(parent) {
				if (!(this instanceof CHAINA3D)) {
					return new CHAINA3D(parent);
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					}
				};
				if (!(parent instanceof CHAINA3D)) {
					this.opt(parent);
				}
			}
			CHAINA3D.is = function (chain) {
				return chain instanceof CHAINA3D;
			};
			CHAINA3D.get = function (lex, callback) {};
			CHAINA3D.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3D.constructor = CHAINA3D;
			CHAINA3D.chain = CHAINA3D.prototype;
			CHAINA3D.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA3D.chain.chain = function () {
				const chain = new CHAINA3D(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			CHAINA3D.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
				}
				return chain;
			};
			CHAINA3D.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const parentLex = this._.lex;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				lex.field = field = '' + field;
				if (!parentLex.field) {
					lex.soul = parentLex.soul;
				}
				return chain;
			};
			CHAINA3D.chain.put = function (data, callback, opt) {
				const chain = this;
				const put = this._.put;
				put.data = data;
				put.state = CHAINA3D.state();
				return chain;
			};
			const chaina3d = CHAINA3D();

			function noop() {}
			function CHAINA3E(parent) {
				if (!(this instanceof CHAINA3E)) {
					return new CHAINA3E(parent);
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					},
					err: undefined,
					node: undefined,
					count: 0
				};
				if (!(parent instanceof CHAINA3E)) {
					this.opt(parent);
				}
			}
			CHAINA3E.is = function (chain) {
				return chain instanceof CHAINA3E;
			};
			CHAINA3E.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback(null, node);
				}
				return callback(null, node);
			};
			CHAINA3E.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3E.constructor = CHAINA3E;
			CHAINA3E.chain = CHAINA3E.prototype;
			CHAINA3E.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA3E.chain.chain = function () {
				const chain = new CHAINA3E(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			CHAINA3E.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
					CHAINA3E.get(chain, lex, (err, node) => {});
				}
				return chain;
			};
			CHAINA3E.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const back = this;
				const from = back._;
				const parentLex = from.lex;
				let partialNode;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				back.next = chain;
				chain.on = function (upstream) {};
				if (from.count) {
					chain.on(from);
				} else if (!parentLex.field) {
					lex.soul = parentLex.soul;
					CHAINA3E.get(chain, lex, (err, node) => {});
				}
				return chain;
			};
			CHAINA3E.chain.put = function (data, callback, opt) {
				const chain = this;
				const context = this._;
				const put = context.put;
				const back = this;
				const from = this._;
				put.data = data;
				put.state = CHAINA3E.state();
				chain.on = function (upstream) {};
				if (context.count) {
					chain.on(context);
				}
				return chain;
			};
			const chaina3e = CHAINA3E();

			function noop() {}
			function CHAINA3F(parent) {
				if (!(this instanceof CHAINA3F)) {
					return new CHAINA3F(parent);
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					},
					err: undefined,
					node: undefined,
					count: 0
				};
				if (!(parent instanceof CHAINA3F)) {
					this.opt(parent);
				}
			}
			CHAINA3F.is = function (chain) {
				return chain instanceof CHAINA3F;
			};
			CHAINA3F.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback(null, node);
				}
				return callback(null, node);
			};
			CHAINA3F.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA3F.constructor = CHAINA3F;
			CHAINA3F.chain = CHAINA3F.prototype;
			CHAINA3F.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA3F.chain.chain = function () {
				const chain = new CHAINA3F(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			CHAINA3F.chain.get = function (soul, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				lex.soul = soul;
				if (callback) {
					context.ok = callback;
					CHAINA3F.get(chain, lex, (err, node) => {
						context.count++;
						context.err = err;
						context.node = node;
						if (chain.next) {
							chain.next.on(context);
						}
					});
				}
				return chain;
			};
			CHAINA3F.chain.path = function (field, callback, opt) {
				const chain = this.chain();
				const context = chain._;
				const lex = context.lex;
				const back = this;
				const from = back._;
				const parentLex = from.lex;
				let partialNode;
				if (!field) {
					if (field != 0) {
						return chain;
					}
				}
				back.next = chain;
				chain.on = function (upstream) {
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					if (chain.next) {
						chain.next.on(context);
					}
				};
				if (from.count) {
					chain.on(from);
				} else if (!parentLex.field) {
					lex.soul = parentLex.soul;
					CHAINA3F.get(chain, lex, (err, node) => {
						context.err = err;
						context.node = node;
						chain.on(context);
					});
				}
				return chain;
			};
			CHAINA3F.chain.put = function (data, callback, opt) {
				const chain = this;
				const context = this._;
				const put = context.put;
				const back = this;
				const from = this._;
				put.data = data;
				put.state = CHAINA3F.state();
				chain.on = function (upstream) {
					upstream.node;
				};
				if (context.count) {
					chain.on(context);
				}
				return chain;
			};
			const chaina3f = CHAINA3F();

			function noop() {}
			function CHAINA4(parent) {
				if (!(this instanceof CHAINA4)) {
					return new CHAINA4(parent);
				}
				this._ = {
					lex: {
						soul: undefined,
						field: undefined,
						value: undefined,
						state: undefined
					},
					put: {
						data: undefined,
						state: undefined
					},
					opt: undefined,
					err: undefined,
					node: undefined,
					count: 0
				};
				if (!(parent instanceof CHAINA4)) {
					this.opt(parent);
				}
			}
			CHAINA4.is = function (chain) {
				return chain instanceof CHAINA4;
			};
			CHAINA4.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				return callback.call(chain, null, node);
			};
			CHAINA4.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA4.constructor = CHAINA4;
			CHAINA4.chain = CHAINA4.prototype;
			CHAINA4.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA4.chain.chain = function () {
				const chain = new CHAINA4(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA4.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINA4.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.err = err;
					context.node = node;
					chain.on(context);
				}
				function on(upstream) {
					const chain = this;
					const context = chain._;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA4.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.on = on;
					if (from.count) {
						chain.on(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINA4.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function on(upstream) {
					upstream.node;
				}
				CHAINA4.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINA4.state();
					chain.on = on;
					if (context.count) {
						chain.on(context);
					}
					return chain;
				};
			})();
			const chaina4 = CHAINA4();

			function noop() {}
			function CHAINA5(parent) {
				if (!(this instanceof CHAINA5)) {
					return new CHAINA5(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINA5)) {
					this.opt(parent);
				}
			}
			CHAINA5.is = function (chain) {
				return chain instanceof CHAINA5;
			};
			CHAINA5.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				return callback.call(chain, null, node);
			};
			CHAINA5.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA5.constructor = CHAINA5;
			CHAINA5.chain = CHAINA5.prototype;
			CHAINA5.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA5.chain.chain = function () {
				const chain = new CHAINA5(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA5.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINA5.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.err = err;
					context.node = node;
					chain.on(context);
				}
				function on(upstream) {
					const chain = this;
					const context = chain._;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA5.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.on = on;
					if (from.count) {
						chain.on(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINA5.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function on(upstream) {
					upstream.node;
				}
				CHAINA5.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINA5.state();
					chain.on = on;
					if (context.count) {
						chain.on(context);
					}
					return chain;
				};
			})();
			const chaina5 = CHAINA5();

			function noop() {}
			function CHAINA6(parent) {
				if (!(this instanceof CHAINA6)) {
					return new CHAINA6(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINA6)) {
					this.opt(parent);
				}
			}
			CHAINA6.is = function (chain) {
				return chain instanceof CHAINA6;
			};
			CHAINA6.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				return callback.call(chain, null, node);
			};
			CHAINA6.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA6.constructor = CHAINA6;
			CHAINA6.chain = CHAINA6.prototype;
			CHAINA6.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA6.chain.chain = function () {
				const chain = new CHAINA6(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA6.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = (chain._ = chain._ || {});
					const lex = (context.lex = context.lex || {});
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINA6.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.err = err;
					context.node = node;
					chain.on(context);
				}
				function on(upstream) {
					const chain = this;
					const context = chain._;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA6.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.on = on;
					if (from.count) {
						chain.on(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINA6.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function on(upstream) {
					upstream.node;
				}
				CHAINA6.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINA6.state();
					chain.on = on;
					if (context.count) {
						chain.on(context);
					}
					return chain;
				};
			})();
			const chaina6 = CHAINA6();

			function noop() {}
			function CHAINA7(parent) {
				if (!(this instanceof CHAINA7)) {
					return new CHAINA7(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINA7)) {
					this.opt(parent);
				}
			}
			CHAINA7.is = function (chain) {
				return chain instanceof CHAINA7;
			};
			CHAINA7.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				callback.call(chain, null, node);
			};
			CHAINA7.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA7.constructor = CHAINA7;
			CHAINA7.chain = CHAINA7.prototype;
			CHAINA7.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA7.chain.chain = function () {
				const chain = new CHAINA7(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA7.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINA7.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.err = err;
					context.node = node;
					chain.on(context);
				}
				function on(upstream) {
					const chain = this;
					const context = chain._;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA7.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.on = on;
					if (from.count) {
						chain.on(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINA7.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function storeNode(node, soul) {
					Gun.tab.store.put(soul, node);
				}
				function saveGraph(err, env) {
					if (err) {
						return;
					}
					Gun.obj.map(env.graph, storeNode);
				}
				function on(upstream) {
					Gun.ify(upstream.put.data, saveGraph);
				}
				CHAINA7.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINA7.state();
					chain.on = on;
					if (context.count) {
						chain.on(context);
					}
					return chain;
				};
			})();
			const chaina7 = CHAINA7();

			(function (exports) {
				// Generic event emitter: on(tag, handler) subscribes, on(tag).emit(argument) publishes.
				function Scope() {
					let emitter;
					emitter = function (tag, handler, context) {
						emitter.tag = tag;
						return handler ? emitter.event(handler, context) : emitter;
					};
					emitter.emit = emit;
					emitter.event = event;
					emitter.create = Scope;
					emitter.on = {};
					return emitter;
				}
				function emit(argument) {
					const emitter = this;
					const tag = emitter.tag;
					let on = emitter.on[tag];
					let i = -1;
					let listener;
					if (!on) {
						on = emitter.on[tag] = [];
					}
					while ((listener = on[(i = 1 + i)])) {
						listener.on(argument);
					}
					return emitter;
				}
				function event(handler) {
					const emitter = this;
					const tag = emitter.tag;
					let on = emitter.on[tag];
					const listener = new Listener(handler, tag, emitter);
					if (!on) {
						on = emitter.on[tag] = [];
					}
					on.push(listener);
					return emitter;
				}
				function Listener(handler, tag, scope) {
					this.on = handler;
					this.tag = tag;
					this.scope = scope;
				}
				exports.on = Scope();
			})(window);

			function noop() {}
			function CHAINA8(parent) {
				if (!(this instanceof CHAINA8)) {
					return new CHAINA8(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINA8)) {
					this.opt(parent);
				}
			}
			CHAINA8.is = function (chain) {
				return chain instanceof CHAINA8;
			};
			CHAINA8.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				callback.call(chain, null, node);
			};
			CHAINA8.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA8.constructor = CHAINA8;
			CHAINA8.chain = CHAINA8.prototype;
			CHAINA8.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA8.chain.chain = function () {
				const chain = new CHAINA8(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA8.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINA8.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.err = err;
					context.node = node;
					chain.on(context);
				}
				function on(upstream) {
					const chain = this;
					const context = chain._;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					context.back = upstream;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA8.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.on = on;
					if (from.count) {
						chain.on(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINA8.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function storeNode(node, soul) {
					Gun.tab.store.put(soul, node);
				}
				function saveGraph(err, env) {
					if (err) {
						return;
					}
					Gun.obj.map(env.graph, storeNode);
				}
				function wrap(upstream, data) {
					if (!upstream) {
						return data;
					}
					if (upstream.lex.field) {
						data = Gun.obj.put({}, upstream.lex.field, data);
					}
					data = Gun.is.node.soul.ify(data, upstream.lex.soul);
					if (upstream.lex.soul) {
						return data;
					}
					if (upstream !== upstream.back) {
						return wrap(upstream.back, data);
					}
					return data;
				}
				function on(upstream) {
					const data = wrap(upstream, upstream.put.data);
					Gun.ify(data, saveGraph);
				}
				CHAINA8.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINA8.state();
					chain.on = on;
					if (context.count) {
						chain.on(context);
					}
					return chain;
				};
			})();
			const chaina8 = CHAINA8();

			function noop() {}
			function CHAINA9(parent) {
				if (!(this instanceof CHAINA9)) {
					return new CHAINA9(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINA9)) {
					this.opt(parent);
				}
			}
			CHAINA9.is = function (chain) {
				return chain instanceof CHAINA9;
			};
			CHAINA9.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				callback.call(chain, null, node);
			};
			CHAINA9.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINA9.constructor = CHAINA9;
			CHAINA9.chain = CHAINA9.prototype;
			CHAINA9.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINA9.chain.chain = function () {
				const chain = new CHAINA9(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA9.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINA9.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.err = err;
					context.node = node;
					chain.on(context);
				}
				function on(upstream) {
					const chain = this;
					const context = chain._;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						const value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					context.back = upstream;
					if (chain.next) {
						chain.next.on(context);
					}
				}
				CHAINA9.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.on = on;
					if (from.count) {
						chain.on(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINA9.get(chain, lex, get);
					}
					return chain;
				};
			})();
			(function () {
				function wrap(upstream, data) {
					if (!upstream) {
						return data;
					}
					if (upstream.lex.field) {
						data = Gun.obj.put({}, upstream.lex.field, data);
					}
					data = Gun.is.node.soul.ify(data, upstream.lex.soul);
					if (upstream.lex.soul) {
						return data;
					}
					if (upstream !== upstream.back) {
						return wrap(upstream.back, data);
					}
					return data;
				}
				function on(upstream) {
					const context = upstream;
					const state = Gun.time.is();
					const data = wrap(upstream, upstream.put.data);
					Gun.ify(data, end, {
						node: function (env, callback) {
							const visited = env.at;
							if (visited.path.length === 1 && context.node) {
								visited.soul = Gun.is.rel(context.node[visited.path[0]]);
							}
							callback(env, visited);
						},
						value: function (env) {
							const visited = env.at;
							if (!visited.field) {
								return;
							}
							Gun.is.node.state.ify(visited.node, { field: visited.field, state });
						},
						uuid: gun.__.opt.uuid,
						state
					});
				}
				function ack(err, ok) {
					// TODO: should call opt.any with the gun context
				}
				function end(err, env) {
					if (err) {
						return;
					}
					Gun.put(gun, env.graph, ack, env.opt); // TODO: incorrect options!
				}
				CHAINA9.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINA9.state();
					chain.on = on;
					if (context.count) {
						chain.on(context);
					}
					return chain;
				};
			})();
			const chaina9 = CHAINA9();

			function noop() {}
			function CHAINB1(parent) {
				if (!(this instanceof CHAINB1)) {
					return new CHAINB1(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINB1)) {
					this.opt(parent);
				}
			}
			CHAINB1.is = function (chain) {
				return chain instanceof CHAINB1;
			};
			CHAINB1.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				Gun.tab.store.get(soul, (err, data) => {
					graph[soul] = data;
					callback.call(chain, err, data);
				});
			};
			CHAINB1.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINB1.constructor = CHAINB1;
			CHAINB1.chain = CHAINB1.prototype;
			CHAINB1.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINB1.chain.chain = function () {
				const chain = new CHAINB1(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.run(context);
					}
				}
				CHAINB1.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINB1.get(chain, lex, get);
					}
					return chain;
				};
			})();
			function got(err, node) {
				const chain = this;
				const context = chain._;
				context.err = err;
				context.node = node;
				chain.run(context);
			}
			(function () {
				function run(upstream) {
					const chain = this;
					const context = chain._;
					const lex = context.lex;
					const field = lex.field;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						let value = Gun.is.rel(node[upstream.lex.field]);
						if (value) {
							return CHAINB1.get(chain, { soul: value }, got);
						}
						value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					context.back = upstream;
					if (chain.next) {
						chain.next.run(context);
					}
				}
				CHAINB1.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.run = run;
					if (from.count) {
						chain.run(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINB1.get(chain, lex, got);
					}
					return chain;
				};
			})();
			(function () {
				function wrap(upstream, data) {
					if (!upstream) {
						return data;
					}
					if (upstream.lex.field) {
						data = Gun.obj.put({}, upstream.lex.field, data);
					}
					data = Gun.is.node.soul.ify(data, upstream.lex.soul);
					if (upstream.lex.soul) {
						return data;
					}
					if (upstream !== upstream.back) {
						return wrap(upstream.back, data);
					}
					return data;
				}
				function run(upstream) {
					const context = upstream;
					const state = Gun.time.is();
					const data = wrap(upstream, upstream.put.data);
					Gun.ify(data, end, {
						node: function (env, callback) {
							const visited = env.at;
							if (visited.path.length === 1 && context.node) {
								visited.soul = Gun.is.rel(context.node[visited.path[0]]);
							}
							callback(env, visited);
						},
						value: function (env) {
							const visited = env.at;
							if (!visited.field) {
								return;
							}
							Gun.is.node.state.ify(visited.node, { field: visited.field, state });
						},
						uuid: gun.__.opt.uuid,
						state
					});
				}
				function ack(err, ok) {
					// TODO: should call opt.any with the gun context
				}
				function end(err, env) {
					if (err) {
						return;
					}
					Gun.put(gun, env.graph, ack, env.opt); // TODO: incorrect options!
				}
				CHAINB1.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINB1.state();
					chain.run = run;
					if (context.count) {
						chain.run(context);
					}
					return chain;
				};
			})();
			(function () {
				function run(upstream) {
					const chain = this;
					const lex = upstream.lex;
					const node = upstream.node;
					const field = lex.field;
					let value;
					if (field && (value = Gun.is.rel(node[field]))) {
						return CHAINB1.get(chain, { soul: value }, got);
					}
					chain.cb(upstream.node);
				}
				CHAINB1.chain.on = function (callback) {
					const chain = this;
					const context = chain._;
					chain.run = run;
					chain.cb = callback;
					if (context.count) {
						chain.run(context);
					}
					return chain;
				};
			})();
			const chainb1 = CHAINB1();

			function noop() {}
			function CHAINB2(parent) {
				if (!(this instanceof CHAINB2)) {
					return new CHAINB2(parent);
				}
				this._ = { lex: {}, put: {}, count: 0 };
				if (!(parent instanceof CHAINB2)) {
					this.opt(parent);
				}
			}
			CHAINB2.is = function (chain) {
				return chain instanceof CHAINB2;
			};
			CHAINB2.get = function (chain, lex, callback) {
				const soul = lex.soul;
				const graph = chain.__.graph;
				const node = graph[soul];
				if (node) {
					return callback.call(chain, null, node);
				}
				Gun.tab.store.get(soul, (err, data) => {
					graph[soul] = data;
					callback.call(chain, err, data);
				});
			};
			CHAINB2.state =
				Date.now ||
				function () {
					return new Date().getTime();
				};
			CHAINB2.constructor = CHAINB2;
			CHAINB2.chain = CHAINB2.prototype;
			CHAINB2.chain.opt = function (parent) {
				const chain = this;
				chain.__ = chain.__ || chain._;
				chain.__.graph = chain.__.graph || {};
				return chain;
			};
			CHAINB2.chain.chain = function () {
				const chain = new CHAINB2(this);
				chain.__ = this.__;
				chain.back = this;
				return chain;
			};
			(function () {
				function get(err, node) {
					const chain = this;
					const context = chain._;
					context.count++;
					context.err = err;
					context.node = node;
					if (chain.next) {
						chain.next.run(context);
					}
				}
				CHAINB2.chain.get = function (soul, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					lex.soul = soul;
					lex.opt = opt;
					if (callback) {
						context.ok = callback;
						CHAINB2.get(chain, lex, get);
					}
					return chain;
				};
			})();
			function got(err, node) {
				const chain = this;
				const context = chain._;
				context.err = err;
				context.node = node;
				chain.run(context);
			}
			(function () {
				function run(upstream) {
					const chain = this;
					const context = chain._;
					const lex = context.lex;
					const field = lex.field;
					let partialNode;
					context.count++;
					context.err = upstream.err;
					const node = upstream.node;
					if (node) {
						let value = Gun.is.rel(node[upstream.lex.field]);
						if (value) {
							return CHAINB2.get(chain, { soul: value }, got);
						}
						value = node[field];
						if (value) {
							context.node = partialNode = {};
							partialNode[field] = value;
						}
					}
					context.back = upstream;
					if (chain.next) {
						chain.next.run(context);
					}
				}
				CHAINB2.chain.path = function (field, callback, opt) {
					const chain = this.chain();
					const context = chain._;
					const lex = context.lex;
					const back = this;
					const from = back._;
					const parentLex = from.lex;
					let partialNode;
					if (!field) {
						if (field != 0) {
							return chain;
						}
					}
					lex.field = field = '' + field;
					back.next = chain;
					chain.run = run;
					if (from.count) {
						chain.run(from);
					} else if (!parentLex.field) {
						lex.soul = parentLex.soul;
						CHAINB2.get(chain, lex, got);
					}
					return chain;
				};
			})();
			(function () {
				function wrap(upstream, data) {
					if (!upstream) {
						return data;
					}
					if (upstream.lex.field) {
						data = Gun.obj.put({}, upstream.lex.field, data);
					}
					data = Gun.is.node.soul.ify(data, upstream.lex.soul);
					if (upstream.lex.soul) {
						return data;
					}
					if (upstream !== upstream.back) {
						return wrap(upstream.back, data);
					}
					return data;
				}
				function run(upstream) {
					const context = upstream;
					const state = Gun.time.is();
					const data = wrap(upstream, upstream.put.data);
					Gun.ify(data, end, {
						node: function (env, callback) {
							const visited = env.at;
							if (visited.path.length === 1 && context.node) {
								visited.soul = Gun.is.rel(context.node[visited.path[0]]);
							}
							callback(env, visited);
						},
						value: function (env) {
							const visited = env.at;
							if (!visited.field) {
								return;
							}
							Gun.is.node.state.ify(visited.node, { field: visited.field, state });
						},
						uuid: gun.__.opt.uuid,
						state
					});
				}
				function ack(err, ok) {
					// TODO: should call opt.any with the gun context
				}
				function end(err, env) {
					if (err) {
						return;
					}
					Gun.put(gun, env.graph, ack, env.opt); // TODO: incorrect options!
				}
				CHAINB2.chain.put = function (data, callback, opt) {
					const chain = this;
					const context = chain._;
					const put = context.put;
					put.data = data;
					put.state = CHAINB2.state();
					chain.run = run;
					if (context.count) {
						chain.run(context);
					}
					return chain;
				};
			})();
			(function () {
				function run(upstream) {
					const chain = this;
					const lex = upstream.lex;
					const node = upstream.node;
					const field = lex.field;
					let value;
					if (field && (value = Gun.is.rel(node[field]))) {
						return CHAINB2.get(chain, { soul: value }, got);
					}
					chain.cb(upstream.node);
				}
				CHAINB2.chain.on = function (callback) {
					const chain = this;
					const context = chain._;
					chain.run = run;
					chain.cb = callback;
					if (context.count) {
						chain.run(context);
					}
					return chain;
				};
			})();
			const chainb2 = CHAINB2();

			// Alternative design: one shared function object instead of a chain. `as` names the property that the next
			// loaded node is stored under.
			function gun_get(soul) {
				gun_get.as = 'a';
				if (!gun_get.a) {
					Gun.tab.store.get(soul, gun_get.load);
				}
				return gun_get;
			}
			gun_get.load = function (err, data) {
				gun_get[gun_get.as] = data;
			};
			gun_get.path = function (field) {
				const soul = Gun.is.rel(gun_get.a[field]);
				gun_get.as = 'b';
				if (!gun_get.b) {
					Gun.tab.store.get(soul, gun_get.load);
				}
				return gun_get;
			};
			gun_get.pathing = function (field) {
				const soul = Gun.is.rel(gun_get.b[field]);
				gun_get.as = 'c';
				if (!gun_get.c) {
					Gun.tab.store.get(soul, gun_get.load);
				}
				return gun_get;
			};
			gun_get.on = function (callback) {
				callback(gun_get.c);
				return gun_get;
			};
			const hewo = { hello: 'world' };
			window.puti = window.puti || 0;
			window.geti = window.geti || 0;
			localStorage.clear();
			gun = g.get('heylo');
			gun.once(ok);
		})
	);
	stool.add('nothing', () => {
		// do nothing
	});
	stool.add('write', () => {
		gun.put({ hello: 'world' });
	});
	stool.add('read', () => {
		gun.once(ok);
	});
	return;
	// without variable caching:
	stool.add('write', () => {
		gun.get('hi').put({ hello: 'world' });
	});
	stool.add('read', () => {
		gun.get('hi').once(ok);
	});
	return;
	/*
	stool.add('put', function(){
		gun.get('users').put({1: {where: {lat: Math.random(), lng: Math.random(), i: 1}}});
	});
	stool.add('on', function(){
		val.once(ok);
	});
	stool.add('on', function(){
		gun.get('users').path(1).path('where').once(ok);
	});
	return;
	stool.add('put', function(){
		gun.get(puti++).put(hewo, any);asdf;
	});return;
	stool.add('put', function(){
		gun.get(geti++, any);
	});
	return;
	stool.add('get', function(){
		got.on(ok);
	});
	stool.add('get', function(){
		gun.get('users', any);
	});
	return;
	return;
	stool.add('get path * 2 put', function(){
		gun.get('users').path(i).path('where').put(pos);
	});
	stool.add('get path path on', function(){
		gun.get('users').path(i).path('where').on(ok);
	});
	stool.add('get path path', function(){
		gun.get('users').path(i).path('where', any);
	});
	stool.add('get path', function(){
		gun.get('users').path(i, any);
	});
	stool.add('get on', function(){
		gun.get('users').on(ok);
	});
	stool.add('get', function(){
		gun.get('users', any);
	});
	stool.add('get', function(){
		got.on(ok);
	});
	stool.add('fnx2', function(){
		thing.get('users').on(ok);
	});
	return;
	stool.add('get path * 2 on', function(){
		gun.get('users').path(i).path('where').on(function(node){
			console.log(node);
		});
	});
	return;
	stool.add('chain', function(){
		chainb2.get('users').path(i).path('where').on(function(node){
			//console.log(node);
		});
	});
	return;
	stool.add('chain', function(){
		chainb1.get('users').path(i).path('where').on(function(node){
			console.log(node);
		});
	});
	stool.add('chain', function(){
		chaina9.get('users').path(i).path('where').put(pos);
	});
	return;
	stool.add('chain', function(){
		chaina8.get('users').path(i).path('where').put(pos);
	});
	stool.add('chain', function(){
		chaina7.get('users').path(i).path('where').put(pos);
	});
	// Not declaring any metadata in the constructor takes this too far, still faster to initialize default values so methods don't do the work instead.
	stool.add('chain', function(){
		chaina6.get('users').path(i).path('where').put(pos);
	});
	// Counter to performance advice other places, it seems faster to not declare the fields in advance!
	stool.add('chain', function(){
		chaina5.get('users').path(i).path('where').put(pos);
	});
	// Caching functions allows us to keep above 1M ops/sec on my machine.
	stool.add('chain proto cache', function(){
		chaina4.get('users').path(i).path('where').put(pos);
	});
	// What if we then want the functions to actually do something?
	stool.add('chain proto fn work', function(){
		chaina3f.get('users').path(i).path('where').put(pos);
	});
	// HOLY COW! Major performance impact. This is probably the most important lesson. Do everything possible to prevent dynamic allocation of functions. They destroy performance more than anything else it seems. A good article on this: http://code.tutsplus.com/tutorials/stop-nesting-functions-but-not-all-of-them--net-22315 . 
	stool.add('chain proto fn', function(){
		chaina3e.get('users').path(i).path('where').put(pos);
	});
	// Be clever and check the param and then do one-time root level instantiation. Clean up referencing the root in every chain and gain +1M! Is this a card/board game?
	stool.add('chain proto check param', function(){
		chaina3d.get('users').path(i).path('where').put(pos);
	});
	// Add for the ability to have a parameter in your constructor. Lose 1M for being lame like that.
	stool.add('chain proto param', function(){
		chaina3c.get('users').path(i).path('where').put(pos);
	});
	// Try and make the class check be its own function and then have your heart get crushed. Don't do it or suffer ~1.5M ops/sec lost.
	stool.add('chain proto is check', function(){
		chaina3b.get('users').path(i).path('where').put(pos);
	});
	// Let's see if we can move some of this logic towards the constructor and lose the need for new.
	stool.add('chain proto no new', function(){
		chaina3a.get('users').path(i).path('where').put(pos);
	});
	// Now we need to check the in memory graph - so we have to reference it somehow. Lose ~half million ops/sec.
	stool.add('chain proto state put', function(){
		chaina3.get('users').path(i).path('where').put(pos);
	});
	// Have `path` look up its previous chain's context. Burn a couple million dollars.
	stool.add('chain proto state path', function(){
		chaina2.get('users').path(i).path('where').put(pos);
	});
	// Now start to flesh out the actual metadata states for the classes. Loose some performance.
	stool.add('chain proto state get', function(){
		chaina1.get('users').path(i).path('where').put(pos);
	});
	// What if we try to make put be a class on the existing class metadata? Well nope, makes things worse - high 1M ops/sec compared to a low 2M ops/sec. Moral of the story is have your class stub deeply and don't try to speed things up by using more classes (it doesn't work).
	stool.add('chain proto state every put class', function(){
		chain9.get('users').path(i).path('where').put(pos);
	});
	// Now we want to actually do stuff with the put arguments, which puts us now at the low 2M ops/sec. Let's stub them out as well.
	stool.add('chain proto state every back put', function(){
		chain8.get('users').path(i).path('where').put(pos);
	});
	// Alright, now we need `path` to actually do some validation on its parameters. You'll now might lose what you just gained back.
	stool.add('chain proto state every back path', function(){
		chain7.get('users').path(i).path('where').put(pos);
	});
	// Does stubbing out `chain.back` help at all? No. In fact, noticeably worse. Don't go down this pathway.
	stool.add('chain proto state every back', function(){
		chain6.get('users').path(i).path('where').put(pos);
	});
	// However our chain isn't actually creating new contextual chains. Something not every tool has to support but is important for us and things like jQuery. So prepare to then ditch ~1/4 or ~1/3 of your performance.
	stool.add('chain proto state every', function(){
		chain5.get('users').path(i).path('where').put(pos);
	});
	// But using a prototype to stub out the metadata gives us back an extra 1M ops/sec.
	stool.add('chain proto state', function(){
		chain4.get('users').path(i).path('where').put(pos);
	});
	// And then ~40% loss of performance just to assign the parameter to metadata on the chain.
	stool.add('chain proto state', function(){
		chain3.get('users').path(i).path('where').put(pos);
	});
	// Roughly ~1M ops/sec difference between the exact same code, except having arguments. No, not referencing the magical `arguments` object, just literally including parameters.
	stool.add('chain params', function(){
		chain2.get('users').path(i).path('where').put(pos);
	});
	stool.add('chain nothing', function(){
		chain.get('users').path(i).path('where').put(pos);
	});
	*/
	stool.add('Gun.ify', () => {
		Gun.graph.ify(data);
	});
	stool.add('Gun.ify', () => {
		Gun.ify(data);
	});
	return;
	stool.add('JSON.ify', () => {
		JSON.stringify(data);
	});
	stool.add('on', () => {
		on('data').emit(obj);
	});
	// This wound up being ~25M ops/sec on my machine.
	stool.add('call fn', () => {
		let b;
		let c;
		let d;
		const a = f1(1);
		if (a) {
			b = f2(a, 2);
		}
		if (b) {
			c = f3(b, 3);
		}
		if (c) {
			d = f4(c, 4);
		}
		if (d) {
			const result = f5(c, d, 5);
		}
	});
	// Each function call reduces performance by about half, although that amount decreases near the end.
	stool
		.add('call fn', () => {
			f1();
		})
		.add('call fn * 2', () => {
			f1();
			f2();
		})
		.add('call fn * 3', () => {
			f1();
			f2();
			f3();
		})
		.add('call fn * 4', () => {
			f1();
			f2();
			f3();
			f4();
		})
		.add('call fn * 5', () => {
			f1();
			f2();
			f3();
			f4();
			f5();
		});
	stool
		.add('list a Array?', () => {
			list instanceof Array;
		})
		.add('list isArray?', () => {
			Array.isArray(list);
		});
	// Wildly inconsistent winning results, although loose equality seemed to occasionally spike and instanceof was most stable at being fastest.
	stool
		.add('add a fn?', () => {
			add instanceof Function;
		})
		.add('add type fn?', () => {
			typeof add === 'function';
		})
		.add('add loose type fn?', () => {
			// Loose on purpose: this case measures `==`.
			// eslint-disable-next-line eqeqeq
			typeof add == 'function';
		});
	// Tad less than half the speed of a straightforward function call.
	stool.add('Call add', () => {
		const a = { num: 1 };
		const b = { num: 2 };
		addprop(a, b);
	});
	// The primitive assignments on an object were ~225% better in performance.
	stool.add('Assigning', () => {
		const bool = true;
		const num = 1;
		const text = 'Hello world!';
		const list = [bool, num, text];
		const obj = {
			bi: bool,
			num,
			text,
			list,
			obj: { sub: true }
		};
	});
	stool.add('Assign circular', () => {
		const obj = {};
		obj.me = obj;
	});
	// If you thought calling a function was slow... you should probably just leave, now. It was 2/3rds the speed of a function call on my machine.
	stool.add('Assign object', () => {
		const obj = {
			bi: true,
			num: 1,
			text: 'Hello world!'
		};
	});
	// Oh javascript, you make me sad. An ORDER OF MAGNITUDE difference? Let every one be warned: Don't call functions in javascript. Like, no. Just don't. You be slow. So sad. Sad. I'm going to go cry now.
	stool.add('Call a function', () => {
		add(1, 2);
	});
	stool.add('Add', () => {
		1 + 2;
	});
	// Simple addition and primitive assignment wasn't too bad either, 1B+ ops/sec!
	stool.add('Assign text', () => {
		const text = 'Hello world!';
	});
	stool.add('Assign', () => {
		const bool = true;
	});
	// We found out that doing nothing is extremely fast. In fact, on our machine we clocked over 1B ops/sec. This is obviously the future of JavaScript.
	stool.add('Nothing', () => {});
})();
