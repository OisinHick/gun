// gun/lib/bundled.cjs: whether `require` finds the modules of Node here. It does not in a bundle in ES module
// format, where esbuild leaves no `require`. Used by lib/esm.mjs.
let works = true;
try {
	require('fs');
} catch (error) {
	works = false;
}
module.exports = works;
