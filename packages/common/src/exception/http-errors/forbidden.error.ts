import { HttpStatusCode } from '../../enums/index.js';
import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 403 Forbidden
 * The client does not have access rights to the content; that is, it is unauthorized,
 * so the server is refusing to give the requested resource. Unlike 401 Unauthorized,
 * the client's identity is known to the server.
 *
 * @remarks
 * The status is always `403`. The default message is `'You are not authorized to perform this action'` and the default
 * code is `FORBIDDEN`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new ForbiddenError();
 * ```
 */
export class ForbiddenError extends OpraHttpError {
  status = HttpStatusCode.FORBIDDEN;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'You are not authorized to perform this action',
      code: 'FORBIDDEN',
      ...issue,
    });
  }
}
