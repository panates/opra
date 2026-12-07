import type { SpecVersion } from './constants.js';
import type { DataTypeContainer } from './data-type-container.interface.js';
import type { HttpApi } from './http/http-api.interface.js';
import type { MQApi } from './mq/mq-api.interface.js';
import type { WSApi } from './ws/ws-api.interface.js';

/**
 * The plain schema of an API document.
 */
export interface ApiDocument extends DataTypeContainer {
  /** Version of the OPRA specification the document follows. */
  spec: SpecVersion;
  /** Identifier of the document. */
  id: string;
  /** URL of the document. Set when the document is loaded from a URL. */
  url?: string;
  /** General information about the API. */
  info?: DocumentInfo;
  /** Other documents this document refers to, by namespace. */
  references?: Record<string, DocumentReference>;
  /**
   * The API of the document. Its `transport` (`'http'`, `'mq'` or `'ws'`)
   * selects the kind of API.
   */
  api?: HttpApi | MQApi | WSApi;
}

export interface DocumentInfo {
  title?: string;
  version?: string;
  description?: string;
  termsOfService?: string;
  contact?: ContactPerson[];
  license?: LicenseInfo;
}

export interface ContactPerson {
  name?: string;
  email?: string;
  url?: string;
}

export interface LicenseInfo {
  name: string;
  url?: string;
  content?: string;
}

export interface DocumentReference extends Pick<
  ApiDocument,
  'id' | 'url' | 'info'
> {}
