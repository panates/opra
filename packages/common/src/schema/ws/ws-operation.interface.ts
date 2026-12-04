import type { DataType } from '../data-type/data-type.interface.js';
import type { DataTypeContainer } from '../data-type-container.interface.js';

export interface WSOperation extends DataTypeContainer {
  kind: WSOperation.Kind;
  description?: string;
  event: string | RegExp;
  arguments?: (string | DataType)[];
  response?: string | DataType;
}

export namespace WSOperation {
  export const Kind = 'WSOperation';
  export type Kind = 'WSOperation';
}
