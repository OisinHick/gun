;(function(){

let STATES_PER_MS;
let statesThisMs;
let last;
require('./shim');
// State() returns a monotonic state number: the current ms time (+ State.drift), plus a small
// fractional counter (N/999) when called repeatedly within the same ms, so it never repeats.
// State.is(node, key) reads a field's state from node._['>'] (-Infinity if missing).
// State.ify(node, key, state, val, soul) writes the value and its state (and soul) onto a node.
function State() {
	const now = Date.now();
	if (last < now) {
		statesThisMs = 0;
		last = now + State.drift;
		return last;
	}
	last = now + (statesThisMs += 1) / STATES_PER_MS + State.drift;
	return last;
}
State.drift = 0;
// WARNING! On machines much faster than those of 2016, raise STATES_PER_MS by orders of magnitude so
// that processing never outpaces the decimal resolution. (Larger numbers reduce state accuracy.)
const NEVER = -Infinity;
statesThisMs = 0;
STATES_PER_MS = 999;
last = NEVER;
const hasOwn = Object.prototype.hasOwnProperty;
const PROTO_KEY = '__proto__';
const isDescriptorFlag = true;
// Plain assignment, except that '__proto__' becomes an ordinary own property instead of changing the prototype.
function setSafely(object, key, value) {
	if (PROTO_KEY === key) {
		Object.defineProperty(object, key, {
			value: value,
			writable: isDescriptorFlag,
			enumerable: isDescriptorFlag,
			configurable: isDescriptorFlag
		});
	} else {
		object[key] = value;
	}
}
State.is = function (node, key, fallbackStates) {
	const states = (key && node && node._ && node._['>']) || fallbackStates;
	let state;
	if (!states) {
		return;
	}
	return isFiniteNumber((state = states[key])) && hasOwn.call(states, key) ? state : NEVER;
};
State.ify = function (node, key, state, value, soul) {
	node = node || {};
	const meta = node._ && hasOwn.call(node, '_') ? node._ : (node._ = {});
	if (soul) {
		meta['#'] = soul;
	}
	const states = meta['>'] && hasOwn.call(meta, '>') ? meta['>'] : (meta['>'] = {});
	if (key !== undefined && key !== '_') {
		if (PROTO_KEY === key) {
			if (isFiniteNumber(state)) {
				setSafely(states, key, state);
			}
			if (value !== undefined) {
				setSafely(node, key, value);
			}
		} else {
			if (isFiniteNumber(state)) {
				states[key] = state;
			}
			if (value !== undefined) {
				node[key] = value;
			}
		}
	}
	return node;
};
function isFiniteNumber(value) {
	return typeof value === 'number' && value - value === 0;
}
module.exports = State;
	
}());