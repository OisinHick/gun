// Two relays, A and B, with a client each. When B restarts, both have to ask each other again for what
// their clients are subscribed to. Real relays and sockets, in one process.
// Run with `npx mocha --exit test/bug/relay-restart.js`.
const expect = require('../expect');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Gun = require('../..');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, ms) {
	const end = Date.now() + ms;
	while (!check() && Date.now() < end) {
		await wait(50);
	}
	return check();
}

describe('Relay that restarts', function () {
	this.timeout(60000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-restart-'));
	const servers = new Set();
	let count = 0;
	const common = () => ({
		localStorage: false,
		multicast: false,
		service: false,
		stats: false,
		file: path.join(folder, '' + ++count)
	});

	// Starts a relay. Its stop() closes the sockets, as when the process ends.
	async function relay(port, peers, dialback = true) {
		const web = http.createServer();
		const sockets = new Set();
		web.on('connection', (socket) => sockets.add(socket));
		await new Promise((resolve) => web.listen(port, '127.0.0.1', resolve));
		const gun = Gun({
			...common(),
			web,
			peers,
			axe: true,
			dialback: dialback === 'default' ? undefined : dialback
		});
		const url = 'http://127.0.0.1:' + web.address().port + '/gun';
		const stop = () => {
			servers.delete(stop);
			const opt = gun.back('opt');
			Object.keys(opt.peers).forEach((id) => {
				const peer = opt.peers[id];
				delete opt.peers[id];
				opt.mesh.bye(peer);
			});
			sockets.forEach((socket) => socket.destroy());
			return new Promise((resolve) => web.close(resolve));
		};
		servers.add(stop);
		return { gun, url, port: web.address().port, stop };
	}
	const client = (url) =>
		Gun({ ...common(), peers: [url], axe: false, super: false, radisk: false, ws: undefined });

	afterEach(() => Promise.all([...servers].map((stop) => stop())));
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	[
		['that others dial', false],
		['that dials the others', true]
	].forEach(([name, restartedDials]) => {
		it('gets and sends updates again: one ' + name, async () => {
			let a;
			let b;
			if (restartedDials) {
				a = await relay(0, []);
				b = await relay(0, [a.url]);
			} else {
				b = await relay(0, []);
				a = await relay(0, [b.url]);
			}
			const alice = client(a.url);
			const bob = client(b.url);
			const aliceSaw = {};
			const bobSaw = {};
			alice.get('chat').on((data) => Object.assign(aliceSaw, data));
			bob.get('chat').on((data) => Object.assign(bobSaw, data));
			await wait(500);
			alice.get('chat').get('one').put(1);
			expect(await until(() => bobSaw.one === 1, 5000)).to.be(true);

			await b.stop();
			alice.get('chat').get('missed').put('by bob');
			await wait(300);
			b = await relay(b.port, restartedDials ? [a.url] : []);
			expect(await until(() => bobSaw.missed === 'by bob', 15000)).to.be(true);

			// A client that is new at B, so that A has never heard of it.
			const carl = client(b.url);
			carl.get('chat').get('two').put(2);
			expect(await until(() => aliceSaw.two === 2, 5000)).to.be(true);
			alice.get('chat').get('three').put(3);
			expect(await until(() => bobSaw.three === 3, 5000)).to.be(true);
		});
	});

	it('opens one socket when a message connects before the planned retry', async function () {
		const a = await relay(0, []);
		await a.stop();
		const gun = client(a.url);
		const mesh = gun.back('opt.mesh');
		mesh.say({ dam: 'hi' }); // refused, so a retry is planned
		await wait(300);
		const again = await relay(a.port, []);
		mesh.say({ dam: 'hi' });
		await wait(3000);
		expect(Object.keys(again.gun.back('opt.peers')).length).to.be(1);
	});

	// A fake connection: `url` makes it a relay that we dialed.
	function connect(mesh, id, url) {
		const peer = { id, url, heard: [], wire: { close() {} } };
		peer.wire.send = (raw) => peer.heard.push(...[].concat(JSON.parse(raw)));
		mesh.hi(peer);
		return peer;
	}

	it('answers a request of a relay to subscribe again, once per connection', async () => {
		const mesh = Gun({ ...common(), radisk: false, axe: true }).back('opt.mesh');
		const alice = connect(mesh, 'alice');
		const other = connect(mesh, 'http://other.example/gun', 'http://other.example/gun');
		mesh.hear({ '#': 'whole', get: { '#': 'a' } }, alice);
		mesh.hear({ '#': 'key', get: { '#': 'b', '.': 'c' } }, alice);
		await wait(200);
		other.heard.length = 0;
		mesh.hear({ '#': 'r1', dam: 'resub' }, other);
		await wait(200);
		expect(other.heard.map((msg) => msg.get)).to.eql([{ '#': 'a' }, { '#': 'b', '.': 'c' }]);
		mesh.hear({ '#': 'r2', dam: 'resub' }, other);
		await wait(200);
		expect(other.heard.length).to.be(2);
	});

	it('does not tell a client what the others are subscribed to', async () => {
		const mesh = Gun({ ...common(), radisk: false, axe: true }).back('opt.mesh');
		const alice = connect(mesh, 'alice');
		const mallory = connect(mesh, 'mallory');
		mesh.hear({ '#': 'whole', get: { '#': 'secret-soul' } }, alice);
		await wait(200);
		mallory.heard.length = 0;
		mesh.hear({ '#': 'r1', dam: 'resub' }, mallory);
		// Claiming the pid of a relay, or returning a key that was never sent, does not help either.
		mesh.hear({ '#': 'r2', dam: '?', pid: 'relaypid' }, mallory);
		mesh.hear({ '#': 'r3', dam: 'relay', proof: 'made up' }, mallory);
		mesh.hear({ '#': 'r4', dam: 'resub' }, mallory);
		await wait(300);
		expect(mallory.heard.filter((msg) => msg.get)).to.eql([]);
	});

	it('does not let a client make it call a port of its own machine', async () => {
		const calls = [];
		const service = http.createServer().on('upgrade', (req, socket) => {
			calls.push(req.url);
			socket.destroy();
		});
		await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve));
		// As through a proxy on the same machine: the relay sees a local address.
		const attack = async (dialback, path = '/admin', guess) => {
			const target = await relay(0, [], dialback);
			const socket = new (require('ws'))(target.url.replace('http', 'ws'));
			await new Promise((resolve) => socket.on('open', resolve));
			socket.send(JSON.stringify({ '#': 'p', dam: '?', pid: 'someone' }));
			await wait(100);
			const port = service.address().port;
			socket.send(JSON.stringify({ '#': 'q', dam: 'relay', key: 'k', port, path, from: guess }));
			await wait(1500);
			socket.close();
			await target.stop();
			return calls.splice(0).length;
		};
		try {
			expect(await attack(null)).to.be(0);
			expect(await attack('default')).to.be(0);
			// A client behind a proxy does not know the port that the proxy connects from.
			expect(await attack('default', '/gun')).to.be(0);
			expect(await attack('default', '/gun', 12345)).to.be(0);
			expect(await attack(true)).to.be.above(0); // the operator allowed it
		} finally {
			service.close();
		}
	});

	it('asks who is at a private address, and does not join a relay that is not the one that asked', async () => {
		const target = await relay(0, [], 'default');
		const secret = await relay(0, [], 'default'); // only for this machine, on another port
		secret.gun.get('private').put({ data: 1 });
		const heard = [];
		const hear = secret.gun.back('opt.mesh').hear;
		const one = hear.one;
		hear.one = function (msg) {
			heard.push(msg);
			return one.apply(this, arguments);
		};
		const ask = async (path) => {
			const socket = new (require('ws'))(target.url.replace('http', 'ws'));
			await new Promise((resolve) => socket.on('open', resolve));
			socket.send(JSON.stringify({ '#': String.random(9), dam: '?', pid: 'someone' }));
			await wait(100);
			const from = socket._socket.localPort;
			socket.send(
				JSON.stringify({ '#': String.random(9), dam: 'relay', key: 'k', port: secret.port, path, from })
			);
			await wait(1500);
			socket.close();
			return heard.splice(0);
		};
		expect(await ask('/other')).to.eql([]);
		// Nothing but the question, and no connection stays.
		expect((await ask('/gun')).map((msg) => [msg.dam, msg.pid, msg.get, msg.put])).to.eql([
			['?', undefined, undefined, undefined]
		]);
		const peers = (gun) => Object.values(gun.back('opt.peers')).filter((peer) => peer.wire);
		expect(peers(secret.gun)).to.eql([]);
		expect(peers(target.gun).filter((peer) => peer.url)).to.eql([]);
		// It stops asking after 9 times a minute.
		let calls = 0;
		const service = http.createServer().on('upgrade', (req, socket) => {
			calls++;
			socket.destroy();
		});
		await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve));
		for (let i = 0; i < 15; i++) {
			const socket = new (require('ws'))(target.url.replace('http', 'ws'));
			await new Promise((resolve) => socket.on('open', resolve));
			socket.send(JSON.stringify({ '#': 'p' + i, dam: '?', pid: 'p' + i }));
			await wait(30);
			const from = socket._socket.localPort;
			socket.send(
				JSON.stringify({ '#': 'r' + i, dam: 'relay', key: 'k', port: service.address().port, from })
			);
		}
		await wait(1500);
		service.close();
		expect(calls).to.be(8);
	});

	it('knows a relay that dialed us by the key that only that relay was sent', async () => {
		// Different ports, and no setting for private addresses.
		const a = await relay(0, [], 'default');
		const b = await relay(0, [a.url], 'default');
		const inboundAtA = () => Object.values(a.gun.back('opt.peers')).find((peer) => !peer.url && peer.wire);
		const isRelay = a.gun.back('axe').isRelay;
		// B dialed A. A dials back to the port that B names, and B returns the key that A sends there.
		expect(
			await until(
				() =>
					isRelay(inboundAtA()) ||
					Object.values(a.gun.back('opt.peers')).some((peer) => peer.url && peer.pid),
				8000
			)
		).to.be(true);
		// In the end one connection is left between them, and both know that it leads to a relay.
		expect(
			await until(() => {
				const atA = Object.values(a.gun.back('opt.peers')).filter((peer) => peer.wire);
				const atB = Object.values(b.gun.back('opt.peers')).filter((peer) => peer.wire);
				return atA.length === 1 && atB.length === 1 && isRelay(atA[0]) && b.gun.back('axe').isRelay(atB[0]);
			}, 8000)
		).to.be(true);
		// A plain client of A is not a relay.
		const carl = client(a.url);
		carl.get('x').put({ y: 1 });
		expect(
			await until(() => Object.values(a.gun.back('opt.peers')).filter((peer) => peer.wire).length === 2, 5000)
		).to.be(true);
		await wait(1000);
		expect(Object.values(a.gun.back('opt.peers')).filter((peer) => peer.wire && isRelay(peer)).length).to.be(
			1
		);
	});

	// Issue 371. With lib/resync.js, and with the shorter version in gun.js.
	[undefined, false].forEach((resync) => {
		it('gets the data again when it comes back without it, resync: ' + resync, async () => {
			const first = await relay(0, []);
			const alice = Gun({ ...common(), radisk: false, axe: false, resync, peers: [first.url] });
			alice
				.get('list371')
				.map()
				.on(() => {});
			alice.get('list371').get('item').put({ text: 'one' });
			expect(await until(() => first.gun._.graph.list371, 5000)).to.be.ok();
			await wait(800);
			await first.stop();
			await wait(300);
			const second = await relay(first.port, []); // with a new folder
			expect(await until(() => second.gun._.graph.list371, 8000)).to.be.ok();
		});
	});
});
