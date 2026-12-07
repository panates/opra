import type { Class, Type } from 'ts-gems';
import type { DataType } from './data-type.js';
import { createMappedClass } from './utils/create-mapped-class.js';

/**
 * Creates a class that has all fields of `baseType` except the given ones.
 *
 * @remarks
 * The result is a new class: it inherits the property initializers and
 * prototype methods of `baseType` and can be decorated, extended or used as
 * a field, body or response type. It becomes a `MappedType` when the
 * document is built. Give `options.name` to register it under a name.
 *
 * @param baseType - The complex, mapped or mixin type class.
 * @param keys - The fields to leave out.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 * @throws `TypeError` if `baseType` is not a complex, mapped or mixin type.
 *
 * @example
 * ```ts
 * @ComplexType()
 * class CustomerCreateDto extends OmitType(Customer, ['_id', 'createdAt']) {}
 * ```
 */
export function OmitType<
  Args extends any[],
  Instance,
  Static,
  K extends keyof Instance,
>(
  baseType: Class<Args, Instance, Static>,
  keys: readonly K[],
  options?: DataType.Options,
): Class<Args, Omit<Instance, K>> &
  Omit<Pick<Static, keyof typeof baseType>, 'prototype' | 'constructor'>;
/**
 * Creates a class that has all fields of `baseType` except the given ones.
 *
 * @param baseType - The type class or the name of a registered type.
 * @param keys - The fields to leave out.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 */
export function OmitType(
  baseType: string | Type,
  keys: string[],
  options?: DataType.Options,
): Type;
export function OmitType(baseType: any, keys: any, options?: DataType.Options) {
  return createMappedClass(baseType, { omit: keys }, options) as any;
}
