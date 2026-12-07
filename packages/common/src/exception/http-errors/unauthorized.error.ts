import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 401 Unauthorized
 * Although the HTTP standard specifies "unauthorized", semantically this response means "unauthenticated".
 * That is, the client must authenticate itself to get the requested response.
 *
 * @remarks
 * The status is always `401`. The default message is `"You don't have permission to perform this action"` and the default
 * code is `UNAUTHORIZED`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new UnauthorizedError('Token expired');
 * ```
 */
export class UnauthorizedError extends OpraHttpError {
  status = 401;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: `You don't have permission to perform this action`,
      code: 'UNAUTHORIZED',
      ...issue,
    });
  }
}
