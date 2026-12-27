// A relay between several peers: answers must reach everyone who asked, and two relays that dialed each
// other must keep the same connection. Both made test/panic/axe/4get_subs.js slow or fail now and then.
// Run with `npx mocha --exit test/bug/relay-answers.js`.
const expect = require('../expect');
const http = require('http');
const Gun = require('../..');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const off = { localStorage: false, radisk: false, rfs: false, multicast: false, file: 'radatatest_relay' };

// A connected peer that keeps the messages it is sent.
function connect(mesh, id, url) {
	const peer = { id: url || id, url, heard: [], wire: { close() {} } };
	peer.wire.send = (raw) => peer.heard.push(...[].concat(JSON.parse(raw)));
	mesh.hi(peer);
	return peer;
}

describe('Relay', () => {
	it('passes on the second answer with the same data', async () => {
		const mesh = Gun({ ...off, axe: false }).back('opt.mesh');
		const [source, alice, bob] = ['source', 'alice', 'bob'].map((id) => connect(mesh, id));
		const answer = (request, hello, state) =>
			mesh.hear(
				{
					'#': 'answer-' + request,
					'@': request,
					'##': 1,
					put: { a: { _: { '#': 'a', '>': { hello: state } }, hello } }
				},
				source
			);
		const heard = (peer, request) => peer.heard.find((msg) => msg['@'] === request && msg.put);

		mesh.hear({ '#': 'from-alice', get: { '#': 'a' } }, alice);
		mesh.hear({ '#': 'from-bob', get: { '#': 'a' } }, bob);
		mesh.hear({ '#': 'late', get: { '#': 'a' } }, bob);
		await wait(50);
		answer('from-alice', 'world', 5);
		answer('from-bob', 'world', 5);
		answer('late', 'old', 2); // older than what the relay has by now
		await wait(300);
		expect(heard(alice, 'from-alice').put.a.hello).to.be('world');
		expect(heard(bob, 'from-bob').put.a.hello).to.be('world');
		expect(heard(bob, 'late').put.a.hello).to.be('world');
	});

	// test/panic/3puts.js: of many writes at once, some reached the relay first as the answer to a read.
	it('passes on a write that an answer or a repair has overtaken, once', async () => {
		const mesh = Gun({ ...off, axe: false }).back('opt.mesh');
		const [alice, bob] = ['alice', 'bob'].map((id) => connect(mesh, id));
		const send = (id, soul, value, more) =>
			mesh.hear(
				{ '#': id, put: { [soul]: { _: { '#': soul, '>': { hello: 5 } }, hello: value } }, ...more },
				alice
			);
		const ok = { ok: { '@': 3, '/': 1 } };
		const passedOn = (id) => bob.heard.filter((msg) => msg['#'] === id).length;
		mesh.hear({ '#': 'read', get: { '#': 'a' } }, bob);
		await wait(50);
		send('answer', 'a', 'world', { '@': 'read' });
		send('repair', 'b', 'world');
		await wait(100);
		send('write-a', 'a', 'world', ok);
		send('write-b', 'b', 'world', ok);
		await wait(100);
		send('again', 'a', 'world', ok);
		send('lower', 'b', 'aaa', ok); // the same time, but another value, which loses
		await wait(200);
		expect(passedOn('write-a')).to.be(1);
		expect(passedOn('write-b')).to.be(1);
		expect(passedOn('again')).to.be(0);
		expect(passedOn('lower')).to.be(0);
	});

	// test/panic/map-late-subscribe.js: "No ACK yet" for a write that came after a newer one.
	it('acknowledges a write that a newer one has replaced, when it has a disk', async function () {
		this.timeout(9000);
		const folder = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gun-answers-'));
		const acks = async (options) => {
			const gun = Gun({ ...off, axe: false, stats: false, ...options });
			const mesh = gun.back('opt.mesh');
			const [alice, bob] = ['alice', 'bob'].map((id) => connect(mesh, id));
			const send = (id, value, state, more) =>
				mesh.hear(
					{ '#': id, put: { a: { _: { '#': 'a', '>': { hello: state } }, hello: value } }, ...more },
					alice
				);
			const ok = { ok: { '@': 3, '/': 1 } };
			send('new', 'new', 7, ok);
			await wait(600);
			send('old', 'old', 5, ok);
			send('unasked', 'old', 4);
			// Two writes in one turn, the newer one first; the older one also has a field of its own.
			const both = (id, hello, state) =>
				mesh.hear(
					{ '#': id, put: { b: { _: { '#': 'b', '>': { hello: state, [id]: 5 } }, hello, [id]: 1 } }, ...ok },
					alice
				);
			both('first', 'new', 7);
			both('second', 'old', 5);
			await wait(600);
			expect(gun._.graph.a.hello).to.be('new');
			expect(bob.heard.some((msg) => msg['#'] === 'old')).to.be(false);
			return ['new', 'old', 'unasked', 'first', 'second'].map(
				(id) => alice.heard.filter((msg) => msg['@'] === id && msg.ok && !msg.err).length
			);
		};
		expect(await acks({ radisk: true, rfs: true, file: folder + '/data' })).to.eql([1, 1, 0, 1, 1]);
		expect(await acks({})).to.eql([0, 0, 0, 0, 0]);
		require('fs').rmSync(folder, { recursive: true, force: true });
	});

	it('acknowledges writes of a peer whose clock is ahead', async function () {
		this.timeout(9000);
		const folder = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gun-answers-'));
		const gun = Gun({ ...off, axe: false, stats: false, radisk: true, rfs: true, file: folder + '/data' });
		const mesh = gun.back('opt.mesh');
		const alice = connect(mesh, 'alice');
		const send = (id, soul, state) =>
			mesh.hear(
				{
					'#': id,
					put: { [soul]: { _: { '#': soul, '>': { hello: state } }, hello: id } },
					ok: { '@': 3, '/': 1 }
				},
				alice
			);
		const now = Gun.state();
		send('alone', 'a', now + 150);
		send('older', 'b', now + 150);
		send('newer', 'b', now + 100);
		send('newest', 'b', now + 160);
		await wait(1000);
		const acks = (id) => alice.heard.filter((msg) => msg['@'] === id && msg.ok && !msg.err).length;
		expect(['alone', 'older', 'newer', 'newest'].map(acks)).to.eql([1, 1, 1, 1]);
		expect(gun._.graph.b.hello).to.be('newest');
		// Postponed, and replaced before its time comes.
		send('late', 'c', Gun.state() + 200);
		gun._.graph.c = Gun.state.ify({}, 'hello', Gun.state() + 300, 'theirs', 'c');
		await wait(800);
		expect(acks('late')).to.be(1);
		expect(gun._.graph.c.hello).to.be('theirs');
		require('fs').rmSync(folder, { recursive: true, force: true });
	});

	// test/panic/chat.js: a large node was not complete in about 1 of 80 runs.
	it('keeps the parts of a node apart when their hashes are the same', async () => {
		const mesh = Gun({ ...off, axe: false }).back('opt.mesh');
		const [source, alice] = ['source', 'alice'].map((id) => connect(mesh, id));
		mesh.hear({ '#': 'whole', get: { '#': 'a' } }, alice);
		await wait(50);
		const part = (id, key, hash) =>
			mesh.hear(
				{ '#': id, '@': 'whole', '##': hash, put: { a: { _: { '#': 'a', '>': { [key]: 5 } }, [key]: 1 } } },
				source
			);
		part('p1', 'x', 7);
		part('p2', 'y', 7);
		part('p3', 'x', 7); // the same data again
		await wait(100);
		expect(alice.heard.filter((msg) => msg['@'] === 'whole').map((msg) => msg['#'])).to.eql(['p1', 'p2']);
	});
	it('sends all parts of its own node when their hashes are the same', async () => {
		const gun = Gun({ ...off, axe: false });
		const mesh = gun.back('opt.mesh');
		const alice = connect(mesh, 'alice');
		const large = {};
		for (let i = 0; i < 40; i++) {
			large['key' + i] = i;
		}
		gun.get('a').put(large);
		await wait(50);
		const hash = String.hash;
		String.hash = () => 7;
		try {
			mesh.hear({ '#': 'whole', get: { '#': 'a' } }, alice);
			await wait(200);
		} finally {
			String.hash = hash;
		}
		const keys = new Set();
		alice.heard.forEach((msg) => msg.put && Object.keys(msg.put.a).forEach((key) => keys.add(key)));
		expect(keys.size).to.be(41); // and '_'
	});

	it('sends an answer whose hash is 0', async () => {
		const gun = Gun({ ...off, axe: false });
		const mesh = gun.back('opt.mesh');
		const alice = connect(mesh, 'alice');
		gun.get('a').put({ b: 1 });
		await wait(50);
		const hash = String.hash;
		String.hash = () => 0;
		try {
			mesh.hear({ '#': 'whole', get: { '#': 'a' } }, alice);
			await wait(200);
		} finally {
			String.hash = hash;
		}
		expect(alice.heard.some((msg) => msg.put && msg.put.a.b === 1)).to.be(true);
	});
	it('gives parts with the same hash different ones for older peers', async () => {
		const gun = Gun({ ...off, axe: false });
		const mesh = gun.back('opt.mesh');
		const alice = connect(mesh, 'alice');
		const large = {};
		for (let i = 0; i < 300; i++) {
			large['key' + i] = i;
		}
		gun.get('a').put(large);
		await wait(50);
		const hash = String.hash;
		String.hash = (text, start) => hash(text, start) & 127; // few enough that some are the same
		try {
			mesh.hear({ '#': 'whole', get: { '#': 'a' } }, alice);
			await wait(300);
		} finally {
			String.hash = hash;
		}
		const parts = alice.heard.filter((msg) => msg.put && msg['@'] === 'whole');
		expect(parts.length).to.be.above(9);
		expect(new Set(parts.map((msg) => msg['##'])).size).to.be(parts.length);
	});

	describe('that dialed another relay, which dialed back', () => {
		const url = 'http://other.invalid/gun';

		// A web server makes it a relay, which sends a key over the connections that it dials.
		const relay = (pid) => Gun({ ...off, pid, axe: true, web: http.createServer() });
		// The other relay shows that `theirs` comes from it: it returns the key that it got over `ours`.
		async function prove(mesh, ours, theirs) {
			await wait(20);
			const { key } = ours.heard.find((msg) => msg.dam === 'relay');
			mesh.hear({ '#': String.random(9), dam: 'relay', proof: key }, theirs);
		}

		// Returns whether our own connection is the one that stays.
		async function keepsOurs(ourPid, theirPid, order) {
			const gun = relay(ourPid);
			const mesh = gun.back('opt.mesh');
			gun.back('axe').settle = 100;
			const peers = { ours: connect(mesh, null, url), theirs: connect(mesh, 'theirs') };
			for (const name of order) {
				mesh.hear({ '#': String.random(9), dam: '?', pid: theirPid, '@': 'x' }, peers[name]);
			}
			// Both stay open for a while, so that the relays can show each other who they are.
			expect(!!peers.ours.wire && !!peers.theirs.wire).to.be(true);
			await prove(mesh, peers.ours, peers.theirs);
			await wait(300);
			expect(!!peers.ours.wire).not.to.be(!!peers.theirs.wire);
			return !!peers.ours.wire;
		}

		it('moves subscriptions to the connection that stays, and dials again when that closes', async () => {
			const gun = relay('b');
			const mesh = gun.back('opt.mesh');
			gun.back('axe').settle = 100;
			const dialed = [];
			mesh.wire = (peer) => dialed.push(peer.url);
			const ours = connect(mesh, null, url);
			const theirs = connect(mesh, 'theirs');
			mesh.hear({ '#': 'ask', get: { '#': 'subscribed' } }, ours);
			['ours', 'theirs'].forEach((name, i) =>
				mesh.hear({ '#': 'pid' + i, dam: '?', pid: 'a', '@': 'x' }, i ? theirs : ours)
			);
			await prove(mesh, ours, theirs);
			await wait(300);
			expect(ours.wire).not.to.be.ok();
			gun.get('subscribed').put({ news: 1 });
			await wait(300);
			expect(theirs.heard.some((msg) => msg.put && msg.put.subscribed)).to.be(true);

			expect(gun.back('opt.peers')).not.to.have.key(url);
			dialed.length = 0;
			mesh.bye(theirs);
			expect(dialed).to.eql([url]);
			expect(gun.back('opt.peers')).to.have.key(url);
		});

		[
			['ours', 'theirs'],
			['theirs', 'ours'],
			['ours', 'theirs', 'ours']
		].forEach((order) => {
			it('keeps the one dialed by the smaller pid: ' + order.join(', '), async () => {
				expect(await keepsOurs('a', 'b', order)).to.be(true);
				expect(await keepsOurs('b', 'a', order)).to.be(false);
			});
		});

		it('is not cut off from it by a client that claims its pid', async () => {
			const gun = relay('b');
			const mesh = gun.back('opt.mesh');
			gun.back('axe').settle = 100;
			const ours = connect(mesh, null, url);
			const theirs = connect(mesh, 'theirs');
			const client = connect(mesh, 'client');
			mesh.hear({ '#': 'pid1', dam: '?', pid: 'a', '@': 'x' }, ours);
			mesh.hear({ '#': 'pid2', dam: '?', pid: 'a', '@': 'x' }, client);
			await wait(300);
			expect(ours.wire).to.be.ok();

			// The relay itself dials us, and ours goes. When it leaves, we dial it again.
			mesh.hear({ '#': 'pid3', dam: '?', pid: 'a', '@': 'x' }, theirs);
			await prove(mesh, ours, theirs);
			await wait(300);
			expect(ours.wire).not.to.be.ok();
			const dialed = [];
			mesh.wire = (peer) => dialed.push(peer.url);
			mesh.bye(theirs);
			expect(client.wire).to.be.ok();
			expect(dialed).to.eql([url]);
		});
	});
});
