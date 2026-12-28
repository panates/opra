import type { HttpMediaType } from './http-media-type.interface.js';
import type { HttpParameter } from './http-parameter.interface.js';
import type { HttpStatusRange } from './http-status-range.interface.js';

export interface HttpOperationResponse extends HttpMediaType {
  /**
   * Http status code or code range.
   * @example 200
   * @example [401,402,403]
   * @example `{start: 400, end: 403}`
   */
  statusCode: number | HttpStatusRange | (number | HttpStatusRange)[];
  /**
   * Returned parameters for this response. etc. headers or cookies
   */
  parameters?: HttpParameter[];

  /**
   * Determines if the response object is partial: its fields are all optional.
   * With `'deep'`, this also applies to the fields of nested objects.
   */
  partial?: boolean | 'deep';

  /**
   * Determines if optional fields of the response may be `null`, in nested
   * objects too. By default `null` is rejected for optional fields. With
   * `partial`, the fields it makes optional may be `null` as well.
   */
  allowNullOptionals?: boolean;
}
