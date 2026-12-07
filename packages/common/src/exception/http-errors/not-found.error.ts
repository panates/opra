import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 404 Not Found
 * The server can not find the requested resource. In the browser, this means the URL is not recognized.
 * In an API, this can also mean that the endpoint is valid but the resource itself does not exist.
 * Servers may also send this response instead of 403 Forbidden to hide the existence of a resource
 * from an unauthorized client. This response code is probably the most well known due to its
 * frequent occurrence on the web.
 *
 * @remarks
 * The status is always `404`. The default message is `'Not found'` and the default
 * code is `NOT_FOUND`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new NotFoundError();
 * throw new NotFoundError('Customer not found');
 * throw new NotFoundError({ message: 'Customer not found', code: 'CUSTOMER_NOT_FOUND' });
 * ```
 */
export class NotFoundError extends OpraHttpError {
  status = 404;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'Not found',
      code: 'NOT_FOUND',
      ...issue,
    });
  }
}
