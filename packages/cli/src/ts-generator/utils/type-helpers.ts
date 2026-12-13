import {
  type ApiField,
  type ComplexType,
  type DataType,
  EnumType,
  SimpleType,
} from '@opra/common';

/**
 * Writes an array of a type, adding parentheses around a union.
 *
 * @param typeDef - The item type.
 */
export function arrayOf(typeDef: string): string {
  return /^[\w$.<>, ]+$/.test(typeDef) || /^\(.*\)$/.test(typeDef)
    ? typeDef + '[]'
    : '(' + typeDef + ')[]';
}

/**
 * Names of the fields of a complex type that pass `test`, its own and inherited ones.
 *
 * @param dataType - The type. Other kinds give no names.
 * @param test - The test.
 * @param scope - The scope the fields are read in.
 */
export function topLevelFieldNames(
  dataType: DataType | undefined,
  test: (f: ApiField) => boolean,
  scope?: string,
): string[] {
  // Complex, mapped and mixin types all have fields()
  if (typeof (dataType as any)?.fields !== 'function') return [];
  return [...(dataType as ComplexType).fields(scope || '*')]
    .map(f => f.forScope(scope))
    .filter(test)
    .map(f => f.name);
}

/**
 * Whether a type is an object type that `DTO` applies to, not a simple or enum type.
 *
 * @param type - The type.
 */
export function isStructured(type: DataType): boolean {
  return !(type instanceof SimpleType || type instanceof EnumType);
}
