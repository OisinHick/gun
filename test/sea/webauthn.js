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

	// Build a synthetic passkey assertion (what lib/webauthn.js sign() would produce in a browser).
	async function makeSig(priv, m, opts) {
		opts = opts || {};
		var challenge = await sha(Buffer.from(await strM(m), 'utf8'));
		var clientData = Buffer.from(JSON.stringify({
			type: opts.type || 'webauthn.get',
			challenge: b64url(opts.badChallenge ? Buffer.from('nope') : challenge),
			origin: 'https://localhost'
		}), 'utf8');
		var authData = Buffer.concat([Buffer.alloc(32, 1), Buffer.from([0x01]), Buffer.from([0, 0, 0, 1])]);
		var signed = Buffer.concat([authData, await sha(clientData)]);
		var raw = Buffer.from(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, signed));
		raw = opts.high ? highS(raw) : lowS(raw);
		return 'SEA' + JSON.stringify({ m: await SEA.opt.parse(m), s: raw.toString('base64'), w: { a: b64url(authData), c: b64url(clientData) } });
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
		it('still verifies ordinary SEA signatures (delegation intact)', async function () {
			var p = await SEA.pair();
			var s = await SEA.sign('ordinary sea data', p);
			assert.strictEqual(await SEA.verify(s, p.pub), 'ordinary sea data');
		});
	});
}());
