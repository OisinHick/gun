// Memory stress script for lib/memdisk: keeps writing large random nodes, dropping each one from memory
// shortly after with off(), and prints heap use every 5000 puts. Run with `node test/ptsd/memdisk.js`.
let writeTimer;
let filler;
let putCount;
let gun;
const Gun = require('../../gun');
require('../../lib/memdisk');

gun = Gun();
const TOTAL = 10000000;
putCount = 1000;
filler = 'big';
while (--putCount) {
	filler += 'big';
}
putCount = 0;

writeTimer = setInterval(() => {
	if (TOTAL < putCount) {
		return clearTimeout(writeTimer);
	}
	let i = 100;
	while (--i) {
		putRandomNode(i);
	}
}, 2);

// Writes one random node and releases it 5 ms later. The timer index passed in is not used.
function putRandomNode(i) {
	putCount++;
	const key = String.random(5);
	gun.get(key).put({ data: Math.random() + filler + Math.random() });
	setTimeout(() => {
		gun.get(key).off();
	}, 5);
	if (putCount % 5000) {
		return;
	}
	if (typeof process === 'undefined') {
		return;
	}
	const memory = process.memoryUsage();
	console.log(
		((memory.heapUsed / memory.heapTotal) * 100).toFixed(0) + '% memory with',
		Object.keys(gun._.graph).length,
		'memory nodes, put',
		putCount
	);
}
