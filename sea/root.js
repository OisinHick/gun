;(function(){

// Creates the shared SEA object that every other module adds to.
// Mandatory reading: https://gun.eco/explainers/data/security.html
// Built as a polyfill/shim: most functions keep an existing SEA.* implementation.
// This is an early alpha.

// `self` covers web workers. Works in browsers, workers and Node; other environments
// such as React Native still need checking.
if (typeof self !== 'undefined') {
	module.window = self;
}
if (typeof window !== 'undefined') {
	module.window = window;
}

const scope = module.window || module;
const SEA = scope.SEA || {};

if ((SEA.window = module.window)) {
	SEA.window.SEA = SEA;
}

try {
	if (undefined + '' !== typeof MODULE) {
		MODULE.exports = SEA;
	}
} catch (error) {
	// `exports` cannot be written here; window.SEA is set.
}
module.exports = SEA;
	
}());