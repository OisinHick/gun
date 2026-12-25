(function () {
	// Micro-benchmarks, run in the browser by test/ptsd/ptsd.html (needs ptsd.js).
	// PTSD = "Performance Testing Stress/Speed/Style/Superior/... Development".
	//
	// stool.setup() takes the shared setup code and stool.add() one case each. Both are passed on as SOURCE TEXT, so
	// the locals declared directly in the setup function (gun, ok, data, f1, ...) are the variables the cases use:
	// renaming one means renaming it in every case as well.
	//
	// Lessons from earlier rounds that shaped gun.js: creating functions inside a method costs more than anything else,
	// every function call costs about half the speed, and a small constructor beats filling in properties later.
	if (!window.stool) {
		return;
	}
	setTimeout(() => {
		stool.run();
	}, 1);
	stool.setup(() => {
		const list = [1, 2, 3];
		const add = function (a, b) {
			return a + b;
		};
		const addProperties = function (a, b) {
			return a.num + b.num;
		};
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
		const emitter = { on: Gun.on };
		emitter.on('data', function (message) {
			message.a = false;
			this.to.next(message);
		});
		emitter.on('data', function (message) {
			message.b++;
			this.to.next(message);
		});
		emitter.on('data', function (message) {
			message.c = 'Hi!';
			this.to.next(message);
		});
		const event = { a: true, b: 1, c: 'Hello world!' };
		const data = { users: { 1: { where: { lat: Math.random(), lng: Math.random(), i: 1 } } } };
		const ok = function () {};

		localStorage.clear();
		const root = (window.root = window.root || Gun());
		const gun = root.get('heylo');
		gun.once(ok);
	});

	stool.add('nothing', () => {
		// The benchmark's own overhead: every other result has to be compared with this one.
	});
	stool
		.add('write', () => {
			gun.put({ hello: 'world' });
		})
		.add('read', () => {
			gun.once(ok);
		})
		.add('write, chain not cached', () => {
			root.get('hi').put({ hello: 'world' });
		})
		.add('read, chain not cached', () => {
			root.get('hi').once(ok);
		});

	stool
		.add('JSON.stringify', () => {
			JSON.stringify(data);
		})
		.add('emit an event', () => {
			emitter.on('data', event);
		});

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
		})
		.add('call fn with arguments', () => {
			add(1, 2);
		})
		.add('call fn with new objects', () => {
			const a = { num: 1 };
			const b = { num: 2 };
			addProperties(a, b);
		});

	stool
		.add('list instanceof Array', () => {
			return list instanceof Array;
		})
		.add('Array.isArray(list)', () => {
			return Array.isArray(list);
		})
		.add('add instanceof Function', () => {
			return add instanceof Function;
		})
		.add('typeof add === function', () => {
			return typeof add === 'function';
		});

	stool
		.add('create an object', () => {
			const object = { flag: true, num: 1, text: 'Hello world!' };
		})
		.add('create a nested object', () => {
			const object = { flag: true, list: [true, 1, 'Hello world!'], nested: { sub: true } };
		})
		.add('create a circular object', () => {
			const object = {};
			object.me = object;
		});
})();
