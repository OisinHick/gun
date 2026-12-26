
// Minimal module loader for this bundle. Two call shapes:
//   USE(function (module) {...})(USE, './name')  define a bundled module
//   USE('./name')                                get a bundled module's exports
function USE(pathOrFactory) {
	return pathOrFactory.slice
		? USE[moduleName(pathOrFactory)]
		: function (registeredModule, path) {
				pathOrFactory((registeredModule = { exports: {} }));
				USE[moduleName(path)] = registeredModule.exports;
			};
	function moduleName(modulePath) {
		return modulePath.split('/').slice(-1).toString().replace('.js', '');
	}
}
if (typeof module !== 'undefined') {
	moduleRef = module;
}
