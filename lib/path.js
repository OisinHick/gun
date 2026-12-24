// gun/lib/path.js — Dotted-path navigation shorthand.
//
// gun.path('a.b.c') === gun.get('a').get('b').get('c').
// Accepts a string (split on `opt`, default '.'), an array of keys, or a
// single key (string or number). Falsy non-zero input returns this chain.
var Gun = (typeof window !== "undefined")? window.Gun : require('../gun');

Gun.chain.path = function(field, opt){
	var back = this, gun = back, tmp;
	if(typeof field === 'string'){
		tmp = field.split(opt || '.');
		if(1 === tmp.length){
			gun = back.get(field);
			return gun;
		}
		field = tmp;
	}
	if(field instanceof Array){
		if(field.length > 1){
			gun = back;
			var i = 0, l = field.length;
			for(i; i < l; i++){
				gun = gun.get(field[i]);
			}
		} else {
			gun = back.get(field[0]);
		}
		return gun;
	}
	if(!field && 0 != field){
		return back;
	}
	gun = back.get(''+field);
	return gun;
}