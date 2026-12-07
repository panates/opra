import type { ErrorIssue } from '../error-issue.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 422 Unprocessable Entity
 * The request was well-formed but was unable to be followed due to semantic errors.
 *
 * @remarks
 * The status is always `422`. The default message is `'Unprocessable entity'` and the default
 * code is `UNPROCESSABLE_ENTITY`. The defaults apply when the error is created
 * with no argument or with an issue object that leaves them out. A message
 * string sets the code to the class name.
 *
 * The constructor takes an optional message string or {@link ErrorIssue}
 * object, and an optional `cause` error. A `status` argument has no effect.
 *
 * @example
 * ```ts
 * throw new UnprocessableEntityError({ message: 'Stock is not enough', details: { productId } });
 * ```
 */
export class UnprocessableEntityError extends OpraHttpError {
  status = 422;

  /**
   * Fills in the default message and code of this class, then applies the
   * values of `issue` over them.
   *
   * @param issue - The issue given to the constructor.
   */
  protected init(issue: Partial<ErrorIssue>) {
    super.init({
      message: 'Unprocessable entity',
      severity: 'error',
      code: 'UNPROCESSABLE_ENTITY',
      ...issue,
    });
  }
}
