import type { HttpParameterLocation } from '../types.js';
import type { Value } from '../value.interface.js';

export interface HttpParameter extends Value {
  /**
   * Defines the location of the parameter
   */
  location: HttpParameterLocation;

  /**
   * Name of the parameter, or a RegExp that matches parameter names. A string
   * that starts with `/` is read as a RegExp and matches case-insensitively,
   * as in `'/^x-.+/'`.
   */
  name: string | RegExp;

  /**
   * Determines if parameter is key
   */
  keyParam?: boolean;

  /**
   * Default value
   */
  default?: any;

  /**
   * Defines array separator
   */
  arraySeparator?: string;

  /**
   * Indicates if the parameter value is required. Defaults to `true` for
   * `path` parameters.
   */
  required?: boolean;

  /**
   * Indicates if the parameter is deprecated and can be removed in the next
   */
  deprecated?: boolean | string;
}
