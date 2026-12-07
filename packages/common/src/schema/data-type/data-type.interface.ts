import { ArrayType } from './array-type.interface.js';
import type { ComplexType } from './complex-type.interface.js';
import type { EnumType } from './enum-type.interface.js';
import type { MappedType } from './mapped-type.interface.js';
import type { MixinType } from './mixin-type.interface.js';
import type { SimpleType } from './simple-type.interface.js';
import type { UnionType } from './union-type.interface.js';

export type DataType =
  | SimpleType
  | EnumType
  | ComplexType
  | MappedType
  | MixinType
  | UnionType
  | ArrayType;

export namespace DataType {
  export type Name = string;
  export type Kind =
    | ComplexType.Kind
    | EnumType.Kind
    | MappedType.Kind
    | SimpleType.Kind
    | MixinType.Kind
    | UnionType.Kind
    | ArrayType.Kind;
}

/**
 * Members shared by all data type schemas.
 */
export interface DataTypeBase {
  /** The kind of the data type. */
  kind: DataType.Kind;
  /** Description of the data type. */
  description?: string;
  /** Example values of the data type. */
  examples?: DataTypeExample[];
  /** Whether the type is abstract: meant to be extended, not used directly. */
  abstract?: boolean;
}

export interface DataTypeExample {
  description?: string;
  value?: any;
}
