/// <reference lib="dom" />

export namespace HttpResponse {
  /** Values used to create an {@link HttpResponse}. */
  export interface Initiator {
    headers?: HeadersInit;
    status?: number;
    statusText?: string;
    url?: string;
    body?: any;
    hasBody?: boolean;
  }
}

/**
 * A completed HTTP response.
 *
 * @remarks
 * Request observables emit it in `HttpObserveType.Response` mode and
 * `getResponse()` resolves with it. In `HttpObserveType.ResponseHeader` mode it
 * is emitted before the body is read, so `body` is not set. Each sub-response
 * of a bundle is an `HttpResponse` too.
 *
 * @typeParam TBody - Type of the parsed body.
 */
export class HttpResponse<TBody = any> {
  /**
   *  Contains the Headers object associated with the response.
   */
  readonly headers: Headers;
  /**
   *  Contains a Boolean stating whether the response was successful (status in the range 200-299) or not.
   */
  readonly ok: boolean;
  /**
   * Contains the HTTP status codes of the response
   */
  readonly status: number;
  /**
   * Contains the status message corresponding to the HTTP status code in status property
   */
  readonly statusText: string;
  /**
   * The URL of the response. `FetchBackend` gives the final URL after
   * redirects, `AngularBackend` the request URL. `null` when unknown, as for
   * the sub-responses of a bundle.
   */
  readonly url: string | null;
  /**
   * Body contents
   */
  readonly body: TBody;
  /**
   * Content-Type header value without encoding part
   */
  readonly contentType: string;
  /**
   * Returns true if response has body to be received
   */
  readonly hasBody: boolean = false;

  /**
   * Creates a response. `status` defaults to 200 and `statusText` to `"OK"`.
   *
   * @param init - Values for the response.
   */
  constructor(init?: HttpResponse.Initiator) {
    this.headers =
      init?.headers instanceof Headers
        ? init?.headers
        : new Headers(init?.headers);
    this.status = init?.status || 200;
    this.statusText = init?.statusText || 'OK';
    this.url = init?.url || null;
    this.ok = this.status >= 200 && this.status < 300;
    this.body = init?.body;
    this.hasBody = init?.body != null || !!init?.hasBody;
    this.contentType = (this.headers.get('content-type') || '').split(';')[0];
  }

  /**
   * Returns a shallow copy of this response.
   *
   * @param update - Values that override the copied ones.
   * @returns A new `HttpResponse`.
   */
  clone(update?: HttpResponse.Initiator): HttpResponse {
    return new HttpResponse({ ...this, ...update });
  }
}
