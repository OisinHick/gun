// gun/lib/then.js — Promise wrappers for the gun chain API.
//
// Adds two methods to every gun chain, both settling on the first data
// received via gun.once():
//   .promise(cb) — resolves with {put, get, gun}, then calls cb with it
//   .then(cb)    — resolves with the received data, then calls cb (if any)
// Note: a Promise resolves with a single value, so in .then() the `key`
// argument from gun.once() is dropped — callbacks receive data only.
var Gun = (typeof window !== "undefined")? window.Gun : require('../gun');

// Returns a gun reference in a promise and then calls a callback if specified
Gun.chain.promise = function(cb) {
  var gun = this, cb = cb || function(ctx) { return ctx };
  return (new Promise(function(res, rej) {
    gun.once(function(data, key){
    	res({put: data, get: key, gun: this}); // gun reference is returned by promise
    });
  })).then(cb); //calling callback with resolved data
};

// Returns a promise that resolves with the first data received via
// gun.once() (the `key` is not carried — promises resolve with a single
// value). Chains cb via .then when given, otherwise returns the raw promise.
Gun.chain.then = function(cb) {
	var gun = this;
  var p = (new Promise((res, rej)=>{
    gun.once(function (data, key) {
      res(data, key); //call resolve when data is returned
    })
  }))
  return cb ? p.then(cb) : p;
};
