// @ts-ignore
import { HttpClient } from '@angular/common/http';
import { HttpClientBase, kBackend } from '@opra/client';
import { AngularBackend } from './angular-backend.js';

/**
 * Angular specific implementation of {@link HttpClientBase}. It sends requests
 * with `AngularBackend`, that is through Angular's `HttpClient`.
 *
 * @remarks
 * `OpraClientModule.registerClient()` and `registerService()` create it for
 * you.
 */
export class OpraAngularClient extends HttpClientBase<AngularBackend.RequestOptions> {
  declare [kBackend]: AngularBackend;

  /**
   * Creates a new instance of OpraAngularClient.
   *
   * @param httpClient - The Angular HttpClient instance.
   * @param serviceUrl - The base URL of the service.
   * @param options - Configuration options.
   */
  constructor(
    httpClient: HttpClient,
    serviceUrl: string,
    options?: AngularBackend.Options,
  ) {
    super(new AngularBackend(httpClient, serviceUrl, options));
  }

  /**
   * The default request options of the backend, applied to every request.
   * Changes made after construction apply to the next requests.
   */
  get defaults(): AngularBackend.RequestDefaults {
    return this[kBackend].defaults;
  }
}
