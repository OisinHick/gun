// lib/afore.js — adds an event listener that runs before all others of an event:
//
//   afore(gun._.on('in'), function (msg) { this.to.next(msg); });
//
// Returns the listener.
function afore(tag, listener) {
	if (!tag) {
		return;
	}
	tag = tag.the; // the root of the linked list
	const first = tag.to;
	listener = first.on.on(tag.tag, listener); // adds it at the end
	listener.to = first || listener.to;
	listener.back.to = listener.to;
	tag.last = listener.back;
	listener.back = tag;
	tag.to = listener;
	return listener;
}

if (typeof module !== 'undefined') {
	module.exports = afore;
}
