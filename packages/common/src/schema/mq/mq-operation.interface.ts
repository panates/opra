import type { DataType } from '../data-type/data-type.interface.js';
import type { DataTypeContainer } from '../data-type-container.interface.js';
import type { MQHeader } from './mq-header.interface.js';

/**
 * The plain schema of a message queue operation.
 */
export interface MQOperation extends DataTypeContainer {
  kind: MQOperation.Kind;
  /** Description of the operation. */
  description?: string;
  /** The channel (topic or queue) or channels the operation listens on. */
  channel: string | RegExp | (string | RegExp)[];
  /** Type of the message payload. */
  type: string | DataType;
  /** Type of the message key, such as a Kafka partition key. */
  keyType?: string | DataType;
  /** Headers of the message. */
  headers?: MQHeader[];
  /** The response message, if the operation sends one. */
  response?: MQOperationResponse;
}

/**
 * The plain schema of the response of a message queue operation.
 */
export interface MQOperationResponse {
  /** Description of the response. */
  description?: string;
  /** The channel or channels the response is sent to. A request that names its own reply
   *  address (RPC) gets the response there instead; without a channel, only such a request
   *  gets one. A pattern (`RegExp`) names no channel to send to, and adapters refuse it. */
  channel?: string | RegExp | (string | RegExp)[];
  /** Type of the message payload. */
  type: string | DataType;
  /** Type of the message key, on platforms with keys such as Kafka. */
  keyType?: string | DataType;
  /** Headers of the message. */
  headers?: MQHeader[];
}

export namespace MQOperation {
  export const Kind = 'MQOperation';
  export type Kind = 'MQOperation';
}
