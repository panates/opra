import type { DataType } from '../data-type/data-type.interface.js';
import type { DataTypeContainer } from '../data-type-container.interface.js';

/**
 * The plain schema of a WebSocket operation.
 */
export interface WSOperation extends DataTypeContainer {
  kind: WSOperation.Kind;
  /** Description of the operation. */
  description?: string;
  /**
   * The event the operation handles, or a RegExp that matches event names. The
   * `@WSOperation()` decorator uses the method name when it is not given.
   */
  event: string | RegExp;
  /**
   * The event arguments, in order: the type of each, or a {@link WSOperation.Argument} for one
   * that is required.
   */
  arguments?: (string | DataType | WSOperation.Argument)[];
  /** Type of the value sent back to the client. */
  response?: string | DataType;
}

export namespace WSOperation {
  /**
   * An event argument with its options.
   */
  export interface Argument {
    /** Type of the argument. */
    type: string | DataType;
    /** Whether the argument must be given. */
    required?: boolean;
  }

  export const Kind = 'WSOperation';
  export type Kind = 'WSOperation';
}
