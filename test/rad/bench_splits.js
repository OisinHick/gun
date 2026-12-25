// Gun + Radisk bulk split & integrity benchmark, thanks to @SEBK4C
// Runs directly with Node using only built-in modules and the repo's own Gun/Radisk/RFS
// Optional env vars: PERSONS=1000 EDGES=5 CHUNK=32768 READ_SAMPLES=50

let resolveAllAcked;
let pending;
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const Gun = require('../../index');
const Radisk = require('../../lib/radisk');

const PERSONS = +(process.env.PERSONS || 1000);
const EDGES_PER_PERSON = +(process.env.EDGES || 5);
const CHUNK = +(process.env.CHUNK || 32768);
const READ_SAMPLES = Math.min(PERSONS, +(process.env.READ_SAMPLES || 50));

const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'radata-bench-'));
let audited = false;

process.on('exit', (code) => {
	try {
		fs.rmSync(storageDir, { recursive: true, force: true });
	} catch (e) {}
	if (code === 0 && !audited) {
		console.error('ERROR: exited before benchmark audit completed');
		process.exitCode = 1;
	}
});

// Monotonic clock in milliseconds.
function nowMs() {
	return Number(process.hrtime.bigint()) / 1e6;
}

// Value at the given fraction (0 to 1) of the sorted samples, rounded to 2 decimals.
function percentile(samples, fraction) {
	const sorted = samples.slice().sort((a, b) => {
		return a - b;
	});
	return +(sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] || 0).toFixed(2);
}

const gun = Gun({
	file: storageDir,
	chunk: CHUNK,
	radisk: true,
	localStorage: false,
	multicast: false,
	axe: false,
	peers: []
});

const totalPuts = PERSONS * 2 + 1; // person + knows + people index
const totalEdges = PERSONS * EDGES_PER_PERSON;
pending = totalPuts;

const allAcked = new Promise((resolve) => {
	resolveAllAcked = resolve;
});

// Shared callback of every put: aborts on the first error, resolves `allAcked` after the last one.
function onPutAck(ack) {
	if (ack && ack.err) {
		console.error('PUT ERROR:', ack.err);
		process.exit(1);
	}
	if (--pending === 0) {
		resolveAllAcked();
	}
}

const writeStartedAt = nowMs();
const index = {};

for (let i = 0; i < PERSONS; i++) {
	const id = 'p' + i;
	const adjacency = {};
	for (let edge = 1; edge <= EDGES_PER_PERSON; edge++) {
		const target = 'p' + ((i + edge) % PERSONS);
		adjacency[target] = { '#': target };
	}
	gun.get(id).put(
		{
			name: 'Person_' + i,
			age: 20 + (i % 50),
			city: 'City_' + (i % 20),
			knows: { '#': id + '/knows' }
		},
		onPutAck
	);

	gun.get(id + '/knows').put(adjacency, onPutAck);
	index[id] = { '#': id };
}

gun.get('people').put(index, onPutAck);

allAcked.then(() => {
	const writeMs = nowMs() - writeStartedAt;

	setTimeout(() => {
		let tree;
		let fileName;
		let sortedPartitions;
		try {
			// 1. Direct on-disk audit (SEBK4C/gun-bench radisk_audit + radisk_missing logic)
			const rawFiles = fs.readdirSync(storageDir);
			const dataFiles = rawFiles.filter((name) => {
				return name !== '%1C' && name.slice(-4) !== '.tmp';
			});
			sortedPartitions = dataFiles.map(decodeURIComponent).sort();

			// Name of the data file a key belongs in: the last partition name that sorts at or before the key.
			function homePartition(key) {
				let partition = '!';
				for (let partitionIndex = 0; partitionIndex < sortedPartitions.length; partitionIndex++) {
					if (sortedPartitions[partitionIndex] <= key) {
						partition = sortedPartitions[partitionIndex];
					}
				}
				return partition;
			}

			const names = new Set();
			const people = new Set();
			const edges = new Set();
			const seenKeys = new Map();
			let unparsable = 0;
			let mislocated = 0;
			let duplicates = 0;

			for (let fileIndex = 0; fileIndex < dataFiles.length; fileIndex++) {
				const rawFileName = dataFiles[fileIndex];
				fileName = decodeURIComponent(rawFileName);
				const raw = fs.readFileSync(path.join(storageDir, rawFileName), 'utf8');

				try {
					tree = JSON.parse(raw);
				} catch (e) {
					unparsable++;
					continue;
				}

				// Collects every key stored in a parsed radix tree. A child holding a '' entry is a stored value;
				// the other keys are prefixes that continue the path.
				(function walk(node, prefix) {
					if (!node || typeof node !== 'object') {
						return;
					}
					const keys = Object.keys(node);
					for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
						const key = keys[keyIndex];
						if (key === '') {
							continue;
						}
						const value = node[key];
						const fullKey = prefix + key;
						if (value && typeof value === 'object' && '' in value) {
							if (homePartition(fullKey) !== fileName) {
								mislocated++;
							}
							if (seenKeys.has(fullKey)) {
								duplicates++;
							}
							seenKeys.set(fullKey, fileName);
							const parts = fullKey.split('\x1b');
							if (parts[1] === 'name') {
								names.add(parts[0]);
							}
							if (parts[0] === 'people' && parts[1]) {
								people.add(parts[1]);
							}
							if (parts[0].slice(-6) === '/knows' && parts[1]) {
								edges.add(fullKey);
							}
						}
						walk(value, fullKey);
					}
				})(tree, '');
			}

			// 2. Cold-cache point-read latency sample
			// Forget the cached Radisk instance for this folder, so the reads below really hit the disk.
			delete Radisk.has[storageDir];
			const coldGun = Gun({
				file: storageDir,
				chunk: CHUNK,
				radisk: true,
				localStorage: false,
				multicast: false,
				axe: false,
				peers: []
			});

			const readLatencies = [];
			let readErrors = 0;
			let readIndex = 0;
			const readsStartedAt = nowMs();

			// Reads the samples one after another, then prints the report, checks it and exits.
			(function nextRead() {
				if (readIndex >= READ_SAMPLES) {
					const readMs = nowMs() - readsStartedAt;
					const memory = process.memoryUsage();
					const stats = {
						config: { persons: PERSONS, edges_per_person: EDGES_PER_PERSON, chunk: CHUNK },
						perf: {
							write_ms: +writeMs.toFixed(1),
							puts_acked: totalPuts,
							puts_per_sec: Math.round(totalPuts / (writeMs / 1000)),
							edges_per_sec: Math.round(totalEdges / (writeMs / 1000)),
							read_samples: READ_SAMPLES,
							read_total_ms: +readMs.toFixed(1),
							reads_per_sec: +(READ_SAMPLES / (readMs / 1000)).toFixed(1),
							read_p50_ms: percentile(readLatencies, 0.5),
							read_p99_ms: percentile(readLatencies, 0.99),
							rss_mb: +(memory.rss / 1048576).toFixed(1),
							heap_used_mb: +(memory.heapUsed / 1048576).toFixed(1)
						},
						audit: {
							files: rawFiles.length,
							data_files: dataFiles.length,
							unparsable,
							persons_with_name_on_disk: names.size,
							people_index_keys_on_disk: people.size,
							edges_on_disk: edges.size,
							mislocated_keys: mislocated,
							duplicate_keys: duplicates,
							read_sample_errors: readErrors
						}
					};
					console.log(JSON.stringify(stats, null, 2));

					assert.strictEqual(unparsable, 0);
					assert.strictEqual(names.size, PERSONS);
					assert.strictEqual(people.size, PERSONS);
					assert.strictEqual(edges.size, totalEdges);
					assert.strictEqual(mislocated, 0);
					assert.strictEqual(duplicates, 0);
					assert.strictEqual(readErrors, 0);

					audited = true;
					process.exit(0);
					return;
				}
				const sampleId = 'p' + Math.floor((readIndex * PERSONS) / READ_SAMPLES);
				readIndex++;
				const readStartedAt = nowMs();
				let settled = false;
				// A read that gets no matching data within 2 seconds counts as an error.
				const readTimeout = setTimeout(() => {
					if (settled) {
						return;
					}
					settled = true;
					readErrors++;
					readLatencies.push(nowMs() - readStartedAt);
					nextRead();
				}, 2000);
				coldGun.get(sampleId).on((data, key, message, listener) => {
					if (settled) {
						if (listener) {
							listener.off();
						}
						return;
					}
					if (!data || data.name !== 'Person_' + sampleId.slice(1)) {
						return;
					}
					settled = true;
					clearTimeout(readTimeout);
					if (listener) {
						listener.off();
					}
					readLatencies.push(nowMs() - readStartedAt);
					nextRead();
				});
			})();
		} catch (err) {
			console.error(err);
			process.exit(1);
		}
	}, 50);
});
