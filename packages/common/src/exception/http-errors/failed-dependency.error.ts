import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 424 Failed Dependency
 * The request failed due to failure of a previous request.
 *
 * @remarks
 * The status is always `424`. The default message is `'The request failed due to failure of a previous request'` and the default
 * code is `FAILED_DEPENDENCY`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new FailedDependencyError({ message: 'Payment service failed', code: 'PAYMENT_FAILED' });
 * ```
 */
export class FailedDependencyError extends OpraHttpError {
  status = 424;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'The request failed due to failure of a previous request',
      code: 'FAILED_DEPENDENCY',
      ...issue,
    });
  }
}
