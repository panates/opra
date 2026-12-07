import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 406 Not Acceptable
 * This response is sent when the web server, after performing server-driven content negotiation,
 * doesn't find any content that conforms to the criteria given by the user agent.
 *
 * @remarks
 * The status is always `406`. The default message is `'Not Acceptable'` and the default
 * code is `NOT_ACCEPTABLE`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new NotAcceptableError();
 * ```
 */
export class NotAcceptableError extends OpraHttpError {
  status = 406;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'Not Acceptable',
      code: 'NOT_ACCEPTABLE',
      ...issue,
    });
  }
}
