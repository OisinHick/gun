;(function(){

// Valid values are a subset of JSON: null, binary, number (!Infinity), text,
// or a soul relation. Arrays need special algorithms to handle concurrency,
// so they are not supported directly. Use an extension that supports them if
// needed but research their problems first.
require('./shim');
const hasOwn = Object.prototype.hasOwnProperty;
const objectPrototype = Object.prototype;
const toStringTag = typeof Symbol !== 'undefined' && Symbol.toStringTag;
// Returns the soul if value is exactly a link object {'#': soul} with no other keys, else false.
function link(value) {
	const soul = value['#'];
	if (typeof soul !== 'string' || !soul || !hasOwn.call(value, '#')) {
		return false;
	}
	if (
		(value._ !== undefined && hasOwn.call(value, '_')) ||
		(value['>'] !== undefined && hasOwn.call(value, '>'))
	) {
		return false;
	}
	// Object.plain() is slow, so only ask it about unusual objects.
	const prototype = Object.getPrototypeOf(value);
	const isUnusual =
		(prototype !== objectPrototype && prototype !== null) || (toStringTag && value[toStringTag]);
	if (isUnusual && !Object.plain(value)) {
		return false;
	}
	for (const key in value) {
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
		(typeof value === 'number' && isFinite(value)) ||
		(!!value && typeof value === 'object' && link(value))
	);
};
	
}());