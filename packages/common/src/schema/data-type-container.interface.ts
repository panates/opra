import type { DataType } from './data-type/data-type.interface.js';

export interface DataTypeContainer {
  types?: Record<DataType.Name, DataType>;
}
