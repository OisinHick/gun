export type OptionsUserAuth = {
  /** new password: changes the password after login */
  change?: string;
  /** how many times to look up the alias again before giving up, default 9 */
  retries?: number;
};
