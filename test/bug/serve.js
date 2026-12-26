// Gun.serve works as middleware. Run with `npx mocha --exit test/bug/serve.js`.
const expect = require('../expect');
const http = require('http');
const Gun = require('../..');

describe('Gun.serve', function () {
	this.timeout(9000);

	it('is not taken for an error handler by Express', () => {
		expect(Gun.serve.length).to.be(3);
	});

	it('serves gun.js and sea.js, and passes other requests on', async () => {
		const server = http.createServer((req, res) => {
			Gun.serve(req, res, () => {
				res.statusCode = 404;
				res.end('next');
			});
		});
		await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
		const status = (path) =>
			new Promise((resolve, reject) => {
				http
					.get({ port: server.address().port, path, agent: false }, (res) => {
						res.resume();
						resolve(res.statusCode);
					})
					.on('error', reject);
			});
		try {
			expect(await status('/gun.js')).to.be(200);
			expect(await status('/gun/sea.js')).to.be(200);
			expect(await status('/other')).to.be(404);
		} finally {
			server.close();
		}
	});
});
