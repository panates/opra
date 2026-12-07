import type { DTO, IfNoDeepValue } from 'ts-gems';

/**
 * Represents a MongoDB-specific Data Transfer Object for patch operations.
 * It extends the standard patch DTO with MongoDB-specific operators like `_$push` and
 * `_$pull`.
 *
 * @remarks
 * - Only the fields present in the patch change.
 * - `null` removes a field.
 * - A nested object is partial: only its fields present in the patch change.
 * - An array holds partial elements.
 * - `_$push` and `_$pull` can be used at any level.
 *
 * @example
 * ```ts
 * interface Customer {
 *   _id: string;
 *   name: string;
 *   notes?: string;
 *   address?: { city?: string; street?: string };
 *   tags?: string[];
 * }
 *
 * const patch: MongoPatchDTO<Customer> = {
 *   name: 'John', // sets name
 *   notes: null, // removes notes
 *   address: { city: 'Rome' }, // sets address.city, keeps address.street
 *   _$push: { tags: ['vip'] }, // adds 'vip' to tags
 *   _$pull: { tags: ['new'] }, // removes 'new' from tags
 * };
 * ```
 */
export type MongoPatchDTO<T> = _MongoPatchDTO<DTO<T>> & PatchOperators<T>;

/**
 * Internal type for recursive MongoDB patch DTO.
 */
type _MongoPatchDTO<T> = {
  [K in keyof T]?: Exclude<
    // Deep process arrays
    T[K],
    undefined
  > extends (infer U)[]
    ? _MongoPatchDTO<U>[] | null
    : // Do not deep process No-Deep values
      IfNoDeepValue<NonNullable<T[K]>> extends true
      ? T[K] | null
      : // Deep process objects
        (_MongoPatchDTO<NonNullable<T[K]>> & PatchOperators<T>) | null;
};

/**
 * Utility type to pick all array properties from T.
 */
type PickArrays<T> = {
  [K in keyof T as NonNullable<T[K]> extends any[] ? K : never]: T[K];
};

/**
 * MongoDB-specific patch operators.
 */
type PatchOperators<T> = {
  /**
   * Elements to add to array fields, mapped to MongoDB `$push`. The key is the array
   * field and the value the element or elements to add.
   */
  _$push?: PickArrays<Partial<T>>;
  /**
   * Elements to remove from array fields by value, mapped to MongoDB `$pull`. The key is
   * the array field and the value the list of values to remove. Elements of nested
   * entities are matched by their key value.
   */
  _$pull?: {
    [K in keyof PickArrays<T>]?: (string | number | boolean)[];
  };
};
