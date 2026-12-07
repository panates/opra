import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 500 Internal Server Error
 * The server has encountered a situation it does not know how to handle.
 *
 * @remarks
 * The status is always `500`. The default message is `'Internal server error'` and the default
 * code is `INTERNAL_SERVER_ERROR`. The default severity is `'fatal'`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name and the severity to `'error'`.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new InternalServerError({ message: 'Database is not reachable' }, cause);
 * ```
 */
export class InternalServerError extends OpraHttpError {
  status = 500;

  /**
   * Fills in the default message, code and severity of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'Internal server error',
      code: 'INTERNAL_SERVER_ERROR',
      severity: 'fatal',
      ...issue,
    });
  }
}
