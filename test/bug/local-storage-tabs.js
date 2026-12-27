// Two tabs of one site share localStorage. Each keeps what the other one wrote. (issue 1330)
// Run with `npx mocha --exit test/bug/local-storage-tabs.js`.
const expect = require('../expect');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('localStorage with two tabs', function () {
	this.timeout(10000);
	const file = require.resolve('../../gun');
	const saved = require.cache[file];
	const parts = { parse: JSON.parseAsync, stringify: JSON.stringifyAsync };
	let store;
	// A tab has its own copy of gun.js.
	function openTab(options) {
		delete require.cache[file];
		const Gun = require('../../gun');
		if (saved) {
			require.cache[file] = saved;
		} else {
			delete require.cache[file];
		}
		return Gun({ localStorage: store, WebSocket: false, file: 'tabs', ...options });
	}
	const onDisk = () => JSON.parse(store.getItem('tabs'));
	const readWith = (gun, soul) => new Promise((resolve) => gun.get(soul).once(resolve));

	beforeEach(() => {
		delete JSON.parseAsync;
		delete JSON.stringifyAsync;
		const texts = {};
		store = {
			getItem: (key) => (key in texts ? texts[key] : null),
			setItem: (key, text) => {
				texts[key] = text;
			},
			removeItem: (key) => delete texts[key]
		};
	});
	after(() => {
		JSON.parseAsync = parts.parse;
		JSON.stringifyAsync = parts.stringify;
	});

	it('keeps newer values and other nodes of the other tab', async () => {
		const one = openTab();
		one.get('k').put({ v: 1, own: 'one' });
		await wait(50);
		const two = openTab();
		two.get('k').put({ v: 2 });
		two.get('mine').put({ a: 1 });
		await wait(50);
		one.get('z').put({ q: 1 });
		await wait(50);
		const disk = onDisk();
		expect(disk.k.v).to.be(2);
		expect(disk.k.own).to.be('one');
		expect(disk.mine.a).to.be(1);
		expect(disk.z.q).to.be(1);
		expect((await readWith(one, 'k')).v).to.be(2);
		expect((await readWith(one, 'mine')).a).to.be(1);
	});
	it('keeps its own value when that is the newer one', async () => {
		const one = openTab();
		const two = openTab();
		two.get('k').put({ v: 'old' });
		await wait(50);
		one.get('k').put({ v: 'new' });
		await wait(50);
		expect(onDisk().k.v).to.be('new');
		two.get('z').put({ q: 1 });
		await wait(50);
		expect(onDisk().k.v).to.be('new');
	});
	it('takes the larger value for the same state', async () => {
		const state = Date.now();
		const text = (v) => JSON.stringify({ k: { _: { '#': 'k', '>': { v: state } }, v } });
		const one = openTab();
		one.get('k').put({ v: 'b' }, undefined, { state });
		await wait(50);
		store.setItem('tabs', text('a'));
		one.get('z').put({ q: 1 });
		await wait(50);
		expect(onDisk().k.v).to.be('b');
		store.setItem('tabs', text('c'));
		one.get('z').put({ q: 2 });
		await wait(50);
		expect(onDisk().k.v).to.be('c');
	});
	it('replaces damaged text', async () => {
		const one = openTab();
		one.get('k').put({ v: 1 });
		await wait(50);
		store.setItem('tabs', '{"k":');
		one.get('z').put({ q: 1 });
		await wait(50);
		expect(onDisk().k.v).to.be(1);
	});
	it('notices a write while its own text is made', async () => {
		let isFirst = true;
		const stringifyAsync = (value, callback) => {
			const text = JSON.stringify(value);
			setTimeout(() => {
				if (isFirst) {
					isFirst = false;
					const other = { _: { '#': 'mine', '>': { a: Date.now() } }, a: 1 };
					store.setItem('tabs', JSON.stringify({ mine: other }));
				}
				callback(undefined, text);
			}, 5);
		};
		openTab({ stringifyAsync }).get('k').put({ v: 1 });
		await wait(100);
		expect(onDisk().k.v).to.be(1);
		expect(onDisk().mine.a).to.be(1);
	});
});
