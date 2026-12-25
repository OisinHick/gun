// Memory stress script for lib/memdisk: keeps writing large random nodes, dropping each one from memory
// shortly after with off(), and prints heap use every 5000 puts. Run with `node test/ptsd/memdisk.js`.
const Gun = require('../../gun');
require('../../lib/memdisk');

const gun = Gun();
const TOTAL = 10000000;
const filler = 'big'.repeat(1000);
let putCount = 0;

const writeTimer = setInterval(() => {
	if (TOTAL < putCount) {
		clearInterval(writeTimer);
		return;
	}
	for (let i = 0; i < 100; i++) {
		putRandomNode();
	}
}, 2);

// Writes one random node and releases it 5 ms later.
function putRandomNode() {
	putCount++;
	const key = String.random(5);
	gun.get(key).put({ data: Math.random() + filler + Math.random() });
	setTimeout(() => {
		gun.get(key).off();
	}, 5);
	if (putCount % 5000) {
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
