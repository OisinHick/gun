;(function(){

const SEA = require('./root');
// '*', one pub, an array of pubs, or null if none is usable.
function normalizeCertificants(certificants) {
	const list = Array.isArray(certificants) ? certificants : [certificants];
	if (list.indexOf('*') > -1) {
		return '*';
	}
	const pubs = list
		.map((certificant) => (typeof certificant === 'string' ? certificant : (certificant || '').pub))
		.filter((pub) => pub);
	return pubs.length > 1 ? pubs : pubs[0] || null;
}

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

			opt = opt || {};
			certificants = normalizeCertificants(certificants);
			if (!certificants) {
				throw 'No certificant found.';
			}

			// Never ignore an expiry that cannot be used: the certificate would be valid forever.
			const expiry = opt.expiry ? parseFloat(opt.expiry) : null;
			if (expiry !== null && (!isFinite(expiry) || typeof opt.expiry === 'object')) {
				throw 'Invalid expiry, use a timestamp in milliseconds.';
			}
			const readPolicy = (policy || {}).read || null;
			const writePolicy =
				(policy || {}).write ||
				(!policy ||
				typeof policy === 'string' ||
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
			const block = opt.block || opt.blacklist || opt.ban || {};
			const readBlock =
				block.read && (typeof block.read === 'string' || (block.read || {})['#']) ? block.read : null;
			const writeBlock =
				typeof block === 'string'
					? block
					: block.write && (typeof block.write === 'string' || block.write['#'])
						? block.write
						: null;

			if (!readPolicy && !writePolicy) {
				throw 'No policy found.';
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

			if (!certificate) {
				throw SEA.err || 'Certificate could not be signed.';
			}
			const result = opt.raw ? certificate : 'SEA' + JSON.stringify(certificate);
			if (callback) {
				try {
					callback(result);
				} catch (error) {
					console.log(error);
				}
			}
			return result;
		} catch (error) {
			console.log(error);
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