import type { DataType } from './data-type/data-type.interface.js';

export interface Value {
  /**
   * Data type of the value
   */
  type?: DataType.Name | DataType;

  /**
   * Indicates if the value is an array
   * @deprecated Use an `ArrayType` as the `type` instead.
   */
  isArray?: boolean;

  /**
   * Defines the description of the parameter
   */
  description?: string;

  /**
   * Defines example values for the parameter
   */
  examples?: any[] | Record<string, any>;
}
