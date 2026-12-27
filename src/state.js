;(function(){

let STATES_PER_MS;
let last; // without the drift
require('./shim');
// State() returns a rising state number: the current ms time (+ State.drift), plus a small
// fractional counter (N/999) when called repeatedly within the same ms, so it does not repeat
// Clocks are corrected all the time, also backwards. The state goes on rising then, or the next write would
// look older than the one before and be lost. Only when the clock is set back far does the state follow it,
// because other peers put off writes from the future.
const STEP_BACK_MAX = 5000;
// State.is(node, key) reads a field's state from node._['>'] (-Infinity if missing).
// State.ify(node, key, state, val, soul) writes the value and its state (and soul) onto a node.
function State() {
	const now = Date.now();
	if (last < now || last - now > STEP_BACK_MAX) {
		last = now;
	} else {
		last += 1 / STATES_PER_MS;
	}
	return last + State.drift;
}
State.drift = 0;
// WARNING! On machines much faster than those of 2016, raise STATES_PER_MS by orders of magnitude so
// that processing never outpaces the decimal resolution. (Larger numbers reduce state accuracy.)
const NEVER = -Infinity;
STATES_PER_MS = 999;
last = NEVER;
const hasOwn = Object.prototype.hasOwnProperty;
const PROTO_KEY = '__proto__';
// Plain assignment, except that '__proto__' becomes an ordinary own property instead of changing the prototype.
function setSafely(object, key, value) {
	if (PROTO_KEY === key) {
		Object.defineProperty(object, key, {
			value: value,
			writable: true,
			enumerable: true,
			configurable: true
		});
	} else {
		object[key] = value;
	}
}
State.is = function (node, key, fallbackStates) {
	const states = (key && node && node._ && node._['>']) || fallbackStates;
	if (!states) {
		return;
	}
	const state = states[key];
	return isFiniteNumber(state) && hasOwn.call(states, key) ? state : NEVER;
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