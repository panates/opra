import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 409 Conflict
 * This response is sent when a request conflicts with the current state of the server.
 *
 * @remarks
 * The status is always `409`. The default message is `'Conflict'` and the default
 * code is `CONFLICT`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new ConflictError('Order is already shipped');
 * ```
 */
export class ConflictError extends OpraHttpError {
  status = 409;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'Conflict',
      code: 'CONFLICT',
      ...issue,
    });
  }
}
