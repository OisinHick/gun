;(function(){

// Provides global btoa/atob (and Buffer, if missing) where the platform has none.
if (undefined + '' === typeof btoa) {
	if (undefined + '' === typeof Buffer) {
		try {
			global.Buffer = require('buffer', 1).Buffer;
		} catch (error) {
			console.log('Please `npm install buffer` or add it to your package.json !');
		}
	}
	global.btoa = function (data) {
		return Buffer.from(data, 'binary').toString('base64');
	};
	global.atob = function (data) {
		return Buffer.from(data, 'base64').toString('binary');
	};
}
	
}());