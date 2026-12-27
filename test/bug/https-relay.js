// A relay on an HTTPS server: files over https:// and data between two clients over wss://.
// Uses the test certificate in test/https: self-signed, for localhost, valid until 2126. Its key is public, so
// never use it for anything else.
// Run with `npx mocha --exit test/bug/https-relay.js`.
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const expect = require('../expect');
const Gun = require('../..');

const cert = fs.readFileSync(path.join(__dirname, '../https/server.crt'));
const key = fs.readFileSync(path.join(__dirname, '../https/server.key'));

describe('A relay over HTTPS', function () {
	this.timeout(20000);
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-https-'));
	const server = https.createServer({ key, cert }, Gun.serve(path.join(__dirname, '../../examples')));
	const quiet = { multicast: false, service: false, stats: false, axe: false };

	// Accepts the test certificate, like a browser in which somebody has trusted it.
	class TrustingWebSocket extends WebSocket {
		constructor(url) {
			super(url, { ca: cert });
		}
	}
	const origin = () => 'https://localhost:' + server.address().port;
	const connect = (name) =>
		Gun({
			...quiet,
			file: path.join(folder, name),
			peers: [origin() + '/gun'],
			WebSocket: TrustingWebSocket
		});

	before((done) => {
		server.listen(0, 'localhost', () => {
			Gun({ ...quiet, file: path.join(folder, 'relay'), web: server });
			done();
		});
	});
	after(() => {
		server.close();
		fs.rmSync(folder, { recursive: true, force: true });
	});

	it('serves gun.js', (done) => {
		https.get(origin() + '/gun.js', { ca: cert }, (res) => {
			let text = '';
			res.on('data', (part) => (text += part));
			res.on('end', () => {
				expect(res.statusCode).to.be(200);
				expect(text).to.contain('Gun');
				done();
			});
		});
	});

	it('brings data from one client to another', (done) => {
		connect('alice')
			.get('https')
			.put({ hello: 'world' }, (ack) => {
				expect(ack.err).to.not.be.ok();
			});
		connect('bob')
			.get('https')
			.on((data, field, msg, listener) => {
				expect(data.hello).to.be('world');
				listener.off();
				done();
			});
	});
});
