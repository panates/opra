import type { StrictOmit } from 'ts-gems';
import type { DataType, DataTypeBase } from './data-type.interface.js';

export interface ArrayType extends StrictOmit<DataTypeBase, 'kind'> {
  kind: ArrayType.Kind;
  /** Type of the items: a data type name or an embedded definition. */
  type?: DataType.Name | DataType;
  /** The minimum number of items. */
  minOccurs?: number;
  /** The maximum number of items. */
  maxOccurs?: number;
}

export namespace ArrayType {
  export const Kind = 'ArrayType';
  export type Kind = 'ArrayType';
}
