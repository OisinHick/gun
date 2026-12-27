// PANIC test: lexical queries (LEX) on data in RAD, asked on the relay itself and in a browser.
// The relay has a node with a key for every day of a year; each query must find exactly the expected number.
// Run with: mocha test/panic/lexical.js

const setup = require('./util/setup')({ relays: 1, browsers: 1, config: { wait_map: 700 } });
const { config, relays, browsers } = setup;
// Runs a lexical query on every client in the list; each must find exactly `count` different keys.
function expectCount(list, lex, count) {
	return list.run(
		function (test) {
			const env = test.props;
			const keys = {};
			test.async();
			ref
				.get({ '%': 100000, '.': env.lex })
				.map()
				.once(function (value, key) {
					if (key && value) {
						keys[key] = true;
					}
				});
			setTimeout(function () {
				const found = Object.keys(keys).sort();
				if (found.length === env.count) {
					test.done();
				} else {
					test.fail('Got ' + found.length + ' results instead of ' + env.count + ': ' + found.join(', '));
				}
			}, env.wait);
		},
		{ lex, count, wait: config.wait_map }
	);
}

describe('RAD Lexical search', function () {
	this.timeout(5 * 60 * 1000);

	setup.startRelays({ axe: false });

	it('Create graph with all days of year 2020', function () {
		return relays.run(function (test) {
			test.async();
			const end = Date.parse('2020-12-31T23:59:59Z');
			const ref = (global.ref = gun.get('timenode'));
			for (let time = Date.parse('2020-01-01T00:00:00Z'); time <= end; time += 24 * 60 * 60 * 1000) {
				const timestamp = new Date(time).toISOString();
				const soul = 'timeline_' + timestamp;
				const record = { msg: ' datetime ' + timestamp };
				const node = gun.get(soul).put(record);
				ref.get(timestamp).put(node);
			}
			setTimeout(function () {
				// wait a while for the .put
				test.done();
			}, 1000);
		});
	});

	it('Query server - Between(< item <)', function () {
		return expectCount(relays, { '>': '2020-02-01', '<': '2020-02-26' }, 25);
	});

	it('Query server - Higher(>)', function () {
		return expectCount(relays, { '>': '2020-12-01' }, 31);
	});

	it('Query server - Lower(<)', function () {
		return expectCount(relays, { '<': '2020-02-06' }, 31 + 5);
	});

	it('Query server - Exact match(=)', function () {
		return expectCount(relays, { '=': '2020-03-01T00:00:00.000Z' }, 1);
	});

	it('Query server - Prefix match(*)', function () {
		return expectCount(relays, { '*': '2020-10-' }, 31);
	});

	setup.openBrowsers();

	setup.startBrowsers(function (test) {
		window.gun = Gun({ peers: test.props.config.relayURL, localStorage: false });
		window.ref = gun.get('timenode');
	});

	it('Query browser - Between(< item <)', function () {
		return expectCount(browsers, { '>': '2020-06-01', '<': '2020-09-01' }, 30 + 31 + 31);
	});

	it('Query browser - Higher(>)', function () {
		return expectCount(browsers, { '>': '2020-11-01' }, 61);
	});

	it('Query browser - Lower(<)', function () {
		return expectCount(browsers, { '<': '2020-02-05' }, 35);
	});

	it('Query browser - Exact match(=)', function () {
		return expectCount(browsers, { '=': '2020-06-01T00:00:00.000Z' }, 1);
	});

	it('Query browser - Prefix match(*)', function () {
		return expectCount(browsers, { '*': '2020-10-' }, 31);
	});

	setup.finish();
});
