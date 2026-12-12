import type { ErrorIssue } from './error-issue.js';
import { OpraException } from './opra-exception.js';

/**
 * An {@link OpraException} with an HTTP status code. All HTTP error classes,
 * such as {@link NotFoundError}, extend it.
 *
 * @remarks
 * The HTTP adapter uses `status` as the response status code.
 *
 * @example
 * ```ts
 * throw new OpraHttpError('Service unavailable', 503);
 * throw new OpraHttpError({ message: 'Rate limit exceeded', code: 'RATE_LIMIT' }, 429);
 * throw new OpraHttpError('Upstream failed', causeError, 502);
 * ```
 */
export class OpraHttpError extends OpraException {
  /**
   * HTTP status code of the error.
   *
   * @defaultValue `500`
   */
  status: number;

  /**
   * Creates an error with status 500 and the class name as the message.
   */
  constructor();
  /**
   * Creates an error with a status code.
   *
   * @param issue - A message string, an {@link ErrorIssue} object or an
   *   `Error`. See {@link OpraException} for how each form is read.
   * @param status - The HTTP status code. Defaults to `500`.
   */
  constructor(issue: string | Partial<ErrorIssue> | Error, status?: number);
  /**
   * Creates an error with a cause and a status code.
   *
   * @param issue - A message string or an {@link ErrorIssue} object.
   * @param cause - The underlying error.
   * @param status - The HTTP status code. Defaults to `500`.
   */
  constructor(
    issue: string | Partial<ErrorIssue>,
    cause?: Error,
    status?: number,
  );
  constructor(issue?: any, arg1?: Error | number, arg2?: number) {
    super(issue, arg1 instanceof Error ? arg1 : undefined);
    this.status =
      (typeof arg1 === 'number' ? arg1 : Number(arg2)) ||
      (issue instanceof Error ? getErrorStatus(issue) : undefined) ||
      500;
  }

  /**
   * Sets the status code.
   *
   * @param status - The HTTP status code.
   * @returns This error, for chaining.
   */
  setStatus(status: number): this {
    this.status = status;
    return this;
  }

  /**
   * Initializes the error from an `Error`, as {@link OpraException} does, and
   * reads its `status` property or `getStatus()` method into `status`. A
   * `status` argument of the constructor takes precedence; without both, the
   * status is `500`.
   *
   * @param issue - The error to read the values from.
   */
  protected initError(issue: Error) {
    const status = getErrorStatus(issue);
    if (status) this.status = status;
    super.initError(issue);
  }
}

function getErrorStatus(error: Error): number | undefined {
  const x = error as any;
  if (typeof x.status === 'number') return x.status;
  if (typeof x.getStatus === 'function') return x.getStatus();
}
