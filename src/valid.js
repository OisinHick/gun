;(function(){

// Valid values are a subset of JSON: null, binary, number (!Infinity), text,
// or a soul relation. Arrays need special algorithms to handle concurrency,
// so they are not supported directly. Use an extension that supports them if
// needed but research their problems first.
require('./shim');
const hasOwn = Object.prototype.hasOwnProperty;
const protoOf = Object.getPrototypeOf;
const objectPrototype = Object.prototype;
const toStringTag = typeof Symbol !== 'undefined' && Symbol.toStringTag;
// Returns the soul if value is exactly a link object {'#': soul} with no other keys, else false.
//
function link(value) {
	const soul = value['#'];
	let key;
	let prototype;
	if (typeof soul !== 'string' || !soul || !hasOwn.call(value, '#')) {
		return false;
	}
	if (
		(value._ !== undefined && hasOwn.call(value, '_')) ||
		(value['>'] !== undefined && hasOwn.call(value, '>'))
	) {
		return false;
	}
	if (
		protoOf
			? (((prototype = protoOf(value)) !== objectPrototype && prototype !== null) ||
					(toStringTag && value[toStringTag])) &&
				!Object.plain(value)
			: !Object.plain(value)
	) {
		return false;
	}
	for (key in value) {
		if (key !== '#' && hasOwn.call(value, key)) {
			return false;
		}
	}
	return soul;
}
module.exports = function (value) {
	// null means "deleted"
	return (
		value === null ||
		typeof value === 'string' ||
		typeof value === 'boolean' ||
		// Infinity would be nice to have, but JSON does not support it.
		// The self-comparison rejects NaN.
		(typeof value === 'number' && value != Infinity && value != -Infinity && value === value) ||
		(!!value && typeof value === 'object' && link(value))
	);
};
	
}());