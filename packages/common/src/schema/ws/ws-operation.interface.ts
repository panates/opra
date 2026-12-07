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
  /** Types of the event arguments, in order. */
  arguments?: (string | DataType)[];
  /** Type of the value sent back to the client. */
  response?: string | DataType;
}

export namespace WSOperation {
  export const Kind = 'WSOperation';
  export type Kind = 'WSOperation';
}
