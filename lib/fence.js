// gun/lib/fence.js: decides which peer URLs this server may connect to, so that a
// remote peer cannot make it call internal services (SSRF protection). Node only.
//
// Loaded by lib/server.js. Exports:
//   check(url, spec)   true when the URL is allowed
//   ip(address, spec)  true when the IP address is allowed
//   rule(spec)         compiles a spec into allow(url), with allow.ip(address)
// `spec` is rule text (or an array of lines) in the syntax of lib/ignore.js, matched against
// the host. The line `public` additionally blocks private networks and bare host names, with
// '!' lines after it as exceptions. `false` skips the rules and only requires a valid address.
//
// With GUN it reads opt.fence (false, a spec, or a function) and guards mesh.safe and
// mesh.hear.mob. GUN_FENCE=0 turns that off.
(function () {
	let defaultAllow;
	let PRIVATE_HOSTS;
	let ALWAYS_BLOCKED;
	let URLClass;
	let GUN;
	const env = require('./env');
	const is = env.is;
	const ignore = require('./ignore');
	try {
		GUN = require('../gun');
	} catch (error) {}
	URLClass =
		typeof URL === 'function'
			? URL
			: (function () {
					try {
						return require('url').URL;
					} catch (error) {}
				})();

	// Always blocked: link-local, cloud metadata, documentation and other special ranges. IPv6 is
	// written in the full eight-group form that normIp() returns.
	ALWAYS_BLOCKED = [
		'169.254.*',
		'192.0.0.*',
		'192.0.2.*',
		'198.18.*',
		'198.19.*',
		'198.51.100.*',
		'203.0.113.*',
		'metadata.google.internal',
		'metadata.goog',
		'fe8*',
		'fe9*',
		'fea*',
		'feb*',
		'fec*',
		'fed*',
		'fee*',
		'fef*',
		'0100:0000:0000:0000:*',
		'2001:0db8:*',
		'0064:ff9b:0001:*'
	].join('\n');

	// Added by the `public` keyword: loopback, private and shared networks, multicast, local names.
	PRIVATE_HOSTS = (function () {
		const list = [
			'0.*',
			'10.*',
			'127.*',
			'192.168.*',
			'localhost',
			'*.localhost',
			'*.local',
			'*.internal',
			'*.home.arpa',
			'fc*',
			'fd*',
			'ff*',
			'0000:0000:0000:0000:0000:0000:0000:0000',
			'0000:0000:0000:0000:0000:0000:0000:0001'
		];
		let i;
		for (i = 16; i <= 31; i++) {
			list.push('172.' + i + '.*');
		}
		for (i = 64; i <= 127; i++) {
			list.push('100.' + i + '.*');
		}
		for (i = 224; i <= 255; i++) {
			list.push(i + '.*');
		}
		return list.join('\n');
	})();

	// Parse an http(s)/ws(s) URL. Returns null for anything else, and for URLs that are too long,
	// contain whitespace or NUL, or carry a user name or password.
	function parseUrl(url) {
		if (typeof url !== 'string' || url.length > 2048 || /[\s\0]/.test(url) || !URLClass) {
			return null;
		}
		try {
			const parsed = new URLClass(url);
			if (
				parsed.protocol !== 'http:' &&
				parsed.protocol !== 'https:' &&
				parsed.protocol !== 'ws:' &&
				parsed.protocol !== 'wss:'
			) {
				return null;
			}
			if (parsed.username || parsed.password) {
				return null;
			}
			return parsed;
		} catch (error) {
			return null;
		}
	}
	// Strict dotted IPv4 -> [4 bytes]; null for leading zeros or out-of-range parts.
	function ipv4Bytes(text) {
		if (!/^\d+\.\d+\.\d+\.\d+$/.test(text)) {
			return null;
		}
		const parts = text.split('.');
		let i = 0;
		const bytes = [];
		for (; i < 4; i++) {
			const byte = +parts[i];
			if (byte < 0 || byte > 255 || '' + byte !== parts[i]) {
				return null;
			}
			bytes.push(byte);
		}
		return bytes;
	}
	// IPv6 text (with '::' and an optional dotted IPv4 tail) -> [8 words], or null.
	function ipv6Words(text) {
		let gapAt = text.indexOf('::');
		const words = [];
		let i;
		if (gapAt >= 0 && text.indexOf('::', gapAt + 2) >= 0) {
			return null;
		}
		const lastColon = text.lastIndexOf(':');
		if (lastColon >= 0 && text.indexOf('.', lastColon) >= 0) {
			const tail = text.slice(lastColon + 1);
			const bytes = ipv4Bytes(tail);
			if (!bytes) {
				return null;
			}
			text =
				text.slice(0, lastColon + 1) +
				((bytes[0] << 8) | bytes[1]).toString(16) +
				':' +
				((bytes[2] << 8) | bytes[3]).toString(16);
			gapAt = text.indexOf('::');
		}
		if (gapAt >= 0) {
			const left = text.slice(0, gapAt) ? text.slice(0, gapAt).split(':') : [];
			const right = text.slice(gapAt + 2) ? text.slice(gapAt + 2).split(':') : [];
			const missing = 8 - left.length - right.length;
			if (missing < 1) {
				return null;
			}
			for (i = 0; i < left.length; i++) {
				if (!/^[0-9a-f]{1,4}$/i.test(left[i])) {
					return null;
				}
				words.push(parseInt(left[i], 16));
			}
			for (i = 0; i < missing; i++) {
				words.push(0);
			}
			for (i = 0; i < right.length; i++) {
				if (!/^[0-9a-f]{1,4}$/i.test(right[i])) {
					return null;
				}
				words.push(parseInt(right[i], 16));
			}
		} else {
			const parts = text.split(':');
			if (parts.length !== 8) {
				return null;
			}
			for (i = 0; i < 8; i++) {
				if (!/^[0-9a-f]{1,4}$/i.test(parts[i])) {
					return null;
				}
				words.push(parseInt(parts[i], 16));
			}
		}
		return words.length === 8 ? words : null;
	}
	function hex4(word) {
		return ('000' + (word & 0xffff).toString(16)).slice(-4);
	}
	function dot4(high, low) {
		return ((high >> 8) & 255) + '.' + (high & 255) + '.' + ((low >> 8) & 255) + '.' + (low & 255);
	}
	// IPv6 words -> text. Addresses that embed an IPv4 address are returned as that IPv4 address,
	// so they cannot be used to slip past the IPv4 rules.
	function unmap(words) {
		const startsZero = (words[0] | words[1] | words[2] | words[3] | words[4]) === 0;
		const sixZero = startsZero && words[5] === 0;
		// ::ffff:a.b.c.d (IPv4-mapped)
		if (startsZero && words[5] === 0xffff) {
			return dot4(words[6], words[7]);
		}
		// ::a.b.c.d (IPv4-compatible), except :: and ::1
		if (sixZero && !(words[6] === 0 && (words[7] === 0 || words[7] === 1))) {
			return dot4(words[6], words[7]);
		}
		// ::ffff:0:a.b.c.d (IPv4-translated)
		if ((words[0] | words[1] | words[2] | words[3]) === 0 && words[4] === 0xffff && words[5] === 0) {
			return dot4(words[6], words[7]);
		}
		// 64:ff9b::a.b.c.d (NAT64)
		if (words[0] === 0x0064 && words[1] === 0xff9b && (words[2] | words[3] | words[4] | words[5]) === 0) {
			return dot4(words[6], words[7]);
		}
		// 2002:aabb:ccdd:: (6to4)
		if (words[0] === 0x2002) {
			return dot4(words[1], words[2]);
		}
		return (
			hex4(words[0]) +
			':' +
			hex4(words[1]) +
			':' +
			hex4(words[2]) +
			':' +
			hex4(words[3]) +
			':' +
			hex4(words[4]) +
			':' +
			hex4(words[5]) +
			':' +
			hex4(words[6]) +
			':' +
			hex4(words[7])
		);
	}
	// Normalize an IP address (brackets and %zone allowed) to the form the rules use, or null.
	function normIp(ip) {
		if (typeof ip !== 'string' || !ip || ip.length > 128) {
			return null;
		}
		let text = ip.trim();
		if (text[0] === '[' && text[text.length - 1] === ']') {
			text = text.slice(1, -1);
		}
		const zoneAt = text.indexOf('%');
		if (zoneAt >= 0) {
			text = text.slice(0, zoneAt);
		}
		const bytes = ipv4Bytes(text);
		if (bytes) {
			return bytes.join('.');
		}
		if (text.indexOf(':') >= 0) {
			const words = ipv6Words(text);
			return words ? unmap(words) : null;
		}
		return null;
	}
	// URL -> {host, bare}, or null when invalid. `bare` marks a name without a dot, such as 'router'.
	function normHost(url) {
		const parsed = parseUrl(url);
		if (!parsed) {
			return null;
		}
		let host = (parsed.hostname || '').toLowerCase();
		if (host[0] === '[' && host[host.length - 1] === ']') {
			host = host.slice(1, -1);
		}
		while (host[host.length - 1] === '.') {
			host = host.slice(0, -1);
		}
		if (!host) {
			return null;
		}
		// Looks like an IP address. The forms normIp() cannot read (hex, one integer) are refused.
		if (host.indexOf(':') >= 0 || /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$/i.test(host)) {
			host = normIp(host);
			return host ? { host: host, bare: false } : null;
		}
		return { host: host, bare: host.indexOf('.') < 0 };
	}

	// Compile a spec into allow(url), see the header.
	function compile(spec) {
		let bareRule;
		let rule;
		const text = typeof spec === 'string' ? spec : Array.isArray(spec) ? spec.join('\n') : '';
		const lines = text ? text.split('\n') : [];
		const rules = [ALWAYS_BLOCKED];
		const negations = [];
		let isPublic = false;
		let i;
		for (i = 0; i < lines.length; i++) {
			const line = lines[i].trim();
			if (!line || line[0] === '#') {
				continue;
			}
			if (line.toLowerCase() === 'public') {
				rules.push(PRIVATE_HOSTS);
				isPublic = true;
				continue;
			}
			rules.push(line);
			if (isPublic && line[0] === '!') {
				negations.push(line);
			}
		}
		rule = ignore(rules.join('\n'));
		// With `public`, bare host names are blocked unless a '!' line allows them.
		bareRule = isPublic ? ignore('*\n' + negations.join('\n')) : null;
		function allow(url) {
			const info = normHost(url);
			if (!info) {
				return false;
			}
			if (rule.item(info.host)) {
				return false;
			}
			if (bareRule && info.bare && bareRule.item(info.host)) {
				return false;
			}
			return true;
		}
		allow.ip = function (ip) {
			const address = normIp(ip);
			return !!(address && !rule.item(address));
		};
		return allow;
	}

	defaultAllow = compile();
	function check(url, spec) {
		if (spec === false) {
			return !!normHost(url);
		}
		return (typeof spec === 'string' || Array.isArray(spec) ? compile(spec) : defaultAllow)(url);
	}
	function checkIp(ip, spec) {
		if (spec === false) {
			return !!normIp(ip);
		}
		return (typeof spec === 'string' || Array.isArray(spec) ? compile(spec) : defaultAllow).ip(ip);
	}

	const fence = Object.assign(Object.create(null), { check, ip: checkIp, rule: compile });
	try {
		module.exports = fence;
	} catch (error) {}

	if (!GUN) {
		return;
	}
	// Attach the fence to each GUN instance once the other 'opt' handlers have run.
	GUN.on('opt', function (root) {
		let allow;
		this.to.next(root);
		const opt = root.opt || {};
		const userFence = is(opt, 'fence');
		if (userFence === false) {
			return;
		}
		if (env.GUN_FENCE === '0') {
			return;
		}

		if (typeof userFence === 'function') {
			opt.fence = userFence;
			allow = function (url) {
				return !userFence({ url: url });
			};
		} else {
			allow = typeof userFence === 'string' || Array.isArray(userFence) ? compile(userFence) : defaultAllow;
			opt.fence = function (peer) {
				return !peer || typeof peer.url !== 'string' || !allow(peer.url);
			};
			opt.fence.ip = allow.ip;
		}
		const mesh = opt.mesh;
		if (!mesh) {
			return;
		}
		mesh.safe = function (url) {
			return allow(url);
		};
		// Replace the handler for "too many peers, try one of these" messages with one that only
		// moves to an allowed peer.
		const originalMob = mesh.hear && mesh.hear.mob;
		if (originalMob && !originalMob._ssrfWrapped) {
			const wrapped = function (msg, peer) {
				if (!msg || !Object.plain(msg.peers)) {
					return;
				}
				const peers = Object.keys(msg.peers).filter((url) => {
					return allow(url);
				});
				const chosen = peers[(Math.random() * peers.length) >> 0];
				if (!chosen) {
					return;
				}
				mesh.bye(peer);
				mesh.hi(chosen);
			};
			wrapped._ssrfWrapped = true;
			mesh.hear.mob = wrapped;
		}
	});
})();
