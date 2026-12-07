import type { HttpMediaType } from './http-media-type.interface.js';

export interface HttpRequestBody {
  /**
   * A brief description.
   * [CommonMark](https://commonmark.org/) syntax MAY be used for rich text representation
   */
  description?: string;

  /**
   * The accepted media types. The HTTP adapter picks the entry whose
   * `contentType` matches the `Content-Type` header of the request. A missing
   * or unmatched header gives a 400 Bad Request error.
   */
  content: HttpMediaType[];

  /**
   * Determines if the request body is required.
   * Default `true` for POST and PATCH operations, `false` for other methods
   */
  required?: boolean;

  /**
   * Maximum accepted content size in bytes.
   */
  maxContentSize?: number;

  /**
   * Determines if the request body object is partial: its fields are all
   * optional, even required ones. With `'deep'`, this also applies to the
   * fields of nested objects.
   */
  partial?: boolean | 'deep';

  /**
   * Accepts the `_$push` and `_$pull` patch operator fields in the decoded
   * body.
   */
  allowPatchOperators?: boolean;

  /**
   * Determines if optional fields accept `null`.
   *
   * @remarks
   * By default, a client must leave an optional field out or send a valid
   * value; `null` fails validation. Set it to `true` when `null` means "clear
   * this value", as in PATCH requests. The `Entity.Update` and
   * `Entity.UpdateMany` operations turn it on.
   *
   * @example
   * ```ts
   * @(HttpOperation.PATCH({
   *   path: ':id',
   *   requestBody: { partial: true, allowNullOptionals: true },
   * }).RequestContent(Customer))
   * async update(ctx: HttpContext) {
   *   const body = await ctx.getBody<Partial<Customer>>();
   *   // body.email is undefined (left out), a string, or null
   * }
   * ```
   */
  allowNullOptionals?: boolean;
}
