import { OpraHttpError } from '../opra-http-error.js';

/**
 * 409 Conflict
 * Another resource already has the same values for one or more unique fields.
 *
 * @remarks
 * The status is always `409`, the code is `RESOURCE_CONFLICT`, and `details`
 * holds `resource` and `location` (the fields). It extends
 * {@link OpraHttpError}, not {@link ConflictError}.
 *
 * @example
 * ```ts
 * throw new ResourceConflictError('Customer', ['email']);
 * throw new ResourceConflictError('Customer', ['email', 'tenantId'], cause);
 * ```
 */
export class ResourceConflictError extends OpraHttpError {
  status = 409;

  /**
   * Creates the error.
   *
   * @param resource - Name of the resource.
   * @param fields - Name of the field, or names of the fields, whose values
   *   conflict.
   * @param cause - The underlying error, such as a unique index violation.
   */
  constructor(resource: string, fields: string | string[], cause?: Error) {
    super(
      {
        message: `There is already an other "${resource}" resource with same values for field(s) [${fields}]`,
        severity: 'error',
        code: 'RESOURCE_CONFLICT',
        details: {
          resource,
          location: fields,
        },
      },
      cause,
    );
  }
}
