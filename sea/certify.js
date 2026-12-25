;(function(){

const SEA = require('./root');
// SEA.certify(certificants, policy, authority, callback, opt): signs a certificate that
// lets other people write to paths in the authority's own graph. (Community contribution.)
// - certificants: '*' (everyone), a pub, an object with `pub`, or an array of those.
// - policy: what they may write: a path ('inbox'), a RAD/LEX object ({'*': 'inbox'}) or an
//   array of them. A LEX with '+' containing '*' forces the path or key to contain the
//   certificant's pub. Checked against the soul path and key in the firewall (./index).
//   Use {read, write} to give both kinds.
// - authority: the key pair of the graph owner.
// - opt.expiry: timestamp after which writes are refused.
//   opt.block (or blacklist, ban): soul or path listing blocked certificants.
//   opt.raw: return the {m, s} object instead of 'SEA{...}' text.
// A certificate says nothing about who issued it until it is used in that graph.
SEA.certify =
	SEA.certify ||
	(async (certificants, policy = {}, authority, callback, opt = {}) => {
		try {
			console.log(
				'SEA.certify() is an early experimental community supported method that may change API behavior without warning in any future version.'
			);

			// Normalize to '*', one pub, an array of pubs, or null/undefined if none is usable.
			certificants = (() => {
				const data = [];
				if (certificants) {
					if (
						(typeof certificants === 'string' || Array.isArray(certificants)) &&
						certificants.indexOf('*') > -1
					) {
						return '*';
					}
					if (typeof certificants === 'string') {
						return certificants;
					}
					if (Array.isArray(certificants)) {
						if (certificants.length === 1 && certificants[0]) {
							return typeof certificants[0] === 'object'
								? certificants[0].pub
								: typeof certificants[0] === 'string'
									? certificants[0]
									: null;
						}
						certificants.map((certificant) => {
							if (typeof certificant === 'string') {
								data.push(certificant);
							} else if (typeof certificant === 'object' && certificant.pub) {
								data.push(certificant.pub);
							}
						});
					}

					if (typeof certificants === 'object' && certificants.pub) {
						return certificants.pub;
					}
					return data.length > 0 ? data : null;
				}
			})();

			if (!certificants) {
				return console.log('No certificant found.');
			}

			const expiry =
				opt.expiry && (typeof opt.expiry === 'number' || typeof opt.expiry === 'string')
					? parseFloat(opt.expiry)
					: null;
			const readPolicy = (policy || {}).read || null;
			const writePolicy =
				(policy || {}).write ||
				(typeof policy === 'string' ||
				Array.isArray(policy) ||
				policy['+'] ||
				policy['#'] ||
				policy['.'] ||
				policy['='] ||
				policy['*'] ||
				policy['>'] ||
				policy['<']
					? policy
					: null);
			// `block` was formerly named `blacklist`; all three names are accepted.
			const block = (opt || {}).block || (opt || {}).blacklist || (opt || {}).ban || {};
			const readBlock =
				block.read && (typeof block.read === 'string' || (block.read || {})['#']) ? block.read : null;
			const writeBlock =
				typeof block === 'string'
					? block
					: block.write && (typeof block.write === 'string' || block.write['#'])
						? block.write
						: null;

			if (!readPolicy && !writePolicy) {
				return console.log('No policy found.');
			}

			// The firewall rejects certificates with any other key (see isCertShape).
			const data = JSON.stringify({
				c: certificants,
				...(expiry ? { e: expiry } : {}), // expiry
				...(readPolicy ? { r: readPolicy } : {}), // read permission
				...(writePolicy ? { w: writePolicy } : {}), // write permission
				...(readBlock ? { rb: readBlock } : {}), // read block
				...(writeBlock ? { wb: writeBlock } : {}) // write block
			});

			const certificate = await SEA.sign(data, authority, null, { raw: 1 });

			let result = certificate;
			if (!opt.raw) {
				result = 'SEA' + JSON.stringify(result);
			}
			if (callback) {
				try {
					callback(result);
				} catch (error) {
					console.log(error);
				}
			}
			return result;
		} catch (error) {
			SEA.err = error;
			if (SEA.throw) {
				throw error;
			}
			if (callback) {
				callback();
			}
		}
	});

module.exports = SEA.certify;
	
}());