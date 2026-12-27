// The file server, and what one client can do to a relay. Run with `npx mocha --exit test/bug/network.js`.
const expect = require('../expect');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const Gun = require('../..');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const off = {
	localStorage: false,
	radisk: false,
	rfs: false,
	multicast: false,
	service: false,
	stats: false,
	axe: true
};
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

// A fake connection: `url` makes it a peer that we dialed.
function connect(mesh, id, url) {
	const peer = { id: url || id, url, heard: [], wire: { close() {} } };
	peer.wire.send = (raw) => peer.heard.push(...[].concat(JSON.parse(raw)));
	mesh.hi(peer);
	return peer;
}

describe('File server', () => {
	const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gun-network-')));
	const large = path.join(folder, 'sub', 'large.bin');
	const LARGE = 2e7; // more than the socket buffers hold
	let web;
	before(async () => {
		fs.mkdirSync(path.dirname(large));
		fs.writeFileSync(large, Buffer.alloc(LARGE));
		web = http.createServer(Gun.serve(folder));
		await listen(web);
	});
	after(() => {
		web.close();
		fs.rmSync(folder, { recursive: true, force: true });
	});
	// Sends a request, and calls onData for what comes back. Returns the socket.
	function ask(url, headers, onData) {
		const socket = net.connect(web.address().port, '127.0.0.1');
		socket.on('error', () => {});
		if (onData) {
			socket.on('data', onData);
		}
		socket.write('GET ' + url + ' HTTP/1.1\r\nHost: x\r\n' + headers + '\r\n');
		return socket;
	}
	const get = (url, headers) =>
		new Promise((resolve, reject) => {
			const request = { host: '127.0.0.1', port: web.address().port, path: url, headers, agent: false };
			http
				.get(request, (res) => {
					let size = 0;
					res.on('data', (data) => (size += data.length));
					res.on('end', () => resolve({ code: res.statusCode, size, tag: res.headers.etag }));
				})
				.on('error', reject);
		});

	it('closes the file when the client leaves early', async function () {
		if (!fs.existsSync('/proc/self/fd')) {
			return this.skip();
		}
		this.timeout(20000);
		// Leave at many different moments: before the file is open, and after.
		for (let i = 0; i < 300; i++) {
			const socket = ask('/sub/large.bin', i % 2 ? 'Range: bytes=0-19999990\r\n' : '');
			await new Promise((resolve) => socket.on('connect', resolve));
			if (i % 3) {
				await new Promise(setImmediate);
			}
			if (i % 5 === 0) {
				await wait(1);
			}
			socket.destroy();
		}
		await wait(500);
		const open = fs.readdirSync('/proc/self/fd').filter((fd) => {
			try {
				return fs.readlinkSync('/proc/self/fd/' + fd) === large;
			} catch (error) {
				return false; // that of readdirSync itself
			}
		});
		expect(open.length).to.be(0);
	});

	it('does not send more than it said when the file grows', async () => {
		const file = path.join(folder, 'sub', 'log.txt');
		fs.writeFileSync(file, Buffer.alloc(LARGE));
		let received = 0;
		let head = '';
		const socket = ask('/sub/log.txt', '', (data) => {
			received += data.length;
			if (!head) {
				head = data.toString('latin1').split('\r\n\r\n')[0];
				socket.pause();
				fs.appendFileSync(file, Buffer.alloc(1e6));
				setTimeout(() => socket.resume(), 50);
			}
		});
		await wait(700);
		socket.destroy();
		expect(head).to.contain('Content-Length: ' + LARGE);
		expect(received - head.length - 4).to.be(LARGE);
	});

	it('sends the whole file when If-Range is about another version', async () => {
		const part = { Range: 'bytes=0-9' };
		const { tag, size, code } = await get('/sub/large.bin', part);
		expect([code, size]).to.eql([206, 10]);
		expect((await get('/sub/large.bin', { ...part, 'If-Range': tag })).size).to.be(10);
		const other = await get('/sub/large.bin', { ...part, 'If-Range': '"other"' });
		expect([other.code, other.size]).to.eql([200, LARGE]);
	});
});

describe('A client of a relay', function () {
	this.timeout(9000);

	it('cannot make it keep connections to a server that does not answer', async () => {
		const sockets = new Set();
		let total = 0;
		const silent = net.createServer((socket) => {
			total++;
			sockets.add(socket);
			socket.on('error', () => {});
			socket.on('close', () => sockets.delete(socket));
			socket.resume();
		});
		await listen(silent);
		const mesh = Gun({ ...off, lack: 1000 }).back('opt.mesh');
		const client = connect(mesh, 'client');
		const url = 'http://127.0.0.1:' + silent.address().port + '/';
		try {
			for (let i = 0; i < 300; i++) {
				mesh.hear({ '#': 'opt' + i, dam: 'opt', opt: { peers: url + i } }, client);
			}
			await wait(600);
			expect(total).to.be(99);
			await wait(1000);
			expect(sockets.size).to.be(0);
			// And then it takes others.
			mesh.hear({ '#': 'again', dam: 'opt', opt: { peers: url + 'again' } }, client);
			await wait(200);
			expect(total).to.be(100);
		} finally {
			sockets.forEach((socket) => socket.destroy());
			silent.close();
		}
	});

	it('does not fill the list of relays: one that restarts replaces itself', () => {
		const gun = Gun(off);
		const mesh = gun.back('opt.mesh');
		const url = 'http://other.invalid/gun';
		for (let i = 0; i < 120; i++) {
			const relay = connect(mesh, null, url);
			mesh.hear({ '#': 'pid' + i, dam: '?', pid: 'pid' + i, '@': 'x' }, relay);
			mesh.bye(relay);
		}
		expect(Object.keys(gun.back('axe').up)).to.eql(['pid119']);
		for (let i = 0; i < 120; i++) {
			const relay = connect(mesh, null, url + i);
			mesh.hear({ '#': 'more' + i, dam: '?', pid: 'more' + i, '@': 'x' }, relay);
			mesh.bye(relay);
		}
		expect(Object.keys(gun.back('axe').up).length).to.be(99);
	});

	it('is not subscribed to a LEX query', () => {
		const mesh = Gun(off).back('opt.mesh');
		const client = connect(mesh, 'client');
		mesh.hear({ '#': 'one', get: { '#': 'soul' } }, client);
		for (let i = 0; i < 9; i++) {
			mesh.hear({ '#': 'lex' + i, get: { '#': { '*': 'so' } } }, client);
		}
		expect([...client.sub.keys()]).to.eql(['soul']);
	});

	it('cannot fill the statistics with made up origins', async () => {
		const WebSocket = require('ws');
		const web = http.createServer();
		await listen(web);
		Gun({ ...off, web });
		const url = 'ws://127.0.0.1:' + web.address().port + '/gun';
		const before = console.STAT.sites;
		console.STAT.sites = Object.create(null);
		for (let i = 0; i < 999; i++) {
			console.STAT.sites['http://known' + i] = 1;
		}
		try {
			for (const origin of ['http://' + 'x'.repeat(300), 'http://a', 'http://b', 'http://c']) {
				const socket = new WebSocket(url, { origin });
				await new Promise((resolve) => socket.on('open', resolve));
				socket.terminate();
			}
			const sites = Object.keys(console.STAT.sites);
			expect(sites.length).to.be(1000);
			expect(sites[999]).to.be('http://a');
		} finally {
			console.STAT.sites = before;
			web.close();
		}
	});
});

describe('Notification mail', () => {
	const file = require.resolve('../../lib/email');
	const allowed = process.env.EMAIL_TAG;
	const later = setTimeout;
	let realEmail;
	let sent;
	let timers;
	let mesh;
	let count = 0;
	before(() => {
		require(file);
		realEmail = require.cache[file].exports;
		require.cache[file].exports = { send: (mail) => sent.push(mail) };
		process.env.EMAIL_TAG = '*';
	});
	after(() => {
		require.cache[file].exports = realEmail;
		if (allowed === undefined) {
			delete process.env.EMAIL_TAG;
		} else {
			process.env.EMAIL_TAG = allowed;
		}
	});
	beforeEach(() => {
		sent = [];
		timers = new Set();
		mesh = Gun(off).back('opt.mesh');
	});
	// Lets the relay hear a message from a new client, and keeps the timers that it sets for mail.
	function hear(msg) {
		const clear = clearTimeout;
		global.setTimeout = (callback, ms) => {
			const timer = { callback, ms };
			timers.add(timer);
			return timer;
		};
		global.clearTimeout = (timer) => timers.delete(timer) || clear(timer);
		count++;
		const remoteAddress = '9.0.' + (count >> 8) + '.' + (count & 255);
		try {
			mesh.hear.tag(msg, { wire: { _socket: { remoteAddress } } });
		} finally {
			global.setTimeout = later;
			global.clearTimeout = clear;
		}
	}
	const tag = (email, link) => hear({ email, src: 'https://example.com/' + link });
	// The time has come for all mail that waits.
	function deliver() {
		const due = [...timers];
		timers.clear();
		due.forEach((timer) => timer.callback());
		return sent.splice(0);
	}
	const keyIn = (mail) => /key: '(\w+)'/.exec(mail.text)[1];

	it('says how to stop it', () => {
		tag('me@example.com', 'a');
		const [mail] = deliver();
		expect(mail.to).to.be('me@example.com');
		expect(mail.text).to.contain("say({dam: 'tag', key: '" + keyIn(mail) + "', rate: 0})");
		expect(mail.text).to.contain('https://example.com/a');
	});

	[0, null, Infinity, 'Infinity'].forEach((rate) => {
		it('stops with rate ' + JSON.stringify(rate) + ', and starts again with another one', () => {
			tag('me@example.com', 'a');
			const key = keyIn(deliver()[0]);
			tag('me@example.com', 'waiting');
			expect(timers.size).to.be(1);
			hear({ key, rate });
			expect(timers.size).to.be(0);
			tag('me@example.com', 'later');
			tag('ME@example.com', 'later');
			expect(timers.size).to.be(0);
			hear({ key }); // no rate, so this is a mistake
			tag('me@example.com', 'later');
			expect(deliver()).to.eql([]);

			hear({ key, rate: 1000 * 60 * 60 });
			tag('me@example.com', 'again');
			expect([...timers][0].ms).to.be(1000 * 60 * 60);
			const [mail] = deliver();
			expect(keyIn(mail)).to.be(key);
			expect(mail.text).to.contain('https://example.com/again');
			expect(mail.text).not.to.contain('waiting');
			expect(mail.text).not.to.contain('later');
		});
	});

	it('remembers who wants none when there are many recipients', () => {
		tag('me@example.com', 'a');
		hear({ key: keyIn(deliver()[0]), rate: 0 });
		for (let i = 0; i < 1100; i++) {
			tag('user' + i + '@example.com', 'a');
			deliver(); // so that this one can be forgotten
		}
		tag('me@example.com', 'b');
		expect(deliver()).to.eql([]);
		tag('new@example.com', 'b');
		expect(deliver().length).to.be(1);
	});

	it('keeps links that come while a mail is being sent', () => {
		const email = require.cache[file].exports;
		const send = email.send;
		tag('me@example.com', 'a');
		email.send = (mail, callback) => {
			tag('me@example.com', 'b');
			callback();
		};
		try {
			deliver();
		} finally {
			email.send = send;
		}
		expect(deliver()[0].text).to.contain('https://example.com/b');
	});
});
