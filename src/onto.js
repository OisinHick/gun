;(function(){

if (!Object.create) {
	Object.create = function () {
		return {};
	};
}
// onto(tag, fn, as): append listener fn to the linked list for `tag`; returns a handle with .off().
// onto(tag, data): fire `tag` with data. Only the FIRST listener is called; each listener
// must call this.to.next(data) to pass it to the next one (middleware style).
// Inside a listener, `this` is the handle: this.as = context, this.off() unsubscribes.
module.exports = function onto(tag, listenerOrData, context) {
	if (!tag) {
		return { to: onto };
	}
	const isListener = typeof listenerOrData === 'function';
	tag =
		(this.tag || (this.tag = Object.create(null)))[tag] ||
		(isListener &&
			(this.tag[tag] = {
				tag,
				to: (onto._ = {
					next: function (data) {
						const nextListener = this.to;
						if (nextListener) {
							nextListener.next(data);
						}
					}
				})
			}));
	if (isListener) {
		const listener = {
			off:
				onto.off ||
				(onto.off = function () {
					if (this.next === onto._.next) {
						return true;
					}
					if (this === this.the.last) {
						this.the.last = this.back;
					}
					this.to.back = this.back;
					this.next = onto._.next;
					this.back.to = this.to;
					if (this.the.last === this.the) {
						delete this.on.tag[this.the.tag];
					}
				}),
			to: onto._,
			next: listenerOrData,
			the: tag,
			on: this,
			as: context
		};
		(listener.back = tag.last || tag).to = listener;
		return (tag.last = listener);
	}
	tag = tag.to;
	if (tag && listenerOrData !== undefined) {
		tag.next(listenerOrData);
	}
	return tag;
};
	
}());