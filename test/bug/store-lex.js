// A relay must answer every kind of LEX query, also when the node is in its memory already. It used to
// ignore {'=': key} and {'*': prefix} then (lib/store.js).
// Run with `npx mocha --exit test/bug/store-lex.js`.
const http = require('http');
const WebSocket = require('ws');
const expect = require('../expect');
const Gun = require('../..');

describe('LEX queries to a relay', function () {
	const file = 'radatatest_store_lex';
	let socket;
	let server;
	const waiting = new Map();

	// Sends a GET over the wire and resolves with the names of the fields in the first answer.
	function ask(get) {
		const id = String.random(9);
		return new Promise((resolve) => {
			waiting.set(id, resolve);
			socket.send(JSON.stringify({ '#': id, get }));
		});
	}

	before((done) => {
		require('../../lib/fsrm')(file);
		server = http.createServer().listen(0, () => {
			const gun = Gun({ file, web: server, axe: false, multicast: false });
			gun.get('node').put({ a: 1, b: 2 }, () => {
				socket = new WebSocket('ws://localhost:' + server.address().port + '/gun');
				socket.on('open', () => done());
				socket.on('message', (raw) => {
					[].concat(JSON.parse(raw)).forEach((msg) => {
						const resolve = waiting.get(msg['@']);
						if (resolve) {
							waiting.delete(msg['@']);
							const node = (msg.put || {}).node || {};
							resolve(Object.keys(node).filter((key) => key !== '_'));
						}
					});
				});
			});
		});
	});
	after(() => {
		socket.close();
		server.close();
		require('../../lib/fsrm')(file);
	});

	// Ask everything twice: the first round brings the node into memory.
	[1, 2].forEach((round) => {
		it('answers all queries, round ' + round, async () => {
			expect(await ask({ '#': 'node' })).to.eql(['a', 'b']);
			expect(await ask({ '#': 'node', '.': 'a' })).to.eql(['a']);
			expect(await ask({ '#': 'node', '.': { '=': 'a' } })).to.eql(['a']);
			expect(await ask({ '#': 'node', '.': { '*': 'b' } })).to.eql(['b']);
			expect(await ask({ '#': 'node', '.': { '=': 'missing' } })).to.eql([]);
		});
	});
});
