// Serves the files of this repository to the browsers of the PANIC tests.
//
//   serveRepository(files)  returns a request listener. Every file has its path in the repository as address, also
//                           below /gun/ like in an app that installed GUN. `files` adds or replaces addresses:
//                           { '/url': 'path in the repository' }
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

module.exports = function serveRepository(files) {
	files = Object.assign({ '/jquery.js': 'examples/jquery.js' }, files);

	return (req, res) => {
		const url = decodeURIComponent(req.url.split('?')[0]);
		const file = path.join(REPO, files[url] || url.replace(/^\/gun\//, '/'));
		if (!file.startsWith(REPO + path.sep)) {
			res.writeHead(403).end();
			return;
		}
		fs.readFile(file, (error, data) => {
			if (error) {
				res.writeHead(404).end();
				return;
			}
			res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
			res.end(data);
		});
	};
};
