// gun/lib/esm.mjs: loaded before gun by index.mjs and sea.mjs. A bundle in ES module format for Node has no
// `require` and no `__dirname`, but gun and `ws` load the modules of Node with the first, and gun looks for its
// files with the second. This adds them, only when they are missing.
import { createRequire } from 'module';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import works from './bundled.cjs';

function define(name, value) {
	Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

if (!works) {
	const file = fileURLToPath(import.meta.url);
	define('require', createRequire(file));
	if (typeof __dirname === 'undefined') {
		define('__filename', file);
		define('__dirname', dirname(file));
	}
}
