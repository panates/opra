import type { StrictOmit } from 'ts-gems';
import type { DataType, DataTypeBase } from './data-type.interface.js';

export interface SimpleType extends StrictOmit<DataTypeBase, 'kind'> {
  kind: SimpleType.Kind;
  /** Name of the simple type this type extends. */
  base?: DataType.Name;
  /** The attributes (constraint parameters) the type accepts, by name. */
  attributes?: Record<string, Attribute>;
  /** Values of the attributes for this type, by attribute name. */
  properties?: Record<string, any>;
  /**
   * Naming alternatives across software languages
   */
  nameMappings?: Record<string, string>;
}

export namespace SimpleType {
  export const Kind = 'SimpleType';
  export type Kind = 'SimpleType';
}

export interface Attribute {
  /**
   * Data format of the attribute
   */
  format?: string;

  /**
   * Defines the description of the attribute
   */
  description?: string;

  /**
   * Defines the default value of the attribute
   */
  default?: any;

  /**
   * Indicates if the attribute is sealed or not. A sealed attribute cannot be extended/modified through inheritance.
   */
  sealed?: boolean;

  /**
   * Marks the attribute as deprecated: it may be removed in a later version. A
   * string marks it deprecated and gives the deprecation message.
   */
  deprecated?: boolean | string;
}
