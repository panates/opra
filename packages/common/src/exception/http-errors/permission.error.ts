import type { ErrorIssue } from '../error-issue.js';
import { ForbiddenError } from './forbidden.error.js';

/**
 * 403 Forbidden
 * The client is known to the server but does not have permission for the
 * requested operation. A {@link ForbiddenError} with its own default message
 * and code.
 *
 * @remarks
 * The status is always `403`. The default message is `'You dont have permission for this operation'` and the default
 * code is `PERMISSION_ERROR`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new PermissionError();
 * ```
 */
export class PermissionError extends ForbiddenError {
  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'You dont have permission for this operation',
      code: 'PERMISSION_ERROR',
      ...issue,
    });
  }
}
