import type { IfNoDeepValue, IfTuple } from 'ts-gems';

export type URLSearchParamsInit =
  string[][] | Record<string, string> | string | URLSearchParams;

/**
 * Adds `null` to the optional properties of `T`, in nested objects and array
 * items too. Required properties are left as they are. Generated clients use
 * it for a response declared with `allowNullOptionals`.
 *
 * @example
 * ```ts
 * type Place = NullableOptionals<{ name: string; region?: string }>;
 * // { name: string; region?: string | null }
 * ```
 */
export type NullableOptionals<T> = {
  [K in keyof T]: {} extends Pick<T, K>
    ? NullableOptionalsValue<T[K]> | null
    : NullableOptionalsValue<T[K]>;
};

type NullableOptionalsValue<V> =
  IfTuple<V> extends true
    ? V
    : V extends (infer U)[]
      ? NullableOptionalsValue<U>[]
      : V extends readonly (infer U)[]
        ? readonly NullableOptionalsValue<U>[]
        : IfNoDeepValue<V> extends true
          ? V
          : V extends object
            ? NullableOptionals<V>
            : V;
