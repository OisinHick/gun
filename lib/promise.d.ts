import { IGunChain2TNode } from '../types/utils.d';
import {
  GunCallbackOn,
  GunDataNode,
  GunMessagePut,
  GunOptionsOn,
  GunOptionsOnce,
  GunOptionsPut,
  IGunChain,
  GunSchema,
  GunSoul,
} from '../types/gun';

import {} from '../types/gun/IGunInstance';
declare module '../types/gun/IGunInstance' {
  export interface IGunInstance<TNode> {
    /**
     * A failed write also resolves, with `ack.err` set.
     *
     * @param value the data to save
     * @param options `put` options
     */
    promPut<V extends TNode & Record<string, GunSchema>>(
      value: V,
      options?: GunOptionsPut
    ): Promise<{
      ref: IGunChain<TNode, IGunInstance<TNode>, IGunInstance<TNode>, ''>;
      ack: GunMessagePut;
    }>;
  }
}

import {} from '../types/gun/IGunChain';
declare module '../types/gun/IGunChain' {
  export interface IGunChain<TNode, TChainParent, TGunInstance, TKey> {
    /**
     * A failed write also resolves, with `ack.err` set.
     *
     * @param value the data to save
     * @param options `put` options
     */
    promPut<
      V extends
        | (TNode extends object ? Partial<TNode> : TNode)
        | GunSoul<TNode>
        | IGunChain<TNode, any, any, any>
        | IGunChain<NonNullable<TNode>, any, any, any>
    >(
      value: V,
      options?: GunOptionsPut
    ): Promise<{
      ref: IGunChain<TNode, TChainParent, TGunInstance, TKey>;
      ack: GunMessagePut;
    }>;

    /**
     * A failed write also resolves, with `ack.err` set.
     *
     * @param value the data to save
     * @param options `put` options
     */
    promSet<
      V extends Partial<N> | GunSoul<N> | IGunChain<N, any, any, any>,
      K extends keyof TNode & string,
      N extends TNode[K] & Record<string, GunSchema>
    >(
      value: V,
      options?: GunOptionsPut
    ): Promise<{
      ref: V extends GunSchema
        ? IGunChain<
            N,
            IGunChain<TNode, TChainParent, TGunInstance, TKey>,
            TGunInstance,
            K
          >
        : IGunChain<
            IGunChain2TNode<V>,
            IGunChain<TNode, TChainParent, TGunInstance, TKey>,
            TGunInstance,
            K
          >;
      ack: GunMessagePut;
    }>;

    /**
     * @param callback function to be called upon changes to data
     * @param options `on` options
     * @returns the data that arrives first
     */
    promOn<V extends TNode>(
      callback: GunCallbackOn<V, TKey>,
      options?: GunOptionsOn
    ): Promise<GunDataNode<V>>;

    /**
     * @param limit only after `map()`: how many milliseconds to collect items, default 100
     * @param options `once` options
     * @returns `{ref, data, key}`; after `map()` a list of them, one for each item
     */
    promOnce(
      limit?: number,
      options?: GunOptionsOnce
    ): Promise<{
      ref: IGunChain<TNode, TChainParent, TGunInstance, TKey>;
      data: GunDataNode<TNode>;
      key: keyof IGunChain2TNode<TChainParent> & string;
    }>;
  }
}
