export type GunCallbackUserCreate = (
  ack: { ok: 0; pub: string; err?: undefined } | { err: string }
) => void;
