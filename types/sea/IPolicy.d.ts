import { LEX } from '..';

export interface IPolicy extends LEX {
  /** Path */
  '#'?: string | LEX;
  /** Key */
  '.'?: string | LEX;
  /**
   * Either Path string or Key string must
   * contain Certificate's Pub string
   */
  '+'?: '*';
}
