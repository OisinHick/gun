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
	async function relay(port, peers) {
		const web = http.createServer();
		const sockets = new Set();
		web.on('connection', (socket) => sockets.add(socket));
		await new Promise((resolve) => web.listen(port, '127.0.0.1', resolve));
		const gun = Gun({ ...common(), web, peers, axe: true });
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

	it('answers a request to subscribe again once per connection', async () => {
		const mesh = Gun({ ...common(), radisk: false, axe: true }).back('opt.mesh');
		const connect = (id) => {
			const peer = { id, heard: [], wire: { close() {} } };
			peer.wire.send = (raw) => peer.heard.push(...[].concat(JSON.parse(raw)));
			mesh.hi(peer);
			return peer;
		};
		const alice = connect('alice');
		const other = connect('other');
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
});
