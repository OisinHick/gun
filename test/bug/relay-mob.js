// A relay that is full sends the peers that came last to another relay, and they really move.
// Real relays and sockets, in one process. Run with `npx mocha --exit test/bug/relay-mob.js`.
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

describe('Relay that is full', function () {
	this.timeout(60000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-mob-'));
	const servers = new Set();
	let count = 0;
	const common = () => ({
		localStorage: false,
		multicast: false,
		service: false,
		stats: false,
		file: path.join(folder, '' + ++count)
	});

	async function relay(peers, mob) {
		const web = http.createServer();
		const sockets = new Set();
		web.on('connection', (socket) => sockets.add(socket));
		await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
		const gun = Gun({ ...common(), web, dialback: true, peers, axe: true, mob });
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
		return { gun, url, stop };
	}
	const client = (url) =>
		Gun({ ...common(), peers: [url], axe: false, super: false, radisk: false, ws: undefined });
	const connected = (gun) =>
		Object.values(gun.back('opt.peers'))
			.filter((peer) => peer.wire && peer.met)
			.map((peer) => peer.url);
	const peerUrls = (gun) => Object.keys(gun.back('opt.peers'));

	afterEach(() => Promise.all([...servers].map((stop) => stop())));
	after(() => fs.rmSync(folder, { recursive: true, force: true }));

	it('sends the client that came last to the other relay, and keeps the relay', async () => {
		// Room for the other relay and one client.
		const a = await relay([], 2);
		const b = await relay([a.url], 2);
		expect(await until(() => connected(b.gun).length === 1, 5000)).to.be(true);

		const first = client(a.url);
		first.get('mob').on(() => {});
		expect(await until(() => connected(first).length === 1, 5000)).to.be(true);
		const second = client(a.url);
		const seen = {};
		second.get('mob').on((data) => Object.assign(seen, data));

		// The second client is over the limit: it leaves A for B, and does not come back.
		expect(await until(() => connected(second)[0] === b.url, 8000)).to.be(true);
		expect(peerUrls(second)).to.eql([b.url]);
		expect(connected(first)).to.eql([a.url]);
		await wait(1500);
		expect(peerUrls(second)).to.eql([b.url]);
		// The two relays are still connected, and pass on what the clients write.
		expect(connected(b.gun).length + connected(a.gun).length).to.be.above(0);
		first.get('mob').get('hello').put('world');
		expect(await until(() => seen.hello === 'world', 8000)).to.be(true);
	});

	it('keeps a client when there is no other relay', async () => {
		const a = await relay([], 1);
		const first = client(a.url);
		const second = client(a.url);
		first.get('x').on(() => {});
		second.get('x').on(() => {});
		await wait(2500);
		expect(connected(first)).to.eql([a.url]);
		expect(connected(second)).to.eql([a.url]);
	});

	it('is only believed by a peer that dialed it, and only for addresses of relays', async () => {
		const gun = Gun({ ...common(), radisk: false, axe: false, peers: [] });
		const mesh = gun.back('opt.mesh');
		const dialed = [];
		mesh.wire = (peer) => dialed.push(peer.url);
		const connect = (id, url) => {
			const peer = { id, url, wire: { close() {}, send() {} } };
			mesh.hi(peer);
			return peer;
		};
		const stranger = connect('stranger');
		mesh.hear({ '#': 'm1', dam: 'mob', peers: { 'http://evil.example/gun': {} } }, stranger);
		expect(dialed).to.eql([]);

		const relayPeer = connect('http://relay.example/gun', 'http://relay.example/gun');
		mesh.hear(
			{ '#': 'm2', dam: 'mob', peers: { 'javascript:alert(1)': {}, 'file:///etc/passwd': {} } },
			relayPeer
		);
		expect(dialed).to.eql([]);
		expect(peerUrls(gun)).to.contain('http://relay.example/gun');

		mesh.hear({ '#': 'm3', dam: 'mob', peers: { 'http://other.example/gun': {} } }, relayPeer);
		expect(dialed).to.eql(['http://other.example/gun']);
		expect(peerUrls(gun)).to.eql(['stranger', 'http://other.example/gun']);
	});

	it('is left for good, unless the other relay does not answer', async () => {
		const a = await relay([], 9);
		const gun = Gun({
			...common(),
			peers: [a.url],
			axe: false,
			super: false,
			radisk: false,
			ws: undefined,
			lack: 1500
		});
		gun.get('x').on(() => {});
		expect(await until(() => connected(gun)[0] === a.url, 5000)).to.be(true);
		// A sends it on to a relay that does not exist.
		const dead = 'http://127.0.0.1:9/gun';
		const peer = gun.back('opt.peers')[a.url];
		gun.back('opt.mesh').hear({ '#': 'go', dam: 'mob', peers: { [dead]: {} } }, peer);
		expect(peerUrls(gun)).to.eql([dead]);
		expect(await until(() => connected(gun)[0] === a.url, 8000)).to.be(true);
		expect(peerUrls(gun)).to.eql([a.url]);
	});
});
