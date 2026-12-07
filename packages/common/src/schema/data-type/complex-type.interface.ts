import type { StrictOmit, Type } from 'ts-gems';
import type { DataType, DataTypeBase } from './data-type.interface.js';
import type { Field } from './field.interface.js';
import type { MappedType } from './mapped-type.interface.js';
import type { MixinType } from './mixin-type.interface.js';

export interface ComplexType extends StrictOmit<DataTypeBase, 'kind'> {
  kind: ComplexType.Kind;
  /** The type this type extends, by name or as an embedded definition. */
  base?: DataType.Name | ComplexType | MixinType | MappedType;
  /** The class the type was declared with. */
  ctor?: Type;
  /** The fields, by name. A string value is the name of the field's type. */
  fields?: Record<Field.Name, Field | DataType.Name>;
  /**
   * How fields that are not declared are handled: `true` keeps them, a data
   * type (by name or definition) validates each of them with that type, and
   * `['error']` or `['error', message]` rejects them. When `false` or
   * omitted, they are dropped.
   */
  additionalFields?:
    boolean | string | DataType | ['error'] | ['error', string];
  /** The name of the key field (the identifier) of the type. */
  keyField?: Field.Name;
  discriminatorField?: string;
  discriminatorValue?: string;
}

export namespace ComplexType {
  export const Kind = 'ComplexType';
  export type Kind = typeof Kind;
}
