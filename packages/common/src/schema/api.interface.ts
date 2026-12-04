import type { DataTypeContainer } from './data-type-container.interface.js';
import type { Transport } from './types.js';

export interface Api extends DataTypeContainer {
  transport: Transport;
  /**
   * Name of the api. Should be a computer-friendly name
   */
  name: string;
  description?: string;
}
