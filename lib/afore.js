// lib/afore.js — adds an event listener that runs before all others of an event:
//
//   afore(gun._.on('in'), function (msg) { this.to.next(msg); });
//
// Returns the listener, or undefined if nothing listens to the event yet: use on() then.
function afore(tag, listener) {
	if (!tag) {
		return;
	}
	tag = tag.the; // the root of the linked list
	const first = tag.to;
	// Add it at the end, and then move it to the start.
	listener = first.on.on(tag.tag, listener);
	const last = listener.back;
	last.to = listener.to; // what marks the end of the list
	tag.last = last;
	listener.back = tag;
	tag.to = listener;
	listener.to = first;
	first.back = listener;
	return listener;
}

if (typeof module !== 'undefined') {
	module.exports = afore;
}
