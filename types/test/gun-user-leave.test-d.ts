import Gun from '../..';

//Documentation should work

const gun = new Gun();

gun.user().leave();
gun.user().leave(null, (ack) => ack.ok.toFixed());
gun.user().leave((ack) => ack.ok.toFixed());
