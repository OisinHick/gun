
// Minimal module loader for this bundle. Three call shapes:
//   USE(function (module) {...})(USE, './name')  define a bundled module
//   USE('./name')                                get a bundled module's exports
//   USE('name', 1)                               require() a real Node module
function USE(pathOrFactory, isExternal) {
	return isExternal
		? require(pathOrFactory)
		: pathOrFactory.slice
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
