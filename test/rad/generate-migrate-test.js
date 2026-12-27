'use strict';
let DIRTY_SPECS;
let EDGE_COUNT;
let PERSON_COUNT;
let STANDARD_ERAS;
let CACHE_DIR;
let OLD2020_DIR;
let OLD_DIR;
let GITHUB_INDEX;
let REPO_ROOT;
let decode;
let RadixLib;

// A generator, not a test: it replaces the tracked fixtures of migrate.js.
// Generates real historical RAD datasets in test/rad/old/, plus the ES5 bundle old/snapshots.js used by migrate.js,
// by running the published npm releases 0.2019.627, 0.2019.1228, 0.2020.421 and 0.2020.1241 in child processes.
//
//   node test/rad/generate-migrate-test.js          regenerate test/rad/old/* and verify that it can be read back
//   node test/rad/generate-migrate-test.js --live   run the live upgrade checks (writes nothing to the repo)
//
// Old releases are installed from npm into a cache folder under the system temp directory.
// The code run by child processes is kept as ES5 source text, because it must run against every old release.

const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const childProcess = require('child_process');
const execFileSync = childProcess.execFileSync;
RadixLib = require(path.resolve(__dirname, '../../lib/radix'));
decode = require(path.resolve(__dirname, '../../lib/radmigtmp')).decode; // reads the old text format

const RAD_TEST_DIR = __dirname;
REPO_ROOT = path.resolve(RAD_TEST_DIR, '../..');
GITHUB_INDEX = path.join(REPO_ROOT, 'index.js');
OLD_DIR = path.join(RAD_TEST_DIR, 'old');
OLD2020_DIR = path.join(RAD_TEST_DIR, 'old2020json');
CACHE_DIR = path.join(os.tmpdir(), 'gun-migrate-peers-cache');

STANDARD_ERAS = ['0.2019.627', '0.2019.1228', '0.2020.421', '0.2020.1241'];
PERSON_COUNT = 24;
EDGE_COUNT = 3;
const DIRTY_COUNT_DEFAULT = 35;
const DIRTY_COUNT_1241 = 40;

function ensureDir(dir) {
	try {
		fs.mkdirSync(dir, { recursive: true });
	} catch (e) {
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(dir);
		}
	}
}

function rmDir(dir) {
	if (!dir || !fs.existsSync(dir)) {
		return;
	}
	if (fs.rmSync) {
		fs.rmSync(dir, { recursive: true, force: true });
		return;
	}
	const items = fs.readdirSync(dir);
	for (let i = 0; i < items.length; i++) {
		const entryPath = path.join(dir, items[i]);
		if (fs.statSync(entryPath).isDirectory()) {
			rmDir(entryPath);
		} else {
			fs.unlinkSync(entryPath);
		}
	}
	fs.rmdirSync(dir);
}

// Folder of the given GUN version: this repo for 'current', else a sibling checkout or a cached npm install.
function resolvePeer(version) {
	if (version === 'current') {
		return REPO_ROOT;
	}
	if (version === '0.2020.1241') {
		const sibling = path.resolve(REPO_ROOT, '../npm');
		const siblingPackageFile = path.join(sibling, 'package.json');
		if (fs.existsSync(siblingPackageFile)) {
			try {
				const packageInfo = JSON.parse(fs.readFileSync(siblingPackageFile, 'utf8'));
				if (packageInfo && packageInfo.version === '0.2020.1241') {
					return sibling;
				}
			} catch (e) {
				// not a usable copy: install the release instead
			}
		}
	}
	const installRoot = path.join(CACHE_DIR, 'gun_' + version);
	const moduleDir = path.join(installRoot, 'node_modules', 'gun');
	const modulePackageFile = path.join(moduleDir, 'package.json');
	if (fs.existsSync(modulePackageFile)) {
		return moduleDir;
	}
	ensureDir(installRoot);
	const installPackageFile = path.join(installRoot, 'package.json');
	if (!fs.existsSync(installPackageFile)) {
		fs.writeFileSync(
			installPackageFile,
			JSON.stringify({ name: 'gun-peer-cache-' + version, private: true })
		);
	}
	execFileSync('npm', ['install', '--no-save', '--silent', '--no-audit', '--no-fund', 'gun@' + version], {
		cwd: installRoot,
		encoding: 'utf8',
		timeout: 120000
	});
	assert(fs.existsSync(modulePackageFile), 'Failed to install gun@' + version + ' into ' + moduleDir);
	return moduleDir;
}

// Runs source text in a new Node process and returns its stdout; throws if it fails or takes over a minute.
function runNodeScript(script, cwd, args) {
	return execFileSync(process.execPath, ['-e', script].concat(args || []), {
		cwd,
		encoding: 'utf8',
		timeout: 60000
	});
}

// Has an old release write the standard dataset (people, edges, special characters, a SEA user) to outputDir.
// Returns { era, seaPub }; seaPub is null when that release could not create or log in the user in time.
function writeStandardEraWithPeer(version, moduleDir, outputDir, workDir) {
	rmDir(outputDir);
	ensureDir(outputDir);
	const script = [
		'var modDir = process.argv[1];',
		'var dataDir = process.argv[2];',
		'var ver = process.argv[3];',
		'var count = parseInt(process.argv[4], 10);',
		'var edges = parseInt(process.argv[5], 10);',
		'var Gun = require(modDir);',
		'try{ if(!Gun.SEA){ require(require("path").join(modDir, "sea")); } }catch(e){}',
		'function pad(n){ return (n < 10 ? "0" : "") + n; }',
		'var gun = Gun({ file: dataDir, chunk: 1024, until: 5, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'function putOne(ref, val){',
		'  return new Promise(function(res){',
		'    var settled = false;',
		'    var to = setTimeout(function(){ if(!settled){ settled = true; res(); } }, 400);',
		'    ref.put(val, function(){',
		'      if(settled){ return }',
		'      settled = true; clearTimeout(to); res();',
		'    });',
		'  });',
		'}',
		'function run(){',
		'  var chain = Promise.resolve();',
		'  var pplIndex = {};',
		'  for(var i = 0; i < count; i++){',
		'    (function(idx){',
		'      var id = "p" + pad(idx);',
		'      var nextId = "p" + pad((idx + 1) % count);',
		'      var adj = {};',
		'      for(var e = 1; e <= edges; e++){',
		'        var tgt = "p" + pad((idx + e) % count);',
		'        adj[tgt] = { "#": tgt };',
		'      }',
		'      pplIndex[id] = { "#": id };',
		'      chain = chain.then(function(){',
		'        return putOne(gun.get(id), {',
		'          name: "Person_" + idx,',
		'          age: 20 + idx,',
		'          ok: (idx % 2 === 0),',
		'          empty: null,',
		'          ratio: idx + 0.5,',
		'          tricky: "line1\\nline2\\t\\"q\\"\\u001fc\\\\end",',
		'          link: { "#": nextId }',
		'        });',
		'      }).then(function(){',
		'        return putOne(gun.get(id + "/knows"), adj);',
		'      });',
		'    }(i));',
		'  }',
		'  return chain.then(function(){',
		'    return putOne(gun.get("people"), pplIndex);',
		'  }).then(function(){',
		'    return putOne(gun.get("special/key*with%chars"), {',
		'      val: "star%2A&pct%1B",',
		'      unicode: "caf\\u00e9 \\ud83d\\ude80 \\u65e5\\u672c\\u8a9e",',
		'      zero: 0,',
		'      falsy: false,',
		'      emptyStr: ""',
		'    });',
		'  }).then(function(){',
		'    return putOne(gun.get("config/app"), { theme: "dark", limit: 42, era: ver });',
		'  }).then(function(){',
		'    return new Promise(function(res){',
		'      if(!gun.user){ res(null); return }',
		'      var user = gun.user();',
		'      var done = false;',
		'      setTimeout(function(){ if(!done){ done = true; res(null); } }, 5000);',
		'      user.create("mig_alice", "correct-horse-battery-staple", function(cAck){',
		'        if(done || (cAck && cAck.err)){ if(!done){ done = true; res(null); } return }',
		'        user.auth("mig_alice", "correct-horse-battery-staple", function(aAck){',
		'          if(done || (aAck && aAck.err)){ if(!done){ done = true; res(null); } return }',
		'          var pub = aAck && aAck.sea && aAck.sea.pub ? aAck.sea.pub : null;',
		'          user.get("profile").put({ bio: "hello from " + ver, score: 77 }, function(){',
		'            setTimeout(function(){ if(!done){ done = true; res(pub); } }, 350);',
		'          });',
		'        });',
		'      });',
		'    });',
		'  }).then(function(seaPub){',
		'    setTimeout(function(){',
		'      console.log("GEN_META:" + JSON.stringify({ era: ver, seaPub: seaPub }));',
		'      process.exit(0);',
		'    }, 350);',
		'  });',
		'}',
		'run().catch(function(err){ console.error(err); process.exit(1); });'
	].join('\n');

	const output = runNodeScript(script, workDir, [
		moduleDir,
		outputDir,
		version,
		String(PERSON_COUNT),
		String(EDGE_COUNT)
	]);
	const lines = output.trim().split('\n');
	for (let i = lines.length - 1; i >= 0; i--) {
		if (lines[i].indexOf('GEN_META:') === 0) {
			return JSON.parse(lines[i].slice('GEN_META:'.length));
		}
	}
	throw new Error('Missing GEN_META output for ' + version + ': ' + output);
}

// Blocks the thread; falls back to a busy loop where Atomics.wait is not available.
function sleepSync(milliseconds) {
	try {
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
		return;
	} catch (e) {}
	const endTime = Date.now() + milliseconds;
	while (Date.now() < endTime) {
		// Busy waiting is the fallback without Atomics.wait.
	}
}

// Parses the pre-JSON RAD text format into a radix tree. Returns null if the text is malformed.
// Each record is a depth token, a '#' key token and optionally a '=' or ':' value token.
function parseRadText(raw) {
	let value;
	let keyPart;
	let separator;
	const disk = RadixLib();
	separator = String.fromCharCode(31);
	// Reads one token: [text before the separator, decoded value, remaining text].
	function readToken(text) {
		if (!text) {
			return;
		}
		const separatorIndex = text.indexOf(separator);
		if (!text[separatorIndex]) {
			return;
		}
		const decodeInfo = {};
		const decoded = decode(text.slice(separatorIndex), decodeInfo);
		if (!decodeInfo.i) {
			return;
		}
		return [text.slice(0, separatorIndex), decoded, text.slice(separatorIndex + decodeInfo.i)];
	}
	let token = readToken(raw);
	let keyParts = [];
	if (!token || token[1] !== 0) {
		return null;
	}
	while (token) {
		const previousLength = (token[2] || '').length;
		const depth = token[1];
		token = readToken(token[2]) || '';
		if (token[0] === '#' && typeof token[1] === 'string') {
			keyPart = token[1];
			keyParts = keyParts.slice(0, depth);
			if (depth <= keyParts.length) {
				keyParts.push(keyPart);
			}
		} else {
			return null;
		}
		token = readToken(token[2]) || '';
		if (token[0] === '\n') {
			continue;
		}
		if (token[0] === '=' || token[0] === ':') {
			value = token[1];
		}
		if (keyPart !== undefined && value !== undefined) {
			disk(keyParts.join(''), value);
		}
		token = readToken(token[2]);
		if (token && (token[2] || '').length >= previousLength) {
			break;
		}
	}
	return disk;
}

// Calls callback(value, key) for every value stored in a JSON radix tree.
function walkRadixTree(node, prefix, callback) {
	if (!node || typeof node !== 'object') {
		return;
	}
	const keys = Object.keys(node);
	for (let i = 0; i < keys.length; i++) {
		const key = keys[i];
		if (key === '') {
			callback(node[key], prefix);
			continue;
		}
		walkRadixTree(node[key], prefix + key, callback);
	}
}

// Walks a data file in either format, calling callback(value, key). Returns false if it cannot be parsed.
function walkRawRadix(raw, callback) {
	const separator = String.fromCharCode(31);
	if (!raw) {
		return false;
	}
	if (raw[0] === separator) {
		const disk = parseRadText(raw);
		if (!disk) {
			return false;
		}
		RadixLib.map(disk, callback);
		return true;
	}
	if (raw[0] === '{') {
		try {
			const tree = JSON.parse(raw);
			if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
				return false;
			}
			walkRadixTree(tree, '', callback);
			return true;
		} catch (e) {
			return false;
		}
	}
	return false;
}

// Counts the bogus "undefined" branches that an old serializer bug left in a JSON file.
function countUndefBranchesInRaw(raw) {
	if (!raw || raw[0] !== '{') {
		return 0;
	}
	try {
		const tree = JSON.parse(raw);
		if (!tree || typeof tree !== 'object') {
			return 0;
		}
		const stack = [tree];
		let count = 0;
		while (stack.length) {
			const branch = stack.pop();
			const keys = Object.keys(branch);
			for (let i = 0; i < keys.length; i++) {
				const key = keys[i];
				if (key === '') {
					const leaf = branch[key];
					if (
						leaf &&
						typeof leaf === 'object' &&
						!Array.isArray(leaf) &&
						Object.prototype.hasOwnProperty.call(leaf, 'undefined')
					) {
						count++;
					}
					continue;
				}
				if (key === 'undefined') {
					count++;
					continue;
				}
				if (branch[key] && typeof branch[key] === 'object' && !Array.isArray(branch[key])) {
					stack.push(branch[key]);
				}
			}
		}
		return count;
	} catch (e) {
		return 0;
	}
}

// Value of a stored node property, from either the object form or the escaped text form.
function extractNameValue(value, esc) {
	if (value && typeof value === 'object') {
		return value[':'];
	}
	if (typeof value === 'string' && value.indexOf(esc) === 0) {
		const stateMarkerIndex = value.lastIndexOf('>');
		if (stateMarkerIndex >= 0) {
			return decode(value.slice(0, stateMarkerIndex), null, esc);
		}
	}
	return undefined;
}

// Inspects a data folder without GUN: which test nodes (k00..k99) survived, and which files or keys are damaged.
// Mislocated keys are stored in a chunk they no longer belong to; orphaned files are missing from the %1C index.
function auditDirtyDir(dir) {
	let nextChunk;
	let chunkName;
	let fileName;
	const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
	const dirEntries = {};
	const dirList = [];
	const dirPath = path.join(dir, '%1C');
	const unparsable = [];
	if (fs.existsSync(dirPath)) {
		const dirRaw = fs.readFileSync(dirPath, 'utf8');
		const parsedDir = walkRawRadix(dirRaw, (value, key) => {
			if (!value) {
				return;
			}
			let decodedKey = key;
			try {
				decodedKey = decodeURIComponent(key);
			} catch (e) {
				// not encoded: use the name as it is
			}
			dirEntries[decodedKey] = 1;
			dirList.push(decodedKey);
		});
		if (!parsedDir) {
			unparsable.push('%1C');
		}
	}
	dirList.sort();

	const FIELD_SEPARATOR = String.fromCharCode(27);
	const persisted = {};
	const allChunkNodes = {};
	const orphaned = [];
	let mislocated = 0;
	let duplicates = 0;
	let undefBranches = 0;
	const seenKeys = {};

	for (let i = 0; i < files.length; i++) {
		fileName = files[i];
		if (fileName === '%1C' || fileName[0] === '.' || fileName.slice(-4) === '.tmp') {
			continue;
		}
		chunkName = fileName;
		try {
			chunkName = decodeURIComponent(fileName);
		} catch (e) {
			// not encoded: use the name as it is
		}
		if (fileName !== '!' && !dirEntries[chunkName]) {
			orphaned.push(fileName);
		}
		nextChunk = null;
		for (let chunkIndex = 0; chunkIndex < dirList.length; chunkIndex++) {
			if (dirList[chunkIndex] > chunkName) {
				nextChunk = dirList[chunkIndex];
				break;
			}
		}
		const raw = fs.readFileSync(path.join(dir, fileName), 'utf8');
		undefBranches += countUndefBranchesInRaw(raw);
		const parsedOk = walkRawRadix(raw, (value, key) => {
			if (seenKeys[key]) {
				duplicates++;
			}
			seenKeys[key] = fileName;
			if (nextChunk && key >= nextChunk) {
				mislocated++;
			}
			const parts = key.split(FIELD_SEPARATOR);
			const soul = parts[0];
			const property = parts[1];
			if (!soul || typeof property !== 'string') {
				return;
			}
			if (/^k\d\d$/.test(soul) && property === 'name') {
				const name = extractNameValue(value, FIELD_SEPARATOR);
				const nodeIndex = parseInt(soul.slice(1), 10);
				if (typeof name === 'string' && name.indexOf('N_' + nodeIndex + '_w') === 0) {
					persisted[soul] = 1;
					allChunkNodes[soul] = 1;
				}
			}
		});
		if (!parsedOk) {
			unparsable.push(fileName);
		}
	}

	return {
		persistedNodeIds: Object.keys(persisted).sort(),
		allChunkNodeIds: Object.keys(allChunkNodes).sort(),
		orphanedFiles: orphaned,
		mislocatedKeys: mislocated,
		duplicateKeys: duplicates,
		undefBranches,
		unparsableFiles: unparsable
	};
}

// Has an old release write under stress until its known bugs leave a damaged dataset that spec.accept() approves.
// Tries up to 5 times and returns the last audit, so the caller must check it again.
function writeDirtyEraWithPeer(spec, moduleDir, outputDir, workDir) {
	let exited;
	let lastAudit = null;
	for (let attempt = 0; attempt < 5; attempt++) {
		rmDir(outputDir);
		ensureDir(outputDir);
		const burstScript = [
			'var modDir = process.argv[1];',
			'var dataDir = process.argv[2];',
			'var chunkSz = parseInt(process.argv[3], 10);',
			'var count = parseInt(process.argv[4], 10);',
			'var withEdges = process.argv[5] === "1";',
			'var Gun = require(modDir);',
			'function pad(n){ return (n < 10 ? "0" : "") + n; }',
			'var gun = Gun({ file: dataDir, chunk: chunkSz, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
			'for(var w = 0; w < 3; w++){',
			'  (function(wave){',
			'    setTimeout(function(){',
			'      for(var i = 0; i < count; i++){',
			'        var id = "k" + pad(i);',
			'        var nextId = "k" + pad((i + 1) % count);',
			'        gun.get(id).put({',
			'          name: "N_" + i + "_w" + wave,',
			'          wave: wave,',
			'          esc: "a\\\\\\"b\\\\c\\nd",',
			'          pad: "zzzzzzzzzzzzzzzzzzzzzzzzzz"',
			'        });',
			'        if(withEdges){',
			'          var adj = {};',
			'          adj[nextId] = { "#": nextId };',
			'          gun.get(id + "/knows").put(adj);',
			'        }',
			'      }',
			'    }, wave * 15);',
			'  }(w));',
			'}',
			'setTimeout(function(){ process.exit(0); }, 850);'
		].join('\n');

		if (spec.sigkill) {
			const child = childProcess.spawn(
				process.execPath,
				[
					'-e',
					burstScript,
					moduleDir,
					outputDir,
					String(spec.chunk),
					String(spec.count),
					spec.withEdges ? '1' : '0'
				],
				{ cwd: workDir, stdio: 'ignore' }
			);
			exited = false;
			child.on('exit', () => {
				exited = true;
			});
			const start = Date.now();
			while (!exited && Date.now() - start < 1200) {
				if (fs.existsSync(outputDir) && fs.readdirSync(outputDir).length >= 5) {
					sleepSync(35 + attempt * 25);
					break;
				}
				sleepSync(15);
			}
			child.kill('SIGKILL');
			sleepSync(60);
		} else {
			try {
				execFileSync(
					process.execPath,
					[
						'-e',
						burstScript,
						moduleDir,
						outputDir,
						String(spec.chunk),
						String(spec.count),
						spec.withEdges ? '1' : '0'
					],
					{ cwd: workDir, encoding: 'utf8', timeout: 10000, stdio: 'pipe' }
				);
			} catch (e) {
				// Old releases may crash under this load; the files they leave behind are what matters.
			}
		}

		const audit = auditDirtyDir(outputDir);
		lastAudit = audit;
		const accepted = audit.persistedNodeIds.length >= 10 && spec.accept(audit);
		if (accepted) {
			return audit;
		}
	}
	return lastAudit;
}

function copyDirFiles(sourceDir, targetDir) {
	ensureDir(targetDir);
	const entries = fs.readdirSync(sourceDir);
	for (let i = 0; i < entries.length; i++) {
		const fileName = entries[i];
		if (fileName[0] === '.' || fileName.slice(-4) === '.tmp') {
			continue;
		}
		const sourcePath = path.join(sourceDir, fileName);
		if (!fs.statSync(sourcePath).isFile()) {
			continue;
		}
		fs.writeFileSync(path.join(targetDir, fileName), fs.readFileSync(sourcePath));
	}
}

// Returns { file name: content } for every regular file, skipping dot files and .tmp files.
function readSnapshotFilesFromDisk(dir) {
	const files = {};
	const entries = fs.readdirSync(dir).sort();
	for (let i = 0; i < entries.length; i++) {
		const fileName = entries[i];
		if (fileName[0] === '.' || fileName.slice(-4) === '.tmp') {
			continue;
		}
		const filePath = path.join(dir, fileName);
		if (!fs.statSync(filePath).isFile()) {
			continue;
		}
		files[fileName] = fs.readFileSync(filePath, 'utf8');
	}
	return files;
}

// Opens a copy of a dataset with the current code and checks that all of its data can be read (and, for a damaged
// dataset, that writing to it repairs the misplaced and duplicate keys).
function verifySnapshotWithGithub(snapshotName, sourceDir, meta, workDir) {
	const verifyDir = path.join(workDir, 'verify_' + snapshotName.replace(/[^a-z0-9]/gi, '_'));
	rmDir(verifyDir);
	copyDirFiles(sourceDir, verifyDir);

	const script = [
		'var assert = require("assert");',
		'var fs = require("fs");',
		'var path = require("path");',
		'var githubIndex = process.argv[1];',
		'var verifyDir = process.argv[2];',
		'var meta = JSON.parse(process.argv[3]);',
		'var Gun = require(githubIndex);',
		'var chunkSz = meta.chunk || 1024;',
		'var gun = Gun({ file: verifyDir, chunk: chunkSz, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'function readOne(soul, check){',
		'  return new Promise(function(res, rej){',
		'    var done = false;',
		'    var to = setTimeout(function(){ if(!done){ done = true; rej(new Error("Timeout reading " + soul)); } }, 4000);',
		'    gun.get(soul).on(function(d, k, m, ev){',
		'      if(done || !d || (check && !check(d))){ return }',
		'      done = true; clearTimeout(to); ev && ev.off(); res(Object.assign({}, d));',
		'    });',
		'  });',
		'}',
		'function putOne(soul, val){',
		'  return new Promise(function(res, rej){',
		'    var done = false;',
		'    var to = setTimeout(function(){ if(!done){ done = true; rej(new Error("Timeout writing " + soul)); } }, 4000);',
		'    gun.get(soul).put(val, function(a){',
		'      if(done){ return }',
		'      done = true; clearTimeout(to);',
		'      if(a && a.err){ rej(new Error(a.err)); return }',
		'      res();',
		'    });',
		'  });',
		'}',
		'function pad(n){ return (n < 10 ? "0" : "") + n; }',
		'function run(){',
		'  if(meta.kind === "dirty"){',
		'    var chain = Promise.resolve();',
		'    for(var i = 0; i < meta.persistedNodeIds.length; i++){',
		'      (function(nid){',
		'        var idx = parseInt(nid.slice(1), 10);',
		'        chain = chain.then(function(){',
		'          return readOne(nid, function(d){ return "string" === typeof d.name && 0 === d.name.indexOf("N_" + idx + "_w") && "undefined" !== typeof d.wave && !!d.esc && !!d.pad; });',
		'        });',
		'      }(meta.persistedNodeIds[i]));',
		'    }',
		'    return chain.then(function(){',
		'      if(!meta.unparsableFiles.length){',
		'        var cPath = path.join(path.dirname(verifyDir), "old_" + path.basename(verifyDir) + "_corrupted");',
		'        assert(!fs.existsSync(cPath), "Unexpected corrupt report file: " + cPath);',
		'      }',
		'      var w = [];',
		'      for(var wi = 0; wi < meta.count; wi++){',
		'        w.push(putOne("k" + pad(wi), { a_mig: true, zz_mig: true }));',
		'      }',
		'      return Promise.all(w);',
		'    }).then(function(){',
		'      return new Promise(function(res){ setTimeout(res, 120); });',
		'    }).then(function(){',
		'      console.log("VERIFY_OK:" + meta.era + ":" + meta.persistedNodeIds.length);',
		'    });',
		'  }',
		'  if(meta.kind === "old2020json"){',
		'    return readOne("test", function(d){ return d.paste === "hello world!!!"; }).then(function(d){',
		'      assert.strictEqual(d.paste, "hello world!!!");',
		'      console.log("VERIFY_OK:old2020json");',
		'    });',
		'  }',
		'  var chain2 = Promise.resolve();',
		'  for(var p = 0; p < meta.count; p++){',
		'    (function(idx){',
		'      var id = "p" + pad(idx);',
		'      chain2 = chain2.then(function(){',
		'        return readOne(id, function(d){',
		'          return d.name === "Person_" + idx && "undefined" !== typeof d.tricky && "undefined" !== typeof d.ok && "undefined" !== typeof d.age && "undefined" !== typeof d.ratio && "undefined" !== typeof d.empty && !!d.link;',
		'        }).then(function(d){',
		'          assert.strictEqual(d.age, 20 + idx);',
		'          assert.strictEqual(d.ok, idx % 2 === 0);',
		'          assert.strictEqual(d.empty, null);',
		'          assert.strictEqual(d.ratio, idx + 0.5);',
		'          assert.strictEqual(d.tricky, "line1\\nline2\\t\\"q\\"\\u001fc\\\\end");',
		'          assert(d.link && d.link["#"] === "p" + pad((idx + 1) % meta.count));',
		'          return readOne(id + "/knows", function(kd){',
		'            for(var e = 1; e <= meta.edges; e++){',
		'              if(!kd["p" + pad((idx + e) % meta.count)]){ return false }',
		'            }',
		'            return true;',
		'          });',
		'        });',
		'      });',
		'    }(p));',
		'  }',
		'  return chain2.then(function(){',
		'    return readOne("people", function(d){',
		'      for(var pi = 0; pi < meta.count; pi++){ if(!d["p" + pad(pi)]){ return false } }',
		'      return true;',
		'    });',
		'  }).then(function(){',
		'    return readOne("special/key*with%chars", function(d){',
		'      return d.val === "star%2A&pct%1B" && "undefined" !== typeof d.zero && "undefined" !== typeof d.unicode && "undefined" !== typeof d.falsy && "undefined" !== typeof d.emptyStr;',
		'    }).then(function(d){',
		'      assert.strictEqual(d.unicode, "caf\\u00e9 \\ud83d\\ude80 \\u65e5\\u672c\\u8a9e");',
		'      assert.strictEqual(d.zero, 0);',
		'      assert.strictEqual(d.falsy, false);',
		'      assert.strictEqual(d.emptyStr, "");',
		'    });',
		'  }).then(function(){',
		'    return readOne("config/app", function(d){ return d.era === meta.era && d.theme === "dark" && d.limit === 42; }).then(function(d){',
		'      assert.strictEqual(d.theme, "dark");',
		'      assert.strictEqual(d.limit, 42);',
		'    });',
		'  }).then(function(){',
		'    if(!meta.seaPub){ return }',
		'    return readOne("~@mig_alice", function(d){ return d && !!d["~" + meta.seaPub]; }).then(function(){',
		'      return readOne("~" + meta.seaPub, function(d){ return d && d.pub === meta.seaPub && !!d.auth && !!d.epub && !!d.profile; });',
		'    });',
		'  }).then(function(){',
		'    var cPath = path.join(path.dirname(verifyDir), "old_" + path.basename(verifyDir) + "_corrupted");',
		'    assert(!fs.existsSync(cPath), "Unexpected corrupt report file: " + cPath);',
		'    console.log("VERIFY_OK:" + meta.era + ":" + meta.count);',
		'  });',
		'}',
		'run().then(function(){ process.exit(0); }).catch(function(e){ console.error(e); process.exit(1); });'
	].join('\n');

	const output = runNodeScript(script, workDir, [GITHUB_INDEX, verifyDir, JSON.stringify(meta)]);
	assert(output.indexOf('VERIFY_OK:') !== -1, 'Verification failed for ' + snapshotName + ': ' + output);
	if (meta.kind === 'dirty') {
		const afterAudit = auditDirtyDir(verifyDir);
		assert.strictEqual(
			afterAudit.mislocatedKeys,
			0,
			snapshotName + ' still has mislocatedKeys after flush: ' + JSON.stringify(afterAudit)
		);
		assert.strictEqual(
			afterAudit.duplicateKeys,
			0,
			snapshotName + ' still has duplicateKeys after flush: ' + JSON.stringify(afterAudit)
		);
	}
	rmDir(verifyDir);
}

DIRTY_SPECS = [
	{
		era: '0.2019.627-dirty',
		peer: '0.2019.627',
		chunk: 600,
		count: DIRTY_COUNT_DEFAULT,
		withEdges: false,
		sigkill: false,
		accept: function (audit) {
			return audit.mislocatedKeys > 0 && audit.duplicateKeys > 0;
		}
	},
	{
		era: '0.2019.1228-dirty',
		peer: '0.2019.1228',
		chunk: 600,
		count: DIRTY_COUNT_DEFAULT,
		withEdges: false,
		sigkill: false,
		accept: function (audit) {
			return audit.mislocatedKeys > 0 && audit.duplicateKeys > 0;
		}
	},
	{
		era: '0.2020.421-dirty',
		peer: '0.2020.421',
		chunk: 600,
		count: DIRTY_COUNT_DEFAULT,
		withEdges: false,
		sigkill: true,
		accept: function (audit) {
			return (
				audit.orphanedFiles.length > 0 ||
				audit.mislocatedKeys > 0 ||
				audit.duplicateKeys > 0 ||
				audit.unparsableFiles.length > 0
			);
		}
	},
	{
		era: '0.2020.1241-dirty',
		peer: '0.2020.1241',
		chunk: 1024,
		count: DIRTY_COUNT_1241,
		withEdges: true,
		sigkill: false,
		accept: function (audit) {
			return audit.orphanedFiles.length > 0;
		}
	}
];

// Generates and verifies every dataset in a temporary folder. Only when all of them are good are they copied to
// test/rad/old, with the snapshots.js bundle, so a failure leaves the tracked fixtures as they are.
function generateSnapshots() {
	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-gen-mig-'));
	const newDir = path.join(workDir, 'old');
	ensureDir(newDir);
	const bundle = {};
	try {
		for (let i = 0; i < STANDARD_ERAS.length; i++) {
			const version = STANDARD_ERAS[i];
			const moduleDir = resolvePeer(version);
			const eraDir = path.join(newDir, version);
			const genMeta = writeStandardEraWithPeer(version, moduleDir, eraDir, workDir);
			const meta = {
				era: version,
				kind: 'standard',
				count: PERSON_COUNT,
				edges: EDGE_COUNT,
				seaPub: genMeta.seaPub || null
			};
			verifySnapshotWithGithub(version, eraDir, meta, workDir);
			bundle[version] = {
				meta,
				files: readSnapshotFilesFromDisk(eraDir)
			};
		}

		for (let specIndex = 0; specIndex < DIRTY_SPECS.length; specIndex++) {
			const spec = DIRTY_SPECS[specIndex];
			const dirtyModDir = resolvePeer(spec.peer);
			const dirtyDir = path.join(newDir, spec.era);
			const dirtyAudit = writeDirtyEraWithPeer(spec, dirtyModDir, dirtyDir, workDir);
			assert(
				spec.accept(dirtyAudit),
				spec.era + ' failed to organically produce dirty artifacts: ' + JSON.stringify(dirtyAudit)
			);
			const dirtyMeta = {
				era: spec.era,
				peer: spec.peer,
				kind: 'dirty',
				chunk: spec.chunk,
				count: spec.count,
				persistedNodeIds: dirtyAudit.persistedNodeIds,
				allChunkNodeIds: dirtyAudit.allChunkNodeIds,
				orphanedFiles: dirtyAudit.orphanedFiles,
				mislocatedKeys: dirtyAudit.mislocatedKeys,
				duplicateKeys: dirtyAudit.duplicateKeys,
				undefBranches: dirtyAudit.undefBranches,
				unparsableFiles: dirtyAudit.unparsableFiles
			};
			verifySnapshotWithGithub(spec.era, dirtyDir, dirtyMeta, workDir);
			bundle[spec.era] = {
				meta: dirtyMeta,
				files: readSnapshotFilesFromDisk(dirtyDir)
			};
		}

		const old2020Meta = { era: 'old2020json', kind: 'old2020json' };
		verifySnapshotWithGithub('old2020json', OLD2020_DIR, old2020Meta, workDir);
		bundle.old2020json = {
			meta: old2020Meta,
			files: readSnapshotFilesFromDisk(OLD2020_DIR)
		};

		const bundleSource = [
			'/* Auto-generated by test/rad/generate-migrate-test.js from real Gun peer releases. DO NOT EDIT BY HAND. */',
			';(function(){',
			'  var SNAPSHOTS = ' + JSON.stringify(bundle) + ';',
			'  try{ module.exports = SNAPSHOTS; }catch(e){}',
			"  if('undefined' !== typeof window){ window.RAD_OLD_SNAPSHOTS = SNAPSHOTS; }",
			'}());',
			''
		].join('\n');
		ensureDir(OLD_DIR);
		fs.readdirSync(newDir).forEach((era) => {
			rmDir(path.join(OLD_DIR, era));
			copyDirFiles(path.join(newDir, era), path.join(OLD_DIR, era));
		});
		fs.writeFileSync(path.join(OLD_DIR, 'snapshots.js'), bundleSource, 'utf8');

		const summary = {};
		const names = Object.keys(bundle);
		for (let nameIndex = 0; nameIndex < names.length; nameIndex++) {
			const name = names[nameIndex];
			summary[name] = {
				files: Object.keys(bundle[name].files).length,
				meta: bundle[name].meta
			};
		}
		console.log(JSON.stringify(summary, null, 2));
	} finally {
		rmDir(workDir);
	}
}

// Live check: 200 people written by 0.2020.1241, then read and extended to 300 by the current code, then re-read.
function runLiveScale020201241(workDir) {
	const npmModuleDir = resolvePeer('0.2020.1241');
	const radDir = path.join(workDir, 'live_npm_200');
	rmDir(radDir);

	const writeScript = [
		'var modDir = process.argv[1];',
		'var radDir = process.argv[2];',
		'var Gun = require(modDir);',
		'var gun = Gun({ file: radDir, chunk: 8192, until: 5, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'var PERSONS = 200, EDGES = 3, index = {};',
		'function putSync(ref, val){',
		'  return new Promise(function(res, rej){',
		'    ref.put(val, function(a){ if(a && a.err){ rej(new Error(a.err)); return } res(); });',
		'  });',
		'}',
		'(function(){',
		'  var chain = Promise.resolve();',
		'  for(var w = 0; w < PERSONS; w += 20){',
		'    (function(start){',
		'      chain = chain.then(function(){',
		'        var batch = [];',
		'        for(var i = start; i < start + 20; i++){',
		'          var id = "p" + i;',
		'          var adj = {};',
		'          for(var e = 1; e <= EDGES; e++){',
		'            var t = "p" + ((i + e) % PERSONS);',
		'            adj[t] = { "#": t };',
		'          }',
		'          batch.push(putSync(gun.get(id), { name: "Person_" + i, age: 20 + i, knows: { "#": id + "/knows" } }));',
		'          batch.push(putSync(gun.get(id + "/knows"), adj));',
		'          index[id] = { "#": id };',
		'        }',
		'        return Promise.all(batch);',
		'      });',
		'    }(w));',
		'  }',
		'  chain.then(function(){',
		'    return putSync(gun.get("people"), index);',
		'  }).then(function(){',
		'    return putSync(gun.get("config/app"), { theme: "dark", limit: 42 });',
		'  }).then(function(){',
		'    setTimeout(function(){ console.log("PHASE1_OK"); process.exit(0); }, 150);',
		'  }).catch(function(e){ console.error(e); process.exit(1); });',
		'}());'
	].join('\n');
	const writeOutput = runNodeScript(writeScript, workDir, [npmModuleDir, radDir]);
	assert(writeOutput.indexOf('PHASE1_OK') !== -1, 'Live phase 1 failed: ' + writeOutput);
	const npmFiles = fs.readdirSync(radDir).length;
	assert(npmFiles > 3, 'Expected splits under 0.2020.1241, got ' + npmFiles);

	const upgradeScript = [
		'var assert = require("assert");',
		'var githubIndex = process.argv[1];',
		'var radDir = process.argv[2];',
		'var Gun = require(githubIndex);',
		'var gun = Gun({ file: radDir, chunk: 8192, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'function readOne(soul, check){',
		'  return new Promise(function(res, rej){',
		'    var done = false;',
		'    var to = setTimeout(function(){ if(!done){ done = true; rej(new Error("Timeout reading " + soul)); } }, 4000);',
		'    gun.get(soul).on(function(d, k, m, ev){',
		'      if(done || !d || (check && !check(d))){ return }',
		'      done = true; clearTimeout(to); ev && ev.off(); res(Object.assign({}, d));',
		'    });',
		'  });',
		'}',
		'(function(){',
		'  readOne("config/app", function(d){ return d.theme === "dark" && d.limit === 42; }).then(function(cfg){',
		'    assert.strictEqual(cfg.limit, 42);',
		'    return readOne("people", function(d){',
		'      for(var i = 0; i < 200; i++){ if(!d["p" + i]){ return false } }',
		'      return true;',
		'    });',
		'  }).then(function(){',
		'    var chain = Promise.resolve();',
		'    for(var i = 0; i < 200; i++){',
		'      (function(idx){',
		'        chain = chain.then(function(){',
		'          return readOne("p" + idx, function(d){ return d.name === "Person_" + idx && "undefined" !== typeof d.age && !!d.knows; }).then(function(p){',
		'            assert.strictEqual(p.age, 20 + idx);',
		'            return readOne("p" + idx + "/knows", function(kd){',
		'              return !!kd["p" + ((idx + 1) % 200)] && !!kd["p" + ((idx + 2) % 200)] && !!kd["p" + ((idx + 3) % 200)];',
		'            });',
		'          });',
		'        });',
		'      }(i));',
		'    }',
		'    return chain;',
		'  }).then(function(){',
		'    return new Promise(function(res, rej){',
		'      var pending = 100 * 2 + 1;',
		'      function ack(a){',
		'        if(a && a.err){ rej(new Error(a.err)); return }',
		'        if(--pending === 0){ res(); }',
		'      }',
		'      var index2 = {};',
		'      for(var i = 200; i < 300; i++){',
		'        var id = "p" + i;',
		'        var adj = {};',
		'        for(var e = 1; e <= 3; e++){',
		'          var t = "p" + (200 + ((i + e) % 100));',
		'          adj[t] = { "#": t };',
		'        }',
		'        gun.get(id).put({ name: "Person_" + i, age: 20 + i, knows: { "#": id + "/knows" } }, ack);',
		'        gun.get(id + "/knows").put(adj, ack);',
		'        index2[id] = { "#": id };',
		'      }',
		'      gun.get("people").put(index2, ack);',
		'    });',
		'  }).then(function(){',
		'    console.log("PHASE2_OK"); process.exit(0);',
		'  }).catch(function(e){ console.error(e); process.exit(1); });',
		'}());'
	].join('\n');
	const upgradeOutput = runNodeScript(upgradeScript, workDir, [GITHUB_INDEX, radDir]);
	assert(upgradeOutput.indexOf('PHASE2_OK') !== -1, 'Live phase 2 failed: ' + upgradeOutput);

	const verifyScript = [
		'var assert = require("assert");',
		'var githubIndex = process.argv[1];',
		'var radDir = process.argv[2];',
		'var Gun = require(githubIndex);',
		'var gun = Gun({ file: radDir, chunk: 8192, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'function readOne(soul, check){',
		'  return new Promise(function(res, rej){',
		'    var done = false;',
		'    var to = setTimeout(function(){ if(!done){ done = true; rej(new Error("Timeout reading " + soul)); } }, 4000);',
		'    gun.get(soul).on(function(d, k, m, ev){',
		'      if(done || !d || (check && !check(d))){ return }',
		'      done = true; clearTimeout(to); ev && ev.off(); res(Object.assign({}, d));',
		'    });',
		'  });',
		'}',
		'(function(){',
		'  readOne("people", function(d){',
		'    for(var i = 0; i < 300; i++){ if(!d["p" + i]){ return false } }',
		'    return true;',
		'  }).then(function(){',
		'    var chain = Promise.resolve();',
		'    for(var i = 0; i < 300; i++){',
		'      (function(idx){',
		'        chain = chain.then(function(){',
		'          return readOne("p" + idx, function(d){ return d.name === "Person_" + idx && "undefined" !== typeof d.age && !!d.knows; }).then(function(p){',
		'            assert.strictEqual(p.age, 20 + idx);',
		'            return readOne("p" + idx + "/knows", function(kd){',
		'              for(var e = 1; e <= 3; e++){',
		'                var tgt = idx < 200 ? ("p" + ((idx + e) % 200)) : ("p" + (200 + ((idx + e) % 100)));',
		'                if(!kd[tgt]){ return false }',
		'              }',
		'              return true;',
		'            });',
		'          });',
		'        });',
		'      }(i));',
		'    }',
		'    return chain;',
		'  }).then(function(){',
		'    console.log("PHASE3_OK"); process.exit(0);',
		'  }).catch(function(e){ console.error(e); process.exit(1); });',
		'}());'
	].join('\n');
	const verifyOutput = runNodeScript(verifyScript, workDir, [GITHUB_INDEX, radDir]);
	assert(verifyOutput.indexOf('PHASE3_OK') !== -1, 'Live phase 3 failed: ' + verifyOutput);

	const corruptPath = path.join(workDir, 'old_live_npm_200_corrupted');
	assert(!fs.existsSync(corruptPath), 'Clean upgrade should not create ' + corruptPath);

	return {
		npm_files: npmFiles,
		upgraded_files: fs.readdirSync(radDir).length,
		persons_verified: 300,
		edges_verified: 900,
		clean_no_corrupt_file: true
	};
}

// Live check: finds a node size for which 0.2020.1241 writes an "undefined" branch, then checks that the current
// code repairs the file on load without reporting it as corrupted.
function runLiveYsonUndefined020201241(workDir) {
	const npmModuleDir = resolvePeer('0.2020.1241');
	const radDir = path.join(workDir, 'live_yson_undef');
	const candidates = [1848, 1849, 1850, 1852, 1855, 1858, 1861, 1865];
	let undefBefore = 0;
	for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
		const keyCount = candidates[candidateIndex];
		rmDir(radDir);
		const writeScript = [
			'var Gun = require(process.argv[1]);',
			'var gun = Gun({ file: process.argv[2], chunk: 500000, until: 5, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
			'var obj = {};',
			'for(var i = 0; i < ' + keyCount + '; i++){ obj["k" + i] = i; }',
			'gun.get("ysonnode").put(obj);',
			'setTimeout(function(){ process.exit(0); }, 250);'
		].join('\n');
		runNodeScript(writeScript, workDir, [npmModuleDir, radDir]);

		const rewriteScript = [
			'var Gun = require(process.argv[1]);',
			'var gun = Gun({ file: process.argv[2], chunk: 500000, until: 5, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
			'gun.get("ysonnode").put({ trigger: 1 });',
			'setTimeout(function(){ process.exit(0); }, 250);'
		].join('\n');
		runNodeScript(rewriteScript, workDir, [npmModuleDir, radDir]);

		const rawBefore = fs.readFileSync(path.join(radDir, '!'), 'utf8');
		undefBefore = countUndefBranchesInRaw(rawBefore);
		if (undefBefore > 0) {
			break;
		}
	}
	assert(undefBefore > 0, 'Expected 0.2020.1241 yson to organically emit "undefined" branch');

	const healScript = [
		'var assert = require("assert");',
		'var fs = require("fs");',
		'var path = require("path");',
		'var Gun = require(process.argv[1]);',
		'var Radisk = require(process.argv[2]);',
		'var radDir = process.argv[3];',
		'var gun = Gun({ file: radDir, chunk: 500000, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'gun.get("ysonnode").on(function(d, k, m, ev){',
		'  if(!d || d.k0 !== 0 || d.k1845 !== 1845 || d.trigger !== 1){ return }',
		'  ev && ev.off();',
		'  assert.strictEqual(d.k1845, 1845);',
		'  var inst = Radisk.has[radDir];',
		'  assert(inst && inst.corrupted, "Expected repaired stats on yson node");',
		'  assert(inst.corrupted.totalRepaired > 0, "Expected totalRepaired > 0");',
		'  assert.strictEqual(inst.corrupted.totalCorrupted, 0);',
		'  var cPath = path.join(path.dirname(radDir), "old_" + path.basename(radDir) + "_corrupted");',
		'  assert(!fs.existsSync(cPath), "Clean self-heal should not write " + cPath);',
		'  console.log("YSON_HEAL_OK:" + inst.corrupted.totalRepaired);',
		'  process.exit(0);',
		'});',
		'setTimeout(function(){ console.error("TIMEOUT_YSON_HEAL"); process.exit(1); }, 5000);'
	].join('\n');
	const healOutput = runNodeScript(healScript, workDir, [
		GITHUB_INDEX,
		path.join(REPO_ROOT, 'lib', 'radisk.js'),
		radDir
	]);
	assert(healOutput.indexOf('YSON_HEAL_OK:') !== -1, 'YSON heal verification failed: ' + healOutput);
	return {
		undef_branches_before: undefBefore,
		total_corrupted: 0,
		clean_no_corrupt_file: true
	};
}

// Runs source text in a child process and sends it `signal` killAfterGoMs after it prints GO_WRITE (never if null).
// Resolves with { code, sig, out, err, armed }; `armed` tells whether the kill was scheduled.
function spawnChildWithSignal(script, env, signal, killAfterGoMs, cwd) {
	return new Promise((resolve) => {
		const child = childProcess.spawn(process.execPath, ['-e', script], {
			cwd,
			env: Object.assign({}, process.env, env),
			stdio: ['ignore', 'pipe', 'pipe']
		});
		let stdout = '';
		let stderr = '';
		let armed = false;
		let timer = null;
		const safetyTimer = setTimeout(() => {
			child.kill('SIGKILL');
		}, 8000);
		child.stdout.on('data', (chunk) => {
			stdout += chunk;
			if (
				!armed &&
				killAfterGoMs !== null &&
				killAfterGoMs !== undefined &&
				stdout.indexOf('GO_WRITE') !== -1
			) {
				armed = true;
				timer = setTimeout(() => {
					child.kill(signal || 'SIGKILL');
				}, killAfterGoMs);
			}
		});
		child.stderr.on('data', (chunk) => {
			stderr += chunk;
		});
		child.on('exit', (exitCode, exitSignal) => {
			clearTimeout(safetyTimer);
			if (timer) {
				clearTimeout(timer);
			}
			resolve({ code: exitCode, sig: exitSignal, out: stdout, err: stderr, armed });
		});
	});
}

// Lists the baseline nodes (b00..b99) that are intact on disk, and the files that cannot be parsed.
function auditHealthyBases(dir) {
	const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
	const FIELD_SEPARATOR = String.fromCharCode(27);
	const bases = {};
	const unparsable = [];
	for (let i = 0; i < files.length; i++) {
		const fileName = files[i];
		if (fileName === '%1C' || fileName[0] === '.' || fileName.slice(-4) === '.tmp') {
			continue;
		}
		const filePath = path.join(dir, fileName);
		if (!fs.statSync(filePath).isFile()) {
			continue;
		}
		const raw = fs.readFileSync(filePath, 'utf8');
		const parsedOk = walkRawRadix(raw, (value, key) => {
			const parts = key.split(FIELD_SEPARATOR);
			const soul = parts[0];
			const property = parts[1];
			if (!soul || typeof property !== 'string') {
				return;
			}
			if (/^b\d\d$/.test(soul) && property === 'name') {
				const name = extractNameValue(value, FIELD_SEPARATOR);
				if (typeof name === 'string' && name.indexOf('Base_') === 0) {
					bases[soul] = 1;
				}
			}
		});
		if (!parsedOk) {
			unparsable.push(fileName);
		}
	}
	return {
		healthyBaseIds: Object.keys(bases).sort(),
		unparsableFiles: unparsable
	};
}

// Live check: writes a baseline, kills the process several times while it writes, then checks that the current code
// recovers. For 'current' every acknowledged write must survive; for old releases, everything intact on disk must.
function runLiveSigkillForPeer(version, moduleDir, workDir) {
	const testDir = path.join(workDir, 'sigkill_' + version.replace(/[^a-z0-9]/gi, '_'));
	const dataDir = path.join(testDir, 'data');
	const ackLog = path.join(testDir, 'acked.txt');
	const corruptReportPath = path.join(testDir, 'old_data_corrupted');
	rmDir(testDir);
	ensureDir(dataDir);
	fs.writeFileSync(ackLog, '');

	const isCurrent = version === 'current';

	const baseScript = [
		'var fs = require("fs");',
		'var Gun = require(process.env.MOD);',
		'var gun = Gun({ file: process.env.DIR, chunk: 600, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'var isCur = process.env.IS_CUR === "1", log = process.env.LOG, done = 0;',
		'function pad(n){ return (n < 10 ? "0" : "") + n; }',
		'for(var i = 0; i < 20; i++){',
		'  (function(idx){',
		'    var id = "b" + pad(idx);',
		'    gun.get(id).put({ name: "Base_" + idx, n: idx, pad: new Array(40).join("b") }, function(ack){',
		'      if(ack && !ack.err){',
		'        if(isCur){ fs.appendFileSync(log, id + "\\n"); }',
		'        if(++done === 20 && isCur){ setTimeout(function(){ console.log("BASE_OK"); process.exit(0); }, 40); }',
		'      }',
		'    });',
		'  }(i));',
		'}',
		'setTimeout(function(){ console.log("BASE_FLUSH"); process.exit(0); }, isCur ? 2500 : 450);'
	].join('\n');

	const crashScript = [
		'var fs = require("fs");',
		'var Gun = require(process.env.MOD);',
		'var gun = Gun({ file: process.env.DIR, chunk: 600, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'var isCur = process.env.IS_CUR === "1", log = process.env.LOG, rnd = +process.env.ROUND;',
		'function pad(n){ return (n < 10 ? "0" : "") + n; }',
		'process.stdout.write("GO_WRITE\\n");',
		'function wave(w){',
		'  for(var i = 0; i < 20; i++){',
		'    (function(idx){',
		'      var id = "k" + pad(idx);',
		'      gun.get(id).put({ name: "K_" + rnd + "_" + w + "_" + idx, w: w, pad: new Array(40).join("k") }, function(ack){',
		'        if(isCur && ack && !ack.err){ try{ fs.appendFileSync(log, id + "\\n"); }catch(e){} }',
		'      });',
		'      if(idx < 5){ gun.get("b" + pad(idx)).put({ touched: w }); }',
		'    }(i));',
		'  }',
		'  if(w + 1 < 4){ setTimeout(function(){ wave(w + 1); }, 14); }',
		'}',
		'wave(0);',
		'setTimeout(function(){ process.exit(0); }, 2500);'
	].join('\n');

	const recoverScript = [
		'var assert = require("assert");',
		'var fs = require("fs");',
		'var Gun = require(process.env.REPO);',
		'var gun = Gun({ file: process.env.DIR, chunk: 600, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'var ids = JSON.parse(process.env.IDS);',
		'var left = ids.length, miss = 0;',
		'function readChecks(cb){',
		'  if(!left){ cb(); return }',
		'  var to = setTimeout(function(){ console.error("RECOVER_TIMEOUT left=" + left); process.exit(2); }, 5000);',
		'  ids.forEach(function(id){',
		'    var answered = false;',
		'    gun.get(id).on(function(d, k, m, ev){',
		'      if(answered || !d || "string" !== typeof d.name){ return }',
		'      answered = true; ev && ev.off();',
		'      if(--left === 0){ clearTimeout(to); cb(); }',
		'    });',
		'  });',
		'}',
		'readChecks(function(){',
		'  var pend = 6;',
		'  for(var p = 0; p < 6; p++){',
		'    (function(pi){',
		'      gun.get("post_0" + pi).put({ name: "Post_" + pi, ok: 1 }, function(a){',
		'        if(a && a.err){ console.error(a.err); process.exit(1); return }',
		'        if(--pend === 0){ setTimeout(function(){ console.log("RECOVER_POST_OK"); process.exit(0); }, 60); }',
		'      });',
		'    }(p));',
		'  }',
		'});'
	].join('\n');

	const coldVerifyScript = [
		'var assert = require("assert");',
		'var Gun = require(process.env.REPO);',
		'var gun = Gun({ file: process.env.DIR, chunk: 600, until: 1, radisk: true, localStorage: false, multicast: false, axe: false, peers: [] });',
		'var ids = JSON.parse(process.env.IDS);',
		'for(var p = 0; p < 6; p++){ ids.push("post_0" + p); }',
		'var left = ids.length;',
		'var to = setTimeout(function(){ console.error("COLD_TIMEOUT left=" + left); process.exit(2); }, 5000);',
		'ids.forEach(function(id){',
		'  var answered = false;',
		'  gun.get(id).on(function(d, k, m, ev){',
		'    if(answered || !d || "string" !== typeof d.name){ return }',
		'    answered = true; ev && ev.off();',
		'    if(--left === 0){ clearTimeout(to); console.log("COLD_VERIFY_OK:" + ids.length); process.exit(0); }',
		'  });',
		'});'
	].join('\n');

	const rounds = isCurrent
		? [
				{ sig: 'SIGKILL', delay: 12 },
				{ sig: 'SIGKILL', delay: 24 },
				{ sig: 'SIGTERM', delay: 16 }
			]
		: [
				{ sig: 'SIGKILL', delay: 15 },
				{ sig: 'SIGKILL', delay: 28 }
			];

	let kills = 0;
	let sigterms = 0;
	let diskAudit = null;
	let verifyIds = [];

	return spawnChildWithSignal(
		baseScript,
		{
			MOD: moduleDir,
			DIR: dataDir,
			LOG: ackLog,
			IS_CUR: isCurrent ? '1' : '0'
		},
		null,
		null,
		testDir
	)
		.then(() => {
			let chain = Promise.resolve();
			for (let round = 0; round < rounds.length; round++) {
				(function (roundIndex, killSpec) {
					chain = chain.then(() => {
						return spawnChildWithSignal(
							crashScript,
							{
								MOD: moduleDir,
								DIR: dataDir,
								LOG: ackLog,
								IS_CUR: isCurrent ? '1' : '0',
								ROUND: String(roundIndex)
							},
							killSpec.sig,
							killSpec.delay,
							testDir
						).then((result) => {
							if (result.sig === 'SIGKILL') {
								kills++;
							}
							if (result.sig === 'SIGTERM') {
								sigterms++;
							}
						});
					});
				})(round, rounds[round]);
			}
			return chain;
		})
		.then(() => {
			diskAudit = auditHealthyBases(dataDir);
			if (isCurrent) {
				assert.strictEqual(
					diskAudit.unparsableFiles.length,
					0,
					'current should have 0 unparsable files after SIGKILL: ' + JSON.stringify(diskAudit)
				);
				const rawAcked = fs.readFileSync(ackLog, 'utf8').trim().split('\n').filter(Boolean);
				const seenAck = {};
				for (let i = 0; i < rawAcked.length; i++) {
					if (!seenAck[rawAcked[i]]) {
						seenAck[rawAcked[i]] = 1;
						verifyIds.push(rawAcked[i]);
					}
				}
				assert(
					verifyIds.length >= 20,
					'current should verify at least 20 baseline acks, got ' + verifyIds.length
				);
			} else {
				verifyIds = diskAudit.healthyBaseIds;
				assert(
					verifyIds.length >= 10,
					version + ' expected >= 10 healthy base IDs on disk after crash, got ' + verifyIds.length
				);
			}
			return spawnChildWithSignal(
				recoverScript,
				{
					REPO: GITHUB_INDEX,
					DIR: dataDir,
					IDS: JSON.stringify(verifyIds)
				},
				null,
				null,
				testDir
			);
		})
		.then((recovery) => {
			assert(
				recovery.out.indexOf('RECOVER_POST_OK') !== -1,
				version + ' recovery failed: ' + recovery.err + ' ' + recovery.out
			);
			if (diskAudit.unparsableFiles.length === 0) {
				assert(
					!fs.existsSync(corruptReportPath),
					version + ' should not create ' + corruptReportPath + ' when 0 unparsable files'
				);
			} else {
				assert(
					fs.existsSync(corruptReportPath),
					version + ' should record unparsable files into ' + corruptReportPath
				);
			}
			return spawnChildWithSignal(
				coldVerifyScript,
				{
					REPO: GITHUB_INDEX,
					DIR: dataDir,
					IDS: JSON.stringify(verifyIds)
				},
				null,
				null,
				testDir
			);
		})
		.then((coldVerify) => {
			assert(
				coldVerify.out.indexOf('COLD_VERIFY_OK:') !== -1,
				version + ' cold verify failed: ' + coldVerify.err + ' ' + coldVerify.out
			);
			return {
				sigkills: kills,
				sigterms,
				unparsable_before: diskAudit.unparsableFiles.length,
				healthy_or_acked_verified: verifyIds.length,
				post_writes_verified: 6,
				clean_no_corrupt_file: diskAudit.unparsableFiles.length === 0
			};
		});
}

// Runs all live checks in a temporary folder and prints a JSON summary.
function runLiveVerification() {
	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gun-live-mig-'));
	const liveEras = STANDARD_ERAS.concat(['current']);
	const results = {};
	for (let i = 0; i < liveEras.length; i++) {
		const version = liveEras[i];
		const moduleDir = resolvePeer(version);
		const eraDir = path.join(workDir, 'live_' + version);
		const genMeta = writeStandardEraWithPeer(version, moduleDir, eraDir, workDir);
		const meta = {
			era: version,
			kind: 'standard',
			count: PERSON_COUNT,
			edges: EDGE_COUNT,
			seaPub: genMeta.seaPub || null
		};
		verifySnapshotWithGithub(version, eraDir, meta, workDir);
		results[version] = {
			files: fs.readdirSync(eraDir).length,
			persons_verified: PERSON_COUNT,
			edges_verified: PERSON_COUNT * EDGE_COUNT,
			sea_node_verified: !!meta.seaPub,
			clean_no_corrupt_file: true
		};
	}

	let killChain = Promise.resolve();
	for (let eraIndex = 0; eraIndex < liveEras.length; eraIndex++) {
		(function (era) {
			killChain = killChain.then(() => {
				const moduleDir = resolvePeer(era);
				return runLiveSigkillForPeer(era, moduleDir, workDir).then((stats) => {
					results[era + '_sigkill'] = stats;
				});
			});
		})(liveEras[eraIndex]);
	}

	killChain
		.then(() => {
			results['0.2020.1241_200p_scale'] = runLiveScale020201241(workDir);
			results['0.2020.1241_yson_undefined'] = runLiveYsonUndefined020201241(workDir);
			console.log(JSON.stringify(results, null, 2));
			rmDir(workDir);
			process.exit(0);
		})
		.catch((err) => {
			rmDir(workDir);
			console.error(err);
			process.exit(1);
		});
}

if (process.argv.indexOf('--live') !== -1) {
	runLiveVerification();
} else {
	generateSnapshots();
}
