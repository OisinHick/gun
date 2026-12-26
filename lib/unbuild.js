/*
 * unbuild.js — split a bundled file back into one file per module.
 *
 *   node lib/unbuild.js            gun.js      -> src/*.js   (npm run unbuild)
 *   node lib/unbuild.js sea        sea.js      -> sea/*.js   (npm run unbuildSea)
 *   node lib/unbuild.js lib/meta   lib/meta.js -> lib/meta/*.js
 *
 * The bundle is the source of truth: edit gun.js / sea.js, then run this. The output
 * folder is deleted and written again, so changes made there by hand are lost.
 *
 * A bundle looks like this:
 *
 *   /* UNBUILD *\/  ...the USE() module loader...  /* UNBUILD *\/
 *   USE(function (module) { ...code... })(USE, './name');
 *   USE((module) => { ...code... })(USE, './other');
 */
const fs = require('fs');
const path = require('path');
const removeRecursive = require('./fsrm');

const ROOT = path.join(__dirname, '..');
const LOADER_MARKER = '/* UNBUILD */';
// Captures (1) the module's code and (2) the path it is registered under.
const MODULE_PATTERN =
	/;?USE\((?:function\s*\(module\)|\(module\)\s*=>)\s*\{([\s\S]*?)\}\)\(USE,\s*['"]([^'"]+)['"]\)/g;

const bundleName = process.argv[2] || 'gun';
const isGun = bundleName === 'gun';
const outputDir = isGun ? 'src' : bundleName;

/** Read a file relative to the repository root, or return undefined if it is missing. */
function readIfExists(file) {
	const fullPath = path.join(ROOT, file);
	return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : undefined;
}

/** Write a file relative to the repository root, creating its folder if needed. */
function write(file, text) {
	const fullPath = path.join(ROOT, file);
	fs.mkdirSync(path.dirname(fullPath), { recursive: true });
	fs.writeFileSync(fullPath, text);
}

/** Remove `depth` leading tabs from every line but the first. */
function undent(code, depth) {
	return code.replace(new RegExp('\\n\\t{' + depth + '}', 'g'), '\n');
}

function unbuild() {
	console.log('unbuild:', bundleName + '.js');
	const bundle = readIfExists(bundleName + '.js');
	const [, loader, modules] = bundle.split(LOADER_MARKER);
	const files = new Map();

	if (isGun) {
		files.set(path.join(outputDir, 'polyfill/unbuild.js'), undent(loader, 1));
	}
	for (const [, code, modulePath] of modules.matchAll(MODULE_PATTERN)) {
		const file = path.join(outputDir, modulePath.endsWith('.js') ? modulePath : modulePath + '.js');
		let moduleCode = undent(code.replace(/\bUSE\(/g, 'require('), 2);
		if (!isGun) {
			// The modules land one folder below the bundle, and so do their requires of files outside it.
			const up = '../'.repeat(outputDir.split('/').length);
			moduleCode = moduleCode.replace(/\brequire\('\.\/(gun|lib\/[^']+)'\)/g, "require('" + up + "$1')");
		}
		files.set(file, ';(function(){\n' + moduleCode + '\n}());');
	}

	const changed = [...files].filter(([file, text]) => readIfExists(file) !== text);
	removeRecursive('./' + outputDir);
	files.forEach((text, file) => write(file, text));
	changed.forEach(([file]) => console.log('unbuild:', 'update', file));
}

unbuild();
