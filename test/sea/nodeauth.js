// Integration test for SEA user accounts between Node clients and a relay, all in this process.
// Run on its own with `mocha --exit test/sea/nodeauth.js`: the open peer connections keep the process alive.
const Gun = require('../../index.js');
require('../../sea.js');
require('../../lib/promise');
const expect = require('../expect');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

describe('SEA node client auth', () => {
	let gunClient;
	let server;
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-nodeauth-'));

	function createClient(name) {
		const peers = ['http://127.0.0.1:' + server.address().port + '/gun'];
		return Gun({ file: path.join(folder, name), peers, multicast: false, service: false, stats: false });
	}

	it('should start server', (done) => {
		server = http.createServer().listen(0, '127.0.0.1', () => {
			Gun({ web: server, file: path.join(folder, 'relay'), multicast: false, service: false, stats: false });
			gunClient = createClient('client1');
			done();
		});
	});

	it('should create user', (done) => {
		gunClient.user().create('gun', 'password', (ack) => {
			expect(ack.err).to.equal(undefined);
			done();
		});
	});

	it('should not create new user when exists', (done) => {
createClient('client2')
			.user()
			.create('gun', 'password', (ack) => {
				expect(ack.err).to.equal('User already created!');
				done();
			});
	});

	it('should auth user', (done) => {
		gunClient.user().auth('gun', 'password', (ack) => {
			expect(ack.err).to.equal(undefined);
			done();
		});
	});

	// Reading a missing key under a nulled node must resolve instead of hanging.
	it('should not get stuck on a null node', async () => {
		await gunClient.user().get('test').promPut({ z: 1 });
		await gunClient.user().get('test').promPut(null);
		const missing = await gunClient.user().get('test').get('w');
		expect(missing).to.be(undefined);
	});

	after(() => {
		server.close();
		fs.rmSync(folder, { recursive: true, force: true });
	});
});
