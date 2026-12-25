import Gun from '../..';

//Documentation should work

const gun = new Gun();
gun.on('auth', (_data) => {});

gun.user().auth('a', 'b');
async () => gun.user().auth(await Gun.SEA.pair());
gun.user().auth('a', 'b', (ack) => ('sea' in ack ? ack.sea.pub : ack.err), { retries: 0 });
gun.user().create('a', 'b');
gun.user().alive().then((context: { sea: { pub: string } }) => context.sea.pub);
