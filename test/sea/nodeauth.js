// Integration test for SEA user accounts between a Node client and a relay, both in this process on port 8765.
// Run on its own with `mocha test/sea/nodeauth.js`: it exits the process when finished.
const Gun = require('../../index.js');
const SEA = require('../../sea.js');
const expect = require('../expect');
const http = require('http');
require('../../lib/promise');

let gunClient;
let server;

describe('SEA node client auth', () => {
	it('should  start server', (done) => {
		server = http.createServer().listen(8765, done);

		const gunConfig = {
			web: server
		};

		Gun(gunConfig);
		gunClient = Gun({
			file: 'radataclient',
			peers: ['http://localhost:8765/gun']
		});
	});

	it('should create user', (done) => {
		gunClient.user().create('gun', 'password', (ack) => {
			expect(ack.err).to.equal(undefined);
			done();
		});
	});

	it('should not create new user when exists', (done) => {
		gunClient2 = Gun({
			file: 'radataclient2',
			peers: ['http://localhost:8765/gun']
		});
		gunClient2.user().create('gun', 'password', (ack) => {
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

	// Passes if reading a missing key under a nulled node resolves instead of hanging.
	it('should not stuck on null node', async () => {
		const firstAck = await gunClient.user().get('test').promPut({ z: 1 });

		const nullAck = await gunClient.user().get('test').promPut(null);
		const missingValue = await gunClient.user().get('test').get('w');
	});

	after(() => {
		server.close(() => {});
		process.exit(-1);
	});
});
