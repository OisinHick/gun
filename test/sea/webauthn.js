// Headless tests for lib/webauthn.js. No browser or authenticator needed: a synthetic
// WebAuthn assertion is built with a Node WebCrypto P-256 key and driven through the
// SEA.verify wrapper that lib/webauthn.js installs.
;(function () {
	if ('function' !== typeof require) {
		return;
	}
	var assert = require('assert');
	var root = '../../';
	require(root + 'gun.js');
	var SEA = require(root + 'sea.js');
	require(root + 'lib/webauthn.js');
	var subtle = require('crypto').webcrypto.subtle;

	var N = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551');
	var HALF = N >> 1n;
	function b64url(b) {
		return Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}
	function big(b) { var x = 0n; for (var i = 0; i < b.length; i++) x = (x << 8n) | BigInt(b[i]); return x; }
	function toBuf(x, l) { var b = Buffer.alloc(l); for (var i = l - 1; i >= 0; i--) { b[i] = Number(x & 0xffn); x >>= 8n; } return b; }
	function lowS(raw) { var r = raw.slice(0, 32), s = big(raw.slice(32)); if (s > HALF) s = N - s; return Buffer.concat([Buffer.from(r), toBuf(s, 32)]); }
	function highS(raw) { var r = raw.slice(0, 32), s = big(raw.slice(32)); if (s <= HALF) s = N - s; return Buffer.concat([Buffer.from(r), toBuf(s, 32)]); }
	async function sha(b) { return Buffer.from(await subtle.digest('SHA-256', b)); }
	async function strM(m) { var p = await SEA.opt.parse(m); return typeof p === 'string' ? p : JSON.stringify(p); }

	// Raw r||s -> DER, as an authenticator gives it.
	function rawToDer(raw) {
		function int(b) {
			b = Buffer.from(b);
			while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.slice(1);
			if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
			return Buffer.concat([Buffer.from([0x02, b.length]), b]);
		}
		var body = Buffer.concat([int(raw.slice(0, 32)), int(raw.slice(32))]);
		return Buffer.concat([Buffer.from([0x30, body.length]), body]);
	}

	// Build a synthetic passkey assertion (what lib/webauthn.js sign() would produce in a browser).
	async function makeSig(priv, m, opts) {
		opts = opts || {};
		var challenge = await sha(Buffer.from(await strM(m), 'utf8'));
		var clientData = Buffer.from(JSON.stringify({
			type: opts.type || 'webauthn.get',
			challenge: b64url(opts.badChallenge ? Buffer.from('nope') : challenge),
			origin: opts.origin || 'https://localhost',
			crossOrigin: !!opts.crossOrigin
		}), 'utf8');
		var authData = Buffer.concat([Buffer.alloc(32, 1), Buffer.from([opts.flags === undefined ? 0x05 : opts.flags]), Buffer.from([0, 0, 0, 1])]);
		var signed = Buffer.concat([authData, await sha(clientData)]);
		var raw = Buffer.from(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, signed));
		raw = opts.high ? highS(raw) : lowS(raw);
		if (opts.der) { raw = rawToDer(raw); }
		var w = opts.swap ? { c: b64url(clientData), a: b64url(authData) } : { a: b64url(authData), c: b64url(clientData) };
		if (opts.pad) { w.a += '='; }
		return 'SEA' + JSON.stringify({ m: await SEA.opt.parse(m), s: raw.toString('base64'), w: w });
	}

	describe('SEA WebAuthn (lib/webauthn.js)', function () {
		var kp, pub, m = 'pay alice 5 coins';
		before(async function () {
			kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
			var jwk = await subtle.exportKey('jwk', kp.publicKey);
			pub = jwk.x + '.' + jwk.y;
		});
		it('verifies a valid passkey signature', async function () {
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m), pub), m);
		});
		it('rejects a wrong public key', async function () {
			var kp2 = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
			var j2 = await subtle.exportKey('jwk', kp2.publicKey);
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m), j2.x + '.' + j2.y), undefined);
		});
		it('rejects a challenge not bound to the message (anti-replay)', async function () {
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { badChallenge: true }), pub), undefined);
		});
		it('rejects a non-canonical high-S signature', async function () {
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { high: true }), pub), undefined);
		});
		it('rejects wrong clientData.type', async function () {
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { type: 'webauthn.create' }), pub), undefined);
		});
		it('rejects a signature that was made with a touch only, unless opt.uv is false', async function () {
			var sig = await makeSig(kp.privateKey, m, { flags: 0x01 });
			assert.strictEqual(await SEA.verify(sig, pub), undefined);
			SEA.webauthn.opt.uv = false;
			try {
				assert.strictEqual(await SEA.verify(sig, pub), m);
				assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { flags: 0x00 }), pub), undefined);
			} finally { SEA.webauthn.opt.uv = true; }
		});
		it('rejects a signature that was asked for inside another site', async function () {
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { crossOrigin: true }), pub), undefined);
		});
		it('takes only the origins in opt.origins, when that is set', async function () {
			var sig = await makeSig(kp.privateKey, m, { origin: 'https://evil.example' });
			assert.strictEqual(await SEA.verify(sig, pub), m);
			SEA.webauthn.opt.origins = ['https://localhost'];
			try {
				assert.strictEqual(await SEA.verify(sig, pub), undefined);
				assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m), pub), m);
			} finally { SEA.webauthn.opt.origins = null; }
		});
		it('checks the relying party when opt.rpId is set', async function () {
			var sig = await makeSig(kp.privateKey, m);
			SEA.webauthn.opt.rpId = 'app.example';
			try { assert.strictEqual(await SEA.verify(sig, pub), undefined); } finally { SEA.webauthn.opt.rpId = null; }
		});
		it('takes one spelling only: no DER signature, no padding, no other order or fields', async function () {
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { der: true }), pub), undefined);
			assert.strictEqual(await SEA.verify(await makeSig(kp.privateKey, m, { pad: true }), pub), undefined);
			var sig = JSON.parse((await makeSig(kp.privateKey, m, { swap: true })).slice(3));
			assert.strictEqual(await SEA.verify(sig, pub), m); // the order inside `w` does not matter to the check
			assert.deepStrictEqual(Object.keys(SEA.opt.envelope(Object.assign({ x: 1 }, sig.w))), ['a', 'c']); // and is stored one way
		});
		it('never takes an ordinary signature with a `w` next to it', async function () {
			var p = await SEA.pair();
			var signed = await SEA.sign('ordinary', p, null, { raw: 1 });
			assert.strictEqual(await SEA.verify(signed, p.pub), 'ordinary');
			signed.w = { a: 'AAAA', c: 'AAAA' };
			assert.strictEqual(await SEA.verify(signed, p.pub), undefined);
			signed.w = 'junk';
			assert.strictEqual(await SEA.verify(signed, p.pub), undefined);
		});
		it('still verifies ordinary SEA signatures (delegation intact)', async function () {
			var p = await SEA.pair();
			var s = await SEA.sign('ordinary sea data', p);
			assert.strictEqual(await SEA.verify(s, p.pub), 'ordinary sea data');
		});
	});

	// Writing to a user graph as a passkey. navigator.credentials is replaced by an authenticator in
	// JavaScript that signs as a real one does (DER signature, authenticator data, client data).
	describe('SEA WebAuthn: a passkey as the user of a graph', function () {
		this.timeout(20000);
		var Gun = require(root + 'index.js'); // with storage, which acknowledges the writes
		var path = require('path');
		var fs = require('fs');
		var folder = fs.mkdtempSync(path.join(require('os').tmpdir(), 'gun-webauthn-'));
		var count = 0;
		after(function () { fs.rmSync(folder, { recursive: true, force: true }); });
		var execFileSync = require('child_process').execFileSync;
		var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
		var kp, other, pub, device, oldNavigator;
		var id = { credentialId: 'Y3JlZGVudGlhbA' };

		function authenticator() {
			var state = { calls: 0, busy: 0, most: 0, flags: 0x05, cancel: false, key: null };
			state.credentials = {
				get: async function (request) {
					state.calls++;
					state.most = Math.max(state.most, ++state.busy);
					try {
						await wait(5);
						if (state.cancel) { throw new Error('NotAllowedError'); }
						var clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: b64url(Buffer.from(request.publicKey.challenge)), origin: 'https://app.example', crossOrigin: false }), 'utf8');
						var authData = Buffer.concat([await sha(Buffer.from('app.example')), Buffer.from([state.flags]), Buffer.from([0, 0, 0, state.calls])]);
						var raw = Buffer.from(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, (state.key || kp).privateKey, Buffer.concat([authData, await sha(clientData)])));
						return { response: { signature: rawToDer(raw), authenticatorData: authData, clientDataJSON: clientData } };
					} finally { state.busy--; }
				}
			};
			return state;
		}
		function create() { return Gun({ localStorage: false, multicast: false, service: false, stats: false, axe: false, file: path.join(folder, '' + ++count) }); }
		function fakePeer() { return { id: 'peer' + Math.random(), wire: { send: function () {} } }; }
		// The nodes that a write sends to the peers.
		function relayed(gun) {
			var sent = {};
			gun._.on('out', function (msg) {
				Object.keys(msg.put || {}).forEach(function (soul) { if (!msg.put[soul] || !msg.put[soul]._ || !msg.put[soul]._['>']) { return; } sent[soul] = Object.assign(sent[soul] || {}, msg.put[soul], { _: { '#': soul, '>': Object.assign({}, ((sent[soul] || {})._ || {})['>'], msg.put[soul]._['>']) } }); });
				this.to.next(msg);
			});
			return sent;
		}
		function put(chain, value) { return new Promise(function (resolve) { chain.put(value, resolve); }); }
		function read(chain) { return new Promise(function (resolve) { var done; chain.once(function (v) { done = 1; resolve(v); }); setTimeout(function () { done || resolve(undefined); }, 1500); }); }
		async function receive(graph) {
			var gun = create();
			gun._.opt.mesh.hear(JSON.stringify({ '#': 'msg' + Math.random(), put: graph }), fakePeer());
			await wait(300);
			return { gun: gun }; // a chain has then(), so it cannot be what an async function returns
		}

		// What a peer with gun and sea only has for `name` after it got `graph`, in a process of its own.
		function withoutModule(graph, soul) {
			var script = "var Gun=require(process.argv[1]+'/gun.js');require(process.argv[1]+'/sea.js');" +
				"var gun=Gun({localStorage:false,file:false,radisk:false,axe:false,multicast:false,WebSocket:function(){this.readyState=0}});" +
				"gun._.opt.mesh.hear(JSON.stringify({'#':'m1',put:JSON.parse(process.argv[2])}),{id:'p',wire:{send:function(){}}});" +
				"setTimeout(function(){var n=gun._.graph[process.argv[3]];console.log('RESULT:'+JSON.stringify(n&&n.name));process.exit(0)},500);";
			var out = execFileSync(process.execPath, ['-e', script, path.resolve(__dirname, root), JSON.stringify(graph), soul], { encoding: 'utf8' });
			return (out.match(/RESULT:.*/) || [''])[0];
		}

		before(async function () {
			kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
			other = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
			var jwk = await subtle.exportKey('jwk', kp.publicKey);
			pub = jwk.x + '.' + jwk.y;
			id.pub = pub;
			oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
		});
		beforeEach(function () {
			device = authenticator();
			var real = oldNavigator && (oldNavigator.get ? oldNavigator.get.call(globalThis) : oldNavigator.value);
			var fake = Object.create(real || null);
			Object.defineProperty(fake, 'credentials', { value: device.credentials });
			Object.defineProperty(globalThis, 'navigator', { value: fake, configurable: true, writable: true });
		});
		after(function () {
			if (oldNavigator) { Object.defineProperty(globalThis, 'navigator', oldNavigator); } else { delete globalThis.navigator; }
		});

		it('writes a value that it can read, and that another peer accepts', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			assert.strictEqual(user.is.pub, pub);
			var ack = await put(user.get('name'), 'alice');
			assert.ok(!ack.err, String(ack.err));
			assert.strictEqual(device.calls, 1);
			assert.strictEqual(await read(gun.user().get('name')), 'alice');
			var stored = JSON.parse(sent['~' + pub].name);
			assert.deepStrictEqual(Object.keys(stored), [':', '~', 'w']);
			assert.strictEqual(JSON.stringify(user._.sea).indexOf('priv'), -1);
			var peer = (await receive(sent)).gun;
			assert.strictEqual(await read(peer.get('~' + pub).get('name')), 'alice');
		});
		it('asks for the passkey once for each field, one at a time', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			var ack = await put(user.get('profile'), { city: 'Cork', age: 30 });
			assert.ok(!ack.err, String(ack.err));
			assert.strictEqual(device.calls, 3);
			assert.strictEqual(device.most, 1);
			var peer = (await receive(sent)).gun;
			assert.strictEqual(await read(peer.get('~' + pub).get('profile').get('city')), 'Cork');
			assert.strictEqual(await read(peer.get('~' + pub).get('profile').get('age')), 30);
		});
		it('is refused by a peer when the value is moved, changed, or given another time', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			await put(user.get('name'), 'alice');
			var soul = '~' + pub, text = sent[soul].name, state = sent[soul]._['>'].name;
			var forge = function (key, value, when) { var g = {}; g[soul] = { _: { '#': soul, '>': {} } }; g[soul][key] = value; g[soul]._['>'][key] = when; return g; };
			var peer = (await receive(forge('nick', text, state))).gun;
			assert.strictEqual(await read(peer.get(soul).get('nick')), undefined);
			peer = (await receive(forge('name', text.replace('alice', 'mallory'), state))).gun;
			assert.strictEqual(await read(peer.get(soul).get('name')), undefined);
			peer = (await receive(forge('name', text, state + 1))).gun;
			assert.strictEqual(await read(peer.get(soul).get('name')), undefined);
			var bare = JSON.parse(text); delete bare.w;
			peer = (await receive(forge('name', JSON.stringify(bare), state))).gun;
			assert.strictEqual(await read(peer.get(soul).get('name')), undefined);
			peer = (await receive(forge('name', text, state))).gun;
			assert.strictEqual(await read(peer.get(soul).get('name')), 'alice');
		});
		it('is refused by a peer that has not loaded this module', async function () {
			var gun = create(), sent = relayed(gun);
			await put(SEA.webauthn.login(gun, id).get('name'), 'alice');
			assert.strictEqual(withoutModule(sent, '~' + pub), 'RESULT:undefined');
			// The same peer does take the value of a user with a key pair.
			var pair = await SEA.pair();
			gun = create(); sent = relayed(gun);
			await new Promise(function (resolve) { gun.user().auth(pair, resolve); });
			await put(gun.user().get('name'), 'carol');
			assert.ok(withoutModule(sent, '~' + pair.pub).indexOf('carol') > 0);
		});
		it('writes nothing when the passkey is declined', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			device.cancel = true;
			var ack = await put(user.get('name'), 'alice');
			assert.ok(ack.err);
			assert.strictEqual((sent['~' + pub] || {}).name, undefined);
		});
		it('writes nothing when the authenticator signs with another key', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			device.key = other;
			var ack = await put(user.get('name'), 'alice');
			assert.ok(ack.err);
			assert.strictEqual((sent['~' + pub] || {}).name, undefined);
		});
		it('writes nothing with a touch only, while user verification is asked for', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			device.flags = 0x01;
			var ack = await put(user.get('name'), 'alice');
			assert.ok(ack.err);
			assert.strictEqual((sent['~' + pub] || {}).name, undefined);
		});
		it('stops with leave()', async function () {
			var gun = create(), sent = relayed(gun);
			var user = SEA.webauthn.login(gun, id);
			await put(user.get('name'), 'alice');
			user.leave();
			var log = Gun.log.once; Gun.log.once = function () {};
			var ack = await put(gun.get('~' + pub).get('name'), 'bob');
			Gun.log.once = log;
			assert.ok(ack.err);
			assert.strictEqual(device.calls, 1);
			assert.ok(sent['~' + pub].name.indexOf('alice') > 0);
		});
		it('leaves users with a key pair as they were', async function () {
			var gun = create(), sent = relayed(gun);
			var pair = await SEA.pair();
			await new Promise(function (resolve) { gun.user().auth(pair, resolve); });
			var ack = await put(gun.user().get('name'), 'carol');
			assert.ok(!ack.err, String(ack.err));
			assert.strictEqual(device.calls, 0);
			assert.deepStrictEqual(Object.keys(JSON.parse(sent['~' + pair.pub].name)), [':', '~']);
			var peer = (await receive(sent)).gun;
			assert.strictEqual(await read(peer.get('~' + pair.pub).get('name')), 'carol');
		});
	});
}());
