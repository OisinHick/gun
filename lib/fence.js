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

	// Rules for IP addresses are kept apart from rules for host names, so that 'fd*' or '10.*' does not
	// block a name such as fda.gov or 10.example.com.
	// Always blocked: link-local, cloud metadata, documentation and other special ranges. IPv6 is
	// written in the full eight-group form that normIp() returns.
	const BLOCKED_NAMES = ['metadata.google.internal', 'metadata.goog'];
	const BLOCKED_IPS = [
		'169.254.*',
		'192.0.0.*',
		'192.0.2.*',
		'198.18.*',
		'198.19.*',
		'198.51.100.*',
		'203.0.113.*',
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
	];

	// Added by the `public` keyword: loopback, private and shared networks, multicast, local names.
	const PRIVATE_NAMES = ['localhost', '*.localhost', '*.local', '*.internal', '*.home.arpa'];
	const PRIVATE_IPS = (function () {
		const list = [
			'0.*',
			'10.*',
			'127.*',
			'192.168.*',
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
		return list;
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
	// URL -> {host, bare, isIp}, or null when invalid. `bare` marks a name without a dot, such as 'router'.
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
			return host ? { host, bare: false, isIp: true } : null;
		}
		return { host, bare: host.indexOf('.') < 0, isIp: false };
	}

	// Compile a spec into allow(url), see the header.
	function compile(spec) {
		const text = typeof spec === 'string' ? spec : Array.isArray(spec) ? spec.join('\n') : '';
		const names = BLOCKED_NAMES.slice();
		const ips = BLOCKED_IPS.slice();
		const negations = [];
		let isPublic = false;
		for (const rawLine of text.split('\n')) {
			const line = rawLine.trim();
			if (!line || line[0] === '#') {
				continue;
			}
			if (line.toLowerCase() === 'public') {
				names.push(...PRIVATE_NAMES);
				ips.push(...PRIVATE_IPS);
				isPublic = true;
				continue;
			}
			names.push(line);
			ips.push(line);
			if (isPublic && line[0] === '!') {
				negations.push(line);
			}
		}
		const nameRule = ignore(names.join('\n'));
		const ipRule = ignore(ips.join('\n'));
		// With `public`, bare host names are blocked unless a '!' line allows them.
		const bareRule = isPublic ? ignore('*\n' + negations.join('\n')) : null;
		function allow(url) {
			const info = normHost(url);
			if (!info) {
				return false;
			}
			if ((info.isIp ? ipRule : nameRule).item(info.host)) {
				return false;
			}
			return !(bareRule && info.bare && bareRule.item(info.host));
		}
		allow.ip = function (ip) {
			const address = normIp(ip);
			return !!(address && !ipRule.item(address));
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
		// The handler for "too many peers, try one of these" messages only gets to see the allowed peers.
		// What it does with them is its own business (see mesh.hear.mob in gun.js, and lib/axe.js).
		const originalMob = mesh.hear && mesh.hear.mob;
		if (originalMob && !originalMob._ssrfWrapped) {
			const wrapped = function (msg, peer) {
				if (!msg || !Object.plain(msg.peers)) {
					return;
				}
				const peers = Object.create(null);
				Object.keys(msg.peers).forEach((url) => {
					if (allow(url)) {
						peers[url] = msg.peers[url];
					}
				});
				return originalMob.call(this, Object.assign({}, msg, { peers }), peer);
			};
			wrapped._ssrfWrapped = true;
			mesh.hear.mob = wrapped;
		}
	});
})();
