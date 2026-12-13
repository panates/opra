import typeIs from '@browsery/type-is';
import { omitUndefined } from '@jsopen/objects';
import type { Combine, StrictOmit, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { isAny, type Validator, vg } from 'valgen';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { ArrayType } from '../data-type/array-type.js';
import { DataType } from '../data-type/data-type.js';
import type { HttpMultipartField } from './http-multipart-field.js';

/**
 * Constructor type of {@link HttpMediaType}.
 */
interface HttpMediaTypeStatic {
  new (
    parent: DocumentElement,
    initArgs: HttpMediaType.InitArguments,
  ): HttpMediaType;

  prototype: HttpMediaType;
}

/**
 * A typed HTTP body payload for one content type (or a set of them): its
 * data type, examples and, for `multipart/form-data`, its parts and limits.
 * It is the base of `HttpOperationResponse` and `HttpMultipartField`, and
 * the item type of `HttpRequestBody.content`.
 */
export interface HttpMediaType extends HttpMediaTypeClass {}

export const HttpMediaType = function (
  this: HttpMediaType,
  owner: DocumentElement,
  initArgs: HttpMediaType.InitArguments,
) {
  if (!this)
    throw new TypeError('"this" should be passed to call class constructor');
  DocumentElement.call(this, owner);

  const _this = asMutable(this);
  if (initArgs.contentType) {
    let arr = Array.isArray(initArgs.contentType)
      ? initArgs.contentType
      : [initArgs.contentType];
    arr = arr.flatMap(x => x.split(',').map(s => s.trim()));
    _this.contentType = arr.length > 1 ? arr : arr[0];
  }
  _this.description = initArgs.description;
  _this.docKey = initArgs.docKey;
  _this.contentEncoding = initArgs.contentEncoding;
  _this.example = initArgs.example;
  _this.examples = initArgs.examples;
  _this.multipartFields = [];
  _this.maxParts = initArgs.maxParts;
  _this.maxPartSize = initArgs.maxPartSize;
  _this.maxFieldSize = initArgs.maxFieldSize;
  _this.maxTotalSize = initArgs.maxTotalSize;
  if (initArgs?.type) {
    _this.type =
      initArgs?.type instanceof DataType
        ? initArgs.type
        : _this.owner.node.getDataType(initArgs.type);
  }
  _this.isArray = initArgs.isArray;
  _this.designType = initArgs.designType;
} as Function as HttpMediaTypeStatic;

class HttpMediaTypeClass extends DocumentElement {
  /**
   * The element that owns the media type.
   */
  declare readonly owner: DocumentElement;
  /**
   * A brief description. CommonMark syntax may be used.
   */
  declare description?: string;

  /**
   * A media type inside a request body's `content` array has no identity
   * of its own beyond `contentType`, which is optional — so when the body
   * declares just one content (by far the common case) this adds no level
   * at all and its texts sit directly under the body's own key.
   */
  override get docKeyUnstable(): boolean {
    const content = (this.owner as any)?.content;
    if (Array.isArray(content) && content.length === 1) return false;
    return !this.docKey && !this.contentType;
  }

  protected get docKeySegment(): string | string[] | undefined {
    const content = (this.owner as any)?.content;
    if (Array.isArray(content) && content.length === 1) return undefined;
    const contentType = Array.isArray(this.contentType)
      ? this.contentType[0]
      : this.contentType;
    return ['content', this.docKey || contentType || '0'];
  }

  /**
   * The media type (MIME type) or range of media types, such as
   * `'application/json'` or `'image/*'`. A comma-separated string is split
   * into an array.
   */
  declare contentType?: string | string[];
  /**
   * The encoding of the content.
   */
  declare contentEncoding?: string;
  /**
   * The data type of the content.
   */
  declare type?: DataType;
  /**
   * Whether the content is an array of `type`.
   *
   * @deprecated Use an `ArrayType` as the `type` instead.
   */
  declare isArray?: boolean;
  /**
   * An example of the content. Do not use it together with `examples`.
   */
  declare example?: string;
  /**
   * Named examples of the content. Do not use it together with `example`.
   */
  declare examples?: Record<string, string>;
  /**
   * The parts of a multipart content.
   */
  declare multipartFields: HttpMultipartField[];
  /**
   * The maximum number of parts of a multipart content. The HTTP adapter
   * rejects a body that exceeds it with `413`.
   */
  declare maxParts?: number;
  /**
   * The maximum size of one part of a multipart content, in bytes.
   */
  declare maxPartSize?: number;
  /**
   * The maximum size of one field value of a multipart content, in bytes.
   */
  declare maxFieldSize?: number;
  /**
   * The maximum size of the whole multipart content, in bytes.
   */
  declare maxTotalSize?: number;
  /**
   * The TypeScript design type the content was declared with.
   */
  declare designType?: Type;

  /**
   * Finds a part declaration of a multipart content. A string field name is
   * compared exactly (case-sensitive); a `RegExp` field name matches every
   * name the pattern accepts. The first match wins.
   *
   * @param fieldName - The name of the part.
   * @param fieldType - Only parts of this kind (`'field'` or `'file'`) are
   *   considered.
   * @returns The part declaration, or `undefined` if not found.
   */
  findMultipartField(
    fieldName: string,
    fieldType?: OpraSchema.HttpMultipartFieldType,
  ): HttpMultipartField | undefined {
    if (!this.multipartFields) return;
    for (const f of this.multipartFields) {
      if (
        (!fieldType || fieldType === f.fieldType) &&
        ((f.fieldName instanceof RegExp && f.fieldName.test(fieldName)) ||
          f.fieldName === fieldName)
      ) {
        return f;
      }
    }
  }

  /**
   * Exports the media type as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpMediaType {
    const typeName = this.type
      ? this.node.getDataTypeNameWithNs(this.type)
      : undefined;
    const out = applyTranslations(
      this,
      omitUndefined<OpraSchema.HttpMediaType>({
        description: this.description,
        contentType: this.contentType,
        contentEncoding: this.contentEncoding,
        type: typeName ? typeName : this.type?.toJSON(options),
        isArray: this.isArray,
        example: this.example,
        examples: this.examples,
        maxParts: this.maxParts,
        maxPartSize: this.maxPartSize,
        maxFieldSize: this.maxFieldSize,
        maxTotalSize: this.maxTotalSize,
      }),
      options,
      ['description'],
    );
    if (this.multipartFields?.length) {
      out.multipartFields = this.multipartFields.map(x => x.toJSON(options));
    }
    return out;
  }

  /**
   * Generates a valgen validator for the content. It uses the codec of
   * `type`; without a type, a JSON content type falls back to the `object`
   * type and any other content is accepted as is. The result is wrapped in
   * an array validator when `isArray` is set and `type` is not an
   * `ArrayType`.
   *
   * @param codec - `'decode'` for input, `'encode'` for output.
   * @param options - Codec options.
   * @param properties - Constraint properties passed to the `object` codec.
   * @returns The validator.
   */
  generateCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
    properties?: object,
  ): Validator {
    let fn: Validator | undefined;
    if (this.type) {
      fn = this.type.generateCodec(codec, options, {
        designType: this.designType,
      });
    } else if (this.contentType) {
      const arr = Array.isArray(this.contentType)
        ? this.contentType
        : [this.contentType];
      if (arr.find(ct => typeIs.is(ct, ['json']))) {
        fn = this.node.findDataType('object')!.generateCodec(codec, options, {
          ...properties,
          designType: this.designType,
        });
      }
    }
    fn = fn || isAny;
    return this.isArray && !(this.type instanceof ArrayType)
      ? vg.isArray(fn)
      : fn;
  }
}

HttpMediaType.prototype = HttpMediaTypeClass.prototype;

/**
 * Types used by {@link HttpMediaType}.
 */
export namespace HttpMediaType {
  /**
   * Metadata of a media type, as stored by decorators.
   */
  export interface Metadata extends Partial<
    StrictOmit<OpraSchema.HttpMediaType, 'type' | 'multipartFields'>
  > {
    type?: Type | string;
    multipartFields?: HttpMultipartField.Metadata[];
    designType?: Type;
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Options a media type can be declared with.
   */
  export interface Options extends Partial<
    StrictOmit<OpraSchema.HttpMediaType, 'type' | 'multipartFields'>
  > {
    type?: Type | string;
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      type?: DataType | string | Type;
    },
    StrictOmit<Metadata, 'multipartFields'>
  > {}
}
