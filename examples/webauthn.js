// examples/webauthn.js — browser demo for lib/webauthn.js.
// Load gun.js, sea.js and lib/webauthn.js (see webauthn.html), then:
//   1. Register  -> creates a passkey, shows its SEA public key.
//   2. Sign      -> signs the text box with the passkey, prints a SEA signature.
//   3. Verify    -> SEA.verify checks that signature against the public key.
// WebAuthn needs HTTPS or http://localhost and a platform/hardware authenticator.

(function () {
	var state = { pub: null, credentialId: null };
	function log(msg) {
		var el = document.getElementById('out');
		el.textContent += msg + '\n';
	}

	document.getElementById('register').onclick = async function () {
		try {
			var id = await SEA.webauthn.register({ name: 'demo-user', displayName: 'Demo User' });
			state.pub = id.pub;
			state.credentialId = id.credentialId;
			log('registered. SEA pub = ' + id.pub);
		} catch (e) {
			log('register error: ' + (e && e.message));
		}
	};

	document.getElementById('sign').onclick = async function () {
		try {
			if (!state.credentialId) {
				return log('register first.');
			}
			var data = document.getElementById('data').value;
			var sig = await SEA.webauthn.sign(data, { credentialId: state.credentialId });
			window._sig = sig;
			log('signed: ' + sig);
		} catch (e) {
			log('sign error: ' + (e && e.message));
		}
	};

	document.getElementById('verify').onclick = async function () {
		try {
			if (!window._sig || !state.pub) {
				return log('sign first.');
			}
			var msg = await SEA.verify(window._sig, state.pub);
			log(msg === undefined ? 'verify FAILED' : 'verify ok -> ' + JSON.stringify(msg));
		} catch (e) {
			log('verify error: ' + (e && e.message));
		}
	};
})();
