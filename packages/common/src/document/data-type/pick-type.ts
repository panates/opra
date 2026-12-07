import type { Class, Type } from 'ts-gems';
import type { DataType } from './data-type.js';
import { createMappedClass } from './utils/create-mapped-class.js';

/**
 * Creates a class that has only the given fields of `baseType`.
 *
 * @remarks
 * The result is a new class: it inherits the property initializers and
 * prototype methods of `baseType` and can be decorated, extended or used as
 * a field, body or response type. It becomes a `MappedType` when the
 * document is built. Give `options.name` to register it under a name.
 *
 * @param baseType - The complex, mapped or mixin type class.
 * @param keys - The fields to keep.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 * @throws `TypeError` if `baseType` is not a complex, mapped or mixin type.
 *
 * @example
 * ```ts
 * @ComplexType()
 * class CustomerSummary extends PickType(Customer, ['_id', 'name']) {}
 * ```
 */
export function PickType<
  Args extends any[],
  Instance,
  Static,
  K extends keyof Instance,
>(
  baseType: Class<Args, Instance, Static>,
  keys: readonly K[],
  options?: DataType.Options,
): Class<Args, Pick<Instance, K>> &
  Omit<Pick<Static, keyof typeof baseType>, 'prototype' | 'constructor'>;
/**
 * Creates a class that has only the given fields of `baseType`.
 *
 * @param baseType - The type class or the name of a registered type.
 * @param keys - The fields to keep.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 */
export function PickType(
  baseType: string | Type,
  keys: string[],
  options?: DataType.Options,
): Type;
export function PickType(baseType: any, keys: any, options?: DataType.Options) {
  return createMappedClass(baseType, { pick: keys }, options) as any;
}
