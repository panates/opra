/**
 * What a request observable emits; set with `observe()` of
 * {@link HttpRequestObservable}.
 */
export enum HttpObserveType {
  /**
   * The {@link HttpResponse} with status and headers, as soon as they arrive.
   * It carries no body.
   */
  ResponseHeader = 'response-header',
  /** The full {@link HttpResponse}. Error statuses are emitted, not thrown. */
  Response = 'response',
  /**
   * The response body. A 4xx or 5xx status errors with a {@link ClientError}.
   * The default mode.
   */
  Body = 'body',
  /** Every {@link HttpEvent} of the request, from `Sent` to `Response`. */
  Events = 'events',
}
