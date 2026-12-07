import type { ErrorIssue } from '@opra/common';

/**
 * Error raised by the OPRA client when a request fails.
 *
 * @remarks
 * A request rejects with a `ClientError` when its response has a 4xx or 5xx
 * status and the caller asked for the body: `getBody()`, or a subscription in
 * `HttpObserveType.Body` mode (the default). `getResponse()` and the
 * `Response`, `ResponseHeader` and `Events` modes do not throw; they deliver the
 * error response itself.
 *
 * For an HTTP status, `message` is `"<status> <statusText>"` (for example
 * `"404 Not Found"`) and `status` holds the code. When the response body is
 * `application/opra-response+json`, its `errors` array becomes `issues`.
 *
 * A bundle (`bundle()`, `transaction()`) also rejects with a `ClientError`
 * when the `$bundle` request itself returns 4xx or 5xx, and with status 500
 * when the server does not answer with `multipart/mixed`.
 *
 * Network errors from the backend (for example the `TypeError` that `fetch`
 * throws) are passed through as they are, not wrapped in a `ClientError`.
 *
 * @example
 * ```ts
 * import { ClientError } from '@opra/client';
 *
 * try {
 *   const order = await client.get<Order>('orders@123').getBody();
 * } catch (err) {
 *   if (err instanceof ClientError) {
 *     console.error('HTTP', err.status); // e.g. 404
 *     for (const issue of err.issues) console.error(issue.message);
 *   }
 * }
 * ```
 */
export class ClientError extends Error {
  /**
   * Issues parsed from the `errors` array of an OPRA response body
   * (`application/opra-response+json`). An empty array when the response
   * carries none.
   */
  public issues: ErrorIssue[];
  /** HTTP status code of the failed response, if the error came from one. */
  public status?: number;

  /**
   * Creates a new instance of ClientError.
   *
   * @param init - Initialization parameters.
   * @param cause - The underlying error cause.
   */
  constructor(
    init: {
      message: string;
      issues?: ErrorIssue[];
      status?: number;
    },
    public cause?: Error,
  ) {
    super(init.message);
    this.issues = init.issues || [];
    this.status = init.status;
    if (cause) {
      this.cause = cause;
      if (cause.stack) this.stack = cause.stack;
    }
  }
}
