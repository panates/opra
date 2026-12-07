import { HttpStatusCode } from '../../enums/index.js';
import { OpraHttpError } from '../opra-http-error.js';

/**
 * 422 Unprocessable Entity
 * A resource that the request refers to does not exist or is not available
 * in the current context. The data services of the MongoDB, SQB and
 * Elasticsearch adapters throw it when a record with the given key is not
 * found.
 *
 * @remarks
 * The status is `422`, the code is `RESOURCE_NOT_AVAILABLE`, and `details`
 * holds `resource` and `key`. The message names the resource and, when given,
 * the key value. It extends {@link OpraHttpError}, not
 * {@link UnprocessableEntityError}.
 *
 * @example
 * ```ts
 * throw new ResourceNotAvailableError('Order', orderId);
 * throw new ResourceNotAvailableError('Product', productId, cause);
 * ```
 */
export class ResourceNotAvailableError extends OpraHttpError {
  /**
   * Creates the error.
   *
   * @param resource - Name of the resource.
   * @param keyValue - Key value of the resource instance, if any.
   * @param cause - The underlying error.
   */
  constructor(resource: string, keyValue?: any, cause?: Error) {
    super(
      {
        message: `Resource "${resource}${keyValue ? '/' + keyValue : ''}" is not available`,
        severity: 'error',
        code: 'RESOURCE_NOT_AVAILABLE',
        details: {
          resource,
          key: keyValue,
        },
      },
      cause,
      HttpStatusCode.UNPROCESSABLE_ENTITY,
    );
  }
}
