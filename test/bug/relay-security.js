// What strangers can ask of a relay: guess the admin password, create a certificate, send mail.
// Run with `npx mocha --exit test/bug/relay-security.js`. Nothing is really sent or created.
const expect = require('../expect');
const childProcess = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const from = (remoteAddress, forwarded) => ({
	socket: { remoteAddress },
	headers: forwarded ? { 'x-forwarded-for': forwarded } : {}
});

describe('Relay security', () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-security-'));
	const saved = {};
	let env;
	before(() => {
		['PASS', 'HTTPS_CERT', 'HTTPS_KEY', 'EMAIL', 'EMAIL_TAG'].forEach(
			(name) => (saved[name] = process.env[name])
		);
		process.env.PASS = path.join(folder, 'pass');
		fs.writeFileSync(process.env.PASS, 'right\n');
		env = require('../../lib/env');
		process.env.HTTPS_CERT = path.join(folder, 'none.pem');
		env.pass.reset();
	});
	after(() => {
		Object.keys(saved).forEach((name) => {
			if (saved[name] === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = saved[name];
			}
		});
		env.pass.reset();
		fs.rmSync(folder, { recursive: true, force: true });
	});

	describe('password', () => {
		const guess = (req, count) => {
			for (let i = 0; i < count; i++) {
				env.pass('wrong' + i, null, req);
			}
		};
		it('refuses a client after 10 wrong ones, and no one else', () => {
			guess(from('8.8.8.1'), 9);
			expect(env.pass('right', null, from('8.8.8.1'))).to.be(true); // and starts again
			guess(from('8.8.8.1'), 10);
			expect(env.pass('right', null, from('8.8.8.1'))).to.be(false);
			expect(env.pass('right', null, from('8.8.8.2'))).to.be(true);
		});
		it('says so in the callback', (done) => {
			guess(from('8.8.8.3'), 10);
			env.pass(
				'right',
				(valid, blocked) => {
					expect(valid).to.be(false);
					expect(blocked).to.be(true);
					done();
				},
				from('8.8.8.3')
			);
		});
		it('counts guesses that are made at the same time', (done) => {
			let left = 30;
			for (let i = 0; i < 30; i++) {
				env.pass(
					i === 29 ? 'right' : 'wrong' + i,
					(valid) => {
						expect(valid).to.be(false);
						--left || done();
					},
					from('8.8.8.4')
				);
			}
		});
		it('counts the same wrong password once', () => {
			for (let i = 0; i < 50; i++) {
				env.pass('old password', null, from('8.8.8.5'));
			}
			expect(env.pass('right', null, from('8.8.8.5'))).to.be(true);
		});
		it('lets go after the waiting time', () => {
			const now = Date.now;
			guess(from('8.8.8.6'), 10);
			try {
				Date.now = () => now() + 1000 * 60 * 16;
				expect(env.pass('right', null, from('8.8.8.6'))).to.be(true);
			} finally {
				Date.now = now;
			}
		});
		it('tells clients behind a proxy apart, and does not believe the header of others', () => {
			guess(from('10.0.0.1', '1.1.1.1, 9.9.9.1'), 10);
			expect(env.pass('right', null, from('10.0.0.1', '9.9.9.1'))).to.be(false);
			expect(env.pass('right', null, from('10.0.0.1', '9.9.9.2'))).to.be(true);
			for (let i = 0; i < 10; i++) {
				env.pass('wrong' + i, null, from('8.8.8.7', '9.9.8.' + i));
			}
			expect(env.pass('right', null, from('8.8.8.7', '9.9.8.99'))).to.be(false);
			for (let i = 0; i < 100; i++) {
				env.pass('wrong' + i, null, from('10.0.0.2', '9.9.7.' + i));
			}
			expect(env.pass('right', null, from('10.0.0.2', '9.9.6.1'))).to.be(false);
		});
		it('counts an IPv6 network as one client', () => {
			for (let i = 0; i < 10; i++) {
				env.pass('wrong' + i, null, from('2600:1:2:3::' + i));
			}
			expect(env.pass('right', null, from('2600:1:2:3:4:5:6:7'))).to.be(false);
			expect(env.pass('right', null, from('2600:1:2:4::1'))).to.be(true);
		});
		it('answers 429 to a file request', (done) => {
			// A real file server, with the client address as a proxy on this machine would report it.
			fs.writeFileSync(path.join(folder, '.env'), 'secret');
			const web = http.createServer(require('../../lib/serve')(folder)).listen(0, '127.0.0.1', async () => {
				const ask = (password) =>
					new Promise((resolve) => {
						const headers = { 'x-pass': password, 'x-forwarded-for': '8.8.8.8' };
						http.get({ host: '127.0.0.1', port: web.address().port, path: '/.env', headers }, (res) => {
							res.resume();
							resolve(res.statusCode);
						});
					});
				const codes = [await ask('right'), await ask('wrong')];
				guess(from('127.0.0.1', '8.8.8.8'), 10);
				codes.push(await ask('right'));
				web.close();
				try {
					expect(codes).to.eql([200, 403, 429]);
					done();
				} catch (error) {
					done(error);
				}
			});
		});
	});

	describe('certificate', () => {
		// lib/service.js saves the address in the folder of the app, which is this repository here.
		after(() => {
			const file = path.join(env.app, '.email');
			try {
				if (fs.readFileSync(file, 'utf8') === 'me@example.com') {
					fs.unlinkSync(file);
				}
			} catch (e) {}
		});
		it('needs the code from the log', () => {
			const said = [];
			const mesh = { hear: {}, say: (msg) => said.push(msg) };
			const log = console.log;
			const execFile = childProcess.execFile;
			const lines = [];
			const runs = [];
			try {
				console.log = (line) => lines.push('' + line);
				childProcess.execFile = (command, args) => runs.push(args[0]);
				require('../../lib/service')({ opt: { mesh, service: false } });
				const ask = (code) =>
					mesh.hear.service(
						{ dam: 'service', try: 'https', email: 'me@example.com', domain: 'relay.example.com', code },
						{ wire: {} }
					);
				ask();
				ask('');
				ask('0123456789abcdef');
				ask({});
				expect(runs).to.eql([]);
				expect(said.length).to.be(4);
				expect(lines.length).to.be(1);
				ask(lines[0].split(' ').pop());
				expect(runs.length).to.be(1);
				expect(runs[0]).to.contain('https.sh');
			} finally {
				console.log = log;
				childProcess.execFile = execFile;
			}
		});
	});

	describe('mail', () => {
		const Gun = require('../..');
		const file = require.resolve('../../lib/email');
		const off = {
			localStorage: false,
			radisk: false,
			rfs: false,
			multicast: false,
			service: false,
			axe: true
		};
		let realEmail;
		before(() => {
			require(file);
			realEmail = require.cache[file].exports;
			require.cache[file].exports = { send() {} };
		});
		after(() => (require.cache[file].exports = realEmail));

		const relay = (allowed) => {
			process.env.EMAIL_TAG = allowed;
			return Gun(off).back('opt.mesh');
		};
		// The answer to asking for a mail; undefined when it is accepted.
		let count = 0;
		const tag = (mesh, email, address) => {
			let answer;
			const say = mesh.say;
			mesh.say = (msg) => (answer = msg.err);
			mesh.hear.tag(
				{ email, src: 'https://example.com/' },
				{ wire: { _socket: { remoteAddress: address || '8.8.4.' + ++count } } }
			);
			mesh.say = say;
			return answer;
		};

		it('is off unless the operator allows it', () => {
			expect(relay('').hear.tag).to.be(undefined);
		});
		it('only goes to the addresses that the operator lists', async () => {
			const mesh = relay('me@example.com, @example.org');
			expect(tag(mesh, 'me@example.com')).to.be(undefined);
			expect(tag(mesh, 'Any@Example.org')).to.be(undefined);
			expect(tag(mesh, 'you@example.com')).to.be('not allowed');
			expect(tag(mesh, 'me@badexample.org')).to.be('not allowed');
			expect(tag(mesh, 'me@sub.example.org')).to.be('not allowed');
			await wait(1);
		});
		it('is limited per client, not per connection', () => {
			const mesh = relay('*');
			expect(tag(mesh, 'a@example.com', '8.8.5.1')).to.be(undefined);
			expect(tag(mesh, 'b@example.com', '8.8.5.1')).to.be('too fast');
			expect(tag(mesh, 'b@example.com', '8.8.5.2')).to.be(undefined);
		});
	});
});
