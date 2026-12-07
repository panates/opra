import { kBackend } from './constants.js';
import { FetchBackend } from './fetch-backend.js';
import { HttpClientBase } from './http-client-base.js';

/**
 * The ready-to-use HTTP client for OPRA services. It sends requests with
 * {@link FetchBackend}; only a service URL is needed.
 *
 * @example
 * ```ts
 * import { OpraHttpClient } from '@opra/client';
 *
 * const client = new OpraHttpClient('https://api.example.com');
 * const customer = await client.get<Customer>('customers@1').getBody();
 * ```
 */
export class OpraHttpClient extends HttpClientBase<FetchBackend.RequestOptions> {
  declare [kBackend]: FetchBackend;

  /**
   * Creates a new instance of OpraHttpClient.
   *
   * @param serviceUrl - The base URL of the service. It is normalized: query
   * and fragment are removed and a trailing slash is added.
   * @param options - Default headers, query parameters and other request
   * defaults, and interceptors.
   *
   * @example
   * ```ts
   * const client = new OpraHttpClient('https://api.example.com', {
   *   defaults: {
   *     headers: new Headers({ Authorization: 'Bearer eyJ...' }),
   *     params: new URLSearchParams({ version: '2' }),
   *   },
   * });
   * ```
   */
  constructor(serviceUrl: string, options?: FetchBackend.Options) {
    super(new FetchBackend(serviceUrl, options));
  }

  /**
   * The default request options of the backend, applied to every request.
   *
   * @remarks
   * The object is live: changes made after construction apply to the next
   * requests. Headers and query parameters set on a request with `.header()`
   * or `.param()` win over the defaults of the same name.
   *
   * @example
   * ```ts
   * client.defaults.headers.set('Authorization', 'Bearer ' + newToken);
   * ```
   */
  get defaults(): FetchBackend.RequestDefaults {
    return this[kBackend].defaults;
  }
}
