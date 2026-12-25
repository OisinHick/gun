;(function(){

const Gun = require('./root');
// Nodes/links are linked as {soul: {"#": soul}}; plain objects are first put under a new uuid
// soul and then linked; gun chains are linked by their resolved soul. Returns the item chain.
Gun.chain.set = function (item, callback, options) {
	const gun = this;
	const root = gun.back(-1);
	callback = callback || function () {};
	options = Object.assign({}, options);
	options.item = options.item || item;
	// An existing node: store a link to it.
	let soul = ((item || '')._ || '')['#'];
	if (soul) {
		item = {};
		item['#'] = soul;
	}
	let link = Gun.valid(item);
	if (typeof link === 'string') {
		return gun.get((soul = link)).put(item, callback, options);
	}
	if (!Gun.is(item)) {
		if (Object.plain(item)) {
			item = root.get((soul = gun.back('opt.uuid')())).put(item);
		}
		return gun.get(soul || root.back('opt.uuid')(7)).put(item, callback, options);
	}
	gun.put(
		(putLink) => {
			item.get((itemSoul, unusedContext, msg) => {
				// A chain that holds a plain value has no soul.
				if (typeof itemSoul !== 'string') {
					const found = msg.put && msg.put[':'] !== undefined ? msg.put[':'] : msg.put;
					callback.call(gun, { err: Gun.log('Only a node can be linked! Not "' + found + '"!') });
					return;
				}
				link = {};
				link[itemSoul] = { '#': itemSoul };
				putLink(link);
			}, true);
		},
		callback,
		options
	);
	return item;
};
	
}());