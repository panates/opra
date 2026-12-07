import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 405 Method Not Allowed
 * The request method is known by the server but is not supported by the target resource.
 * For example, an API may not allow calling DELETE to remove a resource.
 *
 * @remarks
 * The status is always `405`. The default message is `'Method not allowed'` and the default
 * code is `METHOD_NOT_ALLOWED`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new MethodNotAllowedError();
 * ```
 */
export class MethodNotAllowedError extends OpraHttpError {
  status = 405;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'Method not allowed',
      code: 'METHOD_NOT_ALLOWED',
      ...issue,
    });
  }
}
