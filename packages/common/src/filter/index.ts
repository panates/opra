/**
 * The filter language of OPRA: a parser and builder functions for its AST.
 *
 * @remarks
 * The `filter` query parameter of `FindMany`, `UpdateMany` and `DeleteMany`
 * operations is decoded with `parse()`. The data adapters turn the resulting
 * AST into database queries. The builder functions (`$and`,
 * `$eq`, `$field`, ...) create the same AST in code.
 *
 * @example
 * ```ts
 * import { OpraFilter } from '@opra/common';
 *
 * const ast = OpraFilter.parse("status = 'active' and age > 18");
 *
 * const { $and, $eq, $gt } = OpraFilter;
 * const same = $and($eq('status', 'active'), $gt('age', 18));
 * ```
 */
export * as OpraFilter from './opra-filter.ns.js';
