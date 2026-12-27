export type GunCallbackUserCreate = (
  ack: { ok: 0; pub: string; err?: undefined } | { err: string; /** another create() or auth() is still busy */ wait?: true }
) => void;
