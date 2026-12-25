;(function(){

let random;
let hasOwn;
const onto = require('./onto');
// ask(callback, options): register callback under a message id (options["#"] or random); returns the id.
// If no reply arrives within opt.lack (9s) it is called with {err: "Error: No ACK yet.", lack: true}.
// ask(id, reply): dispatch a reply to the waiting cb; returns true if someone was waiting.
module.exports = function Ask() {
	const pending = { on: onto, tag: Object.create(null) };
	return function ask(callbackOrId, contextOrReply) {
		let listener;
		let id;
		if (!(typeof callbackOrId === 'function')) {
			if (!callbackOrId) {
				return;
			}
			id =
				typeof callbackOrId === 'string'
					? callbackOrId
					: typeof callbackOrId === 'object' &&
						typeof callbackOrId['#'] === 'string' &&
						hasOwn.call(callbackOrId, '#') &&
						callbackOrId['#'];
			if (!id) {
				return;
			}
			listener = pending.tag[id];
			if (!listener) {
				return;
			}
			if (contextOrReply) {
				listener = pending.on(id, contextOrReply);
				clearTimeout(listener.err);
				if (pending.tag[id]) {
					listener.err = setTimeout(
						() => {
							listener.off();
						},
						(this && this.opt && this.opt.lack) || 9000
					);
				}
			}
			return true;
		}
		id =
			(contextOrReply &&
				typeof contextOrReply['#'] === 'string' &&
				contextOrReply['#'] &&
				hasOwn.call(contextOrReply, '#') &&
				contextOrReply['#']) ||
			random(9);
		if (!callbackOrId) {
			return id;
		}
		const waiting = pending.on(id, callbackOrId, contextOrReply);
		waiting.err =
			waiting.err ||
			setTimeout(
				() => {
					const callback = waiting.next;
					if (waiting.off()) {
						return;
					}
					callback.call(waiting, { err: 'Error: No ACK yet.', lack: true });
				},
				(this && this.opt && this.opt.lack) || 9000
			);
		return id;
	};
};
hasOwn = Object.prototype.hasOwnProperty;
random =
	String.random ||
	function () {
		return Math.random().toString(36).slice(2);
	};
	
}());