import type { StrictOmit } from 'ts-gems';
import type { ComplexType } from './complex-type.interface.js';
import type { DataType, DataTypeBase } from './data-type.interface.js';
import type { Field } from './field.interface.js';
import type { MixinType } from './mixin-type.interface.js';

export interface MappedType extends StrictOmit<DataTypeBase, 'kind'> {
  kind: MappedType.Kind;
  /** The type the fields are taken from. */
  base: DataType.Name | ComplexType | MixinType | MappedType;
  /** Fields of the base type to leave out. */
  omit?: Field.Name[];
  /** Fields of the base type to keep; the others are left out. */
  pick?: Field.Name[];
  /** Fields to make optional, or `true` for all fields. */
  partial?: Field.Name[] | boolean;
  /** Fields to make required, or `true` for all fields. */
  required?: Field.Name[] | boolean;
  /** Name of the field that tells the derived types apart. */
  discriminatorField?: string;
  /** Value of the discriminator field for this type. */
  discriminatorValue?: string;
}

export namespace MappedType {
  export const Kind = 'MappedType';
  export type Kind = typeof Kind;
}
