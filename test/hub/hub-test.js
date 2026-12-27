// Manual test for lib/hub.js: watches this folder and prints what hub writes to the 'hub' node.
// Run with `node test/hub/hub-test.js`, then edit files in test/hub. Needs the package `chokidar`.
// lib/hub.js opens a GUN instance of its own, with its data in ./radata and with multicast.
const Gun = require('../..');
const path = require('path');
const gun = Gun({ file: path.join(require('os').tmpdir(), 'gun-hub-test'), multicast: false, stats: false });

gun.get('hub').on((data) => {
	console.log(data);
});

const hub = require('../../lib/hub');
hub.watch(__dirname, { msg: true, hubignore: true, alias: require('os').userInfo().username });
