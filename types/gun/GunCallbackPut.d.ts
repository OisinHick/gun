export type GunMessagePut =
  | {
      /** if there was an error during save */
      err: string;
    }
  | {
      /** if there was a success message (none is required though) */
      ok: number | { '': 1 };
      err?: undefined;
    };

export type GunCallbackPut = (ack: GunMessagePut) => void;
