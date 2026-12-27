// gun/lib/reboot.js: DEPRECATED, use the systemd unit examples/relay.service (see lib/service.js).
// Installs a crontab entry that starts examples/http.js when the machine boots.
//
// WARNING: running or requiring this file changes the crontab of the current user.
(function () {
	console.log('Deprecation warning: lib/reboot deprecated in favor of relay.service');
	const childProcess = require('child_process');
	const fs = require('fs');
	const path = require('path');
	const dir = __dirname;
	const cronFile = path.join(dir, 'reboot.cron');
	let output;
	let listError = '';

	// Only continue if there is no crontab yet, because installing one replaces the existing one.
	// `crontab -l` then fails with "no crontab for <user>".
	try {
		childProcess.execFileSync('crontab', ['-l'], { stdio: ['ignore', 'pipe', 'pipe'] });
	} catch (error) {
		listError = (error && ((error.stderr && error.stderr.toString()) || error.toString())) || '';
	}
	if (!/no crontab/i.test(listError)) {
		return;
	}

	// Quote a path for the shell that cron uses. Cron itself takes % for the end of the line.
	const quote = (text) => "'" + text.replace(/'/g, "'\\''").replace(/%/g, '\\%') + "'";
	try {
		fs.writeFileSync(
			cronFile,
			'@reboot ' + quote(process.execPath) + ' ' + quote(path.resolve(dir, '../examples/http.js')) + '\n'
		);
		output = childProcess.execFileSync('crontab', [cronFile]).toString();
		console.log(output);
	} catch (error) {
		console.log(error);
	}
})();
