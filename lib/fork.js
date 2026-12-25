// gun/lib/fork.js: adds gun.fork(), which links GUN instances in one process by passing mesh
// messages directly, without a network. Author: github:bmatusiak
//
// Load it before creating the instances. Not loaded by lib/server.js. gun.fork() returns {link, attach, wire}:
//   fork.link()        the sending end of this instance, to give to another fork
//   fork.attach(link)  use another fork's link as a peer
//   fork.wire(options) create a new GUN instance that is linked to this one
// gun.fork(otherFork) links the two at once.
// Example: const second = gun.fork().wire(); second.get('x') then syncs with gun.
(function (Gun) {
	// In Node, gun/gun.js alone creates no mesh; without one there is nothing to link.
	Gun.on('opt', function (root) {
		this.to.next(root);
		if (!root.once) {
			root.opt.mesh = root.opt.mesh || Gun.Mesh(root);
		}
	});
	Gun.chain.fork = function (otherFork) {
		const gun = this._;
		const fork = {};
		const mesh = () => {
			if (!gun.root.opt.mesh) {
				throw new Error('Load lib/fork.js before creating the GUN instance.');
			}
			return gun.root.opt.mesh;
		};
		fork.link = function () {
			if (this._l) {
				return this._l;
			}
			this._l = {
				send: (msg) => {
					// Our own attach() put the handler on the link of the other fork. While there is
					// none, throwing makes the mesh of the other fork queue the message.
					if (!this.l || !this.l.wire.onmessage) {
						throw 'not attached';
					}
					this.l.wire.onmessage(msg);
				}
			};
			return this._l;
		};
		fork.attach = function (link) {
			if (this.l) {
				throw 'already attached';
			}
			const peer = { wire: link };
			link.onmessage = function (msg) {
				mesh().hear(msg.data || msg, peer);
			};
			mesh().hi((this.l = link && peer));
		};
		fork.wire = function (opts) {
			const forkedGun = new Gun(opts);
			forkedGun.fork(fork);
			return forkedGun;
		};
		if (otherFork) {
			fork.attach(otherFork.link());
			otherFork.attach(fork.link());
		}
		return fork;
	};
})(typeof window !== 'undefined' ? window.Gun : require('../gun'));
