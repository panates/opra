import { omitUndefined } from '@jsopen/objects';
import type { StrictOmit } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { HttpMediaType } from './http-media-type.js';
import type { HttpOperation } from './http-operation.js';

/**
 * Types used by {@link HttpRequestBody}.
 */
export namespace HttpRequestBody {
  /**
   * Metadata of a request body, as stored by decorators.
   */
  export interface Metadata extends Partial<
    StrictOmit<OpraSchema.HttpRequestBody, 'content'>
  > {
    /**
     * The accepted content types.
     */
    content: HttpMediaType.Metadata[];
    /**
     * Reads and decodes the body before the handler runs, instead of when
     * the handler asks for it.
     */
    immediateFetch?: boolean;
    /**
     * Accepts the patch operator fields `_$pull` and `_$push` in the body.
     */
    allowPatchOperators?: boolean;
    /**
     * Lets optional fields take `null`, for example to clear a value in a
     * PATCH request. By default `null` is rejected for optional fields.
     */
    allowNullOptionals?: boolean;
    /**
     * When the body type has a key field, read-only fields are not dropped
     * from the decoded body, so the key field is kept.
     */
    keepKeyFields?: boolean;
  }

  /**
   * Options a request body can be declared with (the `requestBody` option of
   * `HttpOperation()`).
   *
   * @example
   * ```ts
   * @(HttpOperation.PATCH({
   *   requestBody: { allowNullOptionals: true, partial: true },
   * }).RequestContent(CustomerPatch))
   * async update(context: HttpContext) {}
   * ```
   */
  export interface Options extends Partial<
    StrictOmit<OpraSchema.HttpRequestBody, 'content'>
  > {
    /**
     * Reads and decodes the body before the handler runs, instead of when
     * the handler asks for it.
     */
    immediateFetch?: boolean;
    /**
     * Accepts the patch operator fields `_$pull` and `_$push` in the body.
     */
    allowPatchOperators?: boolean;
    /**
     * Lets optional fields take `null`, for example to clear a value in a
     * PATCH request. By default `null` is rejected for optional fields.
     */
    allowNullOptionals?: boolean;
    /**
     * When the body type has a key field, read-only fields are not dropped
     * from the decoded body, so the key field is kept.
     */
    keepKeyFields?: boolean;
  }
}

/**
 * The request body of an HTTP operation: one `HttpMediaType` per accepted
 * content type, a size limit, and the options the body is decoded with.
 * The HTTP adapter decodes the body with the codec of the content entry
 * that matches the request, read-only fields dropped.
 */
export class HttpRequestBody extends DocumentElement {
  /**
   * The operation the body belongs to.
   */
  declare readonly owner: HttpOperation;
  /**
   * A description of the body.
   */
  description?: string;
  /**
   * The accepted content types, one `HttpMediaType` each. The entry that
   * matches the `Content-Type` of the request is used.
   */
  content: HttpMediaType[] = [];
  /**
   * Whether the request must have a body.
   */
  required?: boolean;
  /**
   * The maximum size of the body, in bytes.
   */
  maxContentSize?: number;
  /**
   * Reads and decodes the body before the handler runs, instead of when
   * the handler asks for it.
   */
  immediateFetch?: boolean;
  /**
   * Makes every field of the body type optional. `'deep'` applies to
   * nested objects too.
   */
  partial?: boolean | 'deep';
  /**
   * Accepts the patch operator fields `_$pull` and `_$push` in the body.
   */
  allowPatchOperators?: boolean;
  /**
   * When the body type has a key field, read-only fields are not dropped
   * from the decoded body, so the key field is kept.
   */
  keepKeyFields?: boolean;
  /**
   * Lets optional fields take `null`, for example to clear a value in a
   * PATCH request. By default `null` is rejected for optional fields.
   */
  allowNullOptionals?: boolean;

  /**
   * Constructs a new instance. Request bodies are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param owner - The operation.
   */
  constructor(owner: HttpOperation) {
    super(owner);
  }

  protected get docKeySegment(): string {
    return 'requestBody';
  }

  /**
   * Exports the request body as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpRequestBody {
    return applyTranslations(
      this,
      omitUndefined<OpraSchema.HttpRequestBody>({
        description: this.description,
        required: this.required,
        maxContentSize: this.maxContentSize,
        content: this.content.length
          ? this.content.map(x => x.toJSON(options))
          : [],
        partial: this.partial,
        allowPatchOperators: this.allowPatchOperators,
        allowNullOptionals: this.allowNullOptionals,
      }),
      options,
      ['description'],
    );
  }
}
