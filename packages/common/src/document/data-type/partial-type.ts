import type { Class, PartialSome, Type } from 'ts-gems';
import type { DataType } from './data-type.js';
import { createMappedClass } from './utils/create-mapped-class.js';

/**
 * Creates a class that has all fields of `baseType`, all of them optional.
 *
 * @param baseType - The type class or the name of a registered type.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 */
export function PartialType(
  baseType: string | Type,
  options?: DataType.Options,
): Type;
/**
 * Creates a class that has all fields of `baseType`, with the given fields
 * made optional.
 *
 * @remarks
 * The result is a new class: it inherits the property initializers and
 * prototype methods of `baseType` and can be decorated, extended or used as
 * a field, body or response type. It becomes a `MappedType` when the
 * document is built. Give `options.name` to register it under a name.
 *
 * @param baseType - The complex, mapped or mixin type class.
 * @param keys - The fields to make optional.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 * @throws `TypeError` if `baseType` is not a complex, mapped or mixin type.
 *
 * @example
 * ```ts
 * @ComplexType()
 * class CustomerPatchDto extends PartialType(Customer) {}
 *
 * @ComplexType()
 * class AddressInput extends PartialType(Address, ['district', 'zipCode']) {}
 * ```
 */
export function PartialType<
  Args extends any[],
  Instance,
  Static,
  K extends keyof Instance,
>(
  baseType: Class<Args, Instance, Static>,
  keys: readonly K[],
  options?: DataType.Options,
): Class<Args, PartialSome<Instance, K>> &
  Omit<Pick<Static, keyof typeof baseType>, 'prototype' | 'constructor'>;
/**
 * Creates a class that has all fields of `baseType`, all of them optional.
 *
 * @param baseType - The complex, mapped or mixin type class.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 */
export function PartialType<Args extends any[], Instance, Static>(
  baseType: Class<Args, Instance, Static>,
  options?: DataType.Options,
): Class<Args, Partial<Instance>> &
  Omit<Pick<Static, keyof typeof baseType>, 'prototype' | 'constructor'>;
/**
 * Creates a class that has all fields of `baseType`, with the given fields
 * made optional.
 *
 * @param baseType - The type class or the name of a registered type.
 * @param keys - The fields to make optional.
 * @param options - Type options, such as `name` and `description`.
 * @returns The new class.
 */
export function PartialType(
  baseType: string | Type,
  keys: string[],
  options?: DataType.Options,
): Type;
export function PartialType(base: any, ...args: any[]) {
  const keys = Array.isArray(args[0]) ? args[0] : true;
  const options = Array.isArray(args[0]) ? args[1] : args[0];
  return createMappedClass(base, { partial: keys }, options) as any;
}
