// Metro refuses to bundle a require() of a Node module, also where the code would never run it.
// The storage files of GUN (gun/lib/radisk) have such calls for files on disk: make those modules empty.
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const EMPTY = ['fs', 'path', './rfsmix'];

module.exports = mergeConfig(getDefaultConfig(__dirname), {
	resolver: {
		resolveRequest(context, name, platform) {
			if (EMPTY.includes(name)) {
				return { type: 'empty' };
			}
			return context.resolveRequest(context, name, platform);
		}
	}
});
