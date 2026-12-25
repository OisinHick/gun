// Integration test for SEA user accounts between Node clients and a relay, all in this process on port 8765.
// Run on its own with `mocha --exit test/sea/nodeauth.js`: the open peer connections keep the process alive.
const Gun = require('../../index.js');
require('../../sea.js');
require('../../lib/promise');
const expect = require('../expect');
const fsrm = require('../../lib/fsrm');
const http = require('http');

const RELAY_FILE = 'radatanodeauth';
const CLIENT_FILES = ['radataclient', 'radataclient2'];

describe('SEA node client auth', () => {
	let gunClient;
	let server;

	function removeData() {
		[RELAY_FILE].concat(CLIENT_FILES).forEach((file) => {
			fsrm('', file);
		});
	}
	function createClient(file) {
		return Gun({ file, peers: ['http://localhost:8765/gun'], multicast: false });
	}

	// The user must not exist yet, so remove what an earlier run left behind.
	before(removeData);

	it('should start server', (done) => {
		server = http.createServer().listen(8765, () => {
			Gun({ web: server, file: RELAY_FILE, multicast: false });
			gunClient = createClient(CLIENT_FILES[0]);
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
		createClient(CLIENT_FILES[1])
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
		removeData();
	});
});
