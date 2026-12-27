// gun/lib/email.js: SMTP client from the environment, used by lib/axe.js and lib/exit.js.
//
// Env: EMAIL (user, also turns it on), EMAIL_KEY (password), EMAIL_HOST (default smtp.gmail.com),
// EMAIL_SSL (on unless it is 0, false, no or off). Exports an `emailjs` client with
// send(message, callback). When EMAIL is not set or emailjs is not installed, it exports a stub
// whose send() only reports an error, and `err`.
(function () {
	const env = require('./env');
	let email;
	const user = env.EMAIL;
	const fail = {
		err: 'You do not have email installed.',
		send: function (message, callback) {
			if (callback) {
				callback('You do not have email installed.');
			}
		}
	};
	if (!user) {
		return (module.exports = fail);
	}
	try {
		email = require('emailjs');
	} catch (error) {}
	if (!email) {
		return (module.exports = fail);
	}
	const options = {
		user,
		password: env.EMAIL_KEY,
		host: env.EMAIL_HOST || 'smtp.gmail.com',
		ssl: !/^(0|false|no|off)$/i.test(env.EMAIL_SSL)
	};
	// emailjs 3 and newer have a class instead of server.connect().
	return (module.exports = email.SMTPClient ? new email.SMTPClient(options) : email.server.connect(options));
})();
