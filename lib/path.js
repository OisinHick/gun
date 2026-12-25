// gun/lib/path.js — Dotted-path navigation shorthand.
//
// gun.path('a.b.c') === gun.get('a').get('b').get('c').
// Accepts a string (split on `separator`, default '.'), an array of keys, or a
// single key (string or number). Falsy non-zero input returns this chain.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

Gun.chain.path = function (field, separator) {
	let gun = this;
	if (typeof field === 'string') {
		field = field.split(separator || '.');
	}
	if (field instanceof Array) {
		field.forEach((key) => {
			gun = gun.get(key);
		});
		return gun;
	}
	if (!field && field != 0) {
		return gun;
	}
	return gun.get('' + field);
};
