// gun/lib/later.js — Delayed subscription open.
//
// gun.get('chat').later(cb, 5) waits 5 seconds, then opens the subscription
// and hands `cb` the data. Returns the same gun chain for chaining.
// Loads the `open` plugin first if it isn't already present.
var Gun = Gun || require('../gun');
Gun.chain.open || require('./open');

Gun.chain.later = function(cb, age){
	var gun = this;
	age = age * 1000; // convert to milliseconds.
	setTimeout(function(){
		gun.open(cb, {off: true});
	}, age);
	return gun;
}