;(function(){

// Redirects plain-HTTP pages to HTTPS, because browsers only offer WebCrypto in a secure
// context. localhost, 127.x.x.x, blob:, file: and opaque origins are left alone.
const SEA = require('./root');
try {
	if (SEA.window) {
		if (
			!SEA.window.isSecureContext &&
			location.protocol.indexOf('s') < 0 &&
			location.host.indexOf('localhost') < 0 &&
			!/^127\.\d+\.\d+\.\d+$/.test(location.hostname) &&
			location.protocol.indexOf('blob:') < 0 &&
			location.protocol.indexOf('file:') < 0 &&
			location.origin != 'null'
		) {
			console.warn('HTTPS needed for WebCrypto in SEA, redirecting...');
			location.protocol = 'https:';
		}
	}
} catch (error) {
	// No `location`, as in React Native: nothing to redirect.
}
	
}());