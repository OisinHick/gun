// gun/lib/path.js — Dotted-path navigation shorthand.
//
// gun.path('a.b.c') === gun.get('a').get('b').get('c').
// Accepts a string (split on `separator`, default '.'), an array of keys, or a
// single key (string or number). Falsy non-zero input returns this chain.
var Gun = typeof window !== 'undefined' ? window.Gun : require('../gun');

Gun.chain.path = function (field, separator) {
	const back = this;
	let gun = back;
	if (typeof field === 'string') {
		const keys = field.split(separator || '.');
		if (keys.length === 1) {
			gun = back.get(field);
			return gun;
		}
		field = keys;
	}
	if (field instanceof Array) {
		if (field.length > 1) {
			gun = back;
			let i = 0;
			const length = field.length;
			for (i; i < length; i++) {
				gun = gun.get(field[i]);
			}
		} else {
			gun = back.get(field[0]);
		}
		return gun;
	}
	if (!field && field != 0) {
		return back;
	}
	gun = back.get('' + field);
	return gun;
};
