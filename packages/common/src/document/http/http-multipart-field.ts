import { omitUndefined } from '@jsopen/objects';
import type { Combine } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { parseRegExp } from '../utils/parse-regexp.util.js';
import { HttpMediaType } from './http-media-type.js';

/**
 * Types used by {@link HttpMultipartField}.
 */
export namespace HttpMultipartField {
  /**
   * Metadata of a multipart part, as stored by decorators.
   */
  export interface Metadata extends Combine<
    Pick<OpraSchema.HttpMultipartField, 'fieldName' | 'fieldType' | 'required'>,
    HttpMediaType.Metadata
  > {}

  /**
   * Options a multipart part can be declared with.
   */
  export interface Options extends Combine<
    Pick<OpraSchema.HttpMultipartField, 'fieldName' | 'fieldType' | 'required'>,
    HttpMediaType.Options
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    Pick<OpraSchema.HttpMultipartField, 'fieldName' | 'fieldType' | 'required'>,
    HttpMediaType.InitArguments
  > {}
}

/**
 * One part of a `multipart/form-data` body: a file or a form field, with
 * the media type settings of its content.
 */
export class HttpMultipartField extends HttpMediaType {
  /**
   * The name of the part. A `RegExp` matches every name the pattern
   * accepts; a string starting with `/` (such as `'/^attachment/i'`) is
   * parsed into a `RegExp`.
   */
  fieldName: string | RegExp;
  /**
   * The kind of the part: `'file'` for an uploaded file, `'field'` for a
   * form field.
   */
  fieldType: OpraSchema.HttpMultipartFieldType;
  /**
   * Whether the part must be present.
   */
  required?: boolean;

  /**
   * Constructs a new instance. Parts are created by `ApiDocumentFactory`
   * while a document is built.
   *
   * @param owner - The media type that owns the part.
   * @param initArgs - The init arguments.
   * @throws `TypeError` if a field name starting with `/` is not a valid
   *   RegExp string.
   */
  constructor(
    owner: HttpMediaType | HttpMultipartField,
    initArgs: HttpMultipartField.InitArguments,
  ) {
    super(owner, initArgs);
    this.fieldName =
      initArgs.fieldName instanceof RegExp
        ? initArgs.fieldName
        : initArgs.fieldName.startsWith('/')
          ? parseRegExp(initArgs.fieldName)
          : initArgs.fieldName;
    this.fieldType = initArgs.fieldType;
    this.required = initArgs.required;
  }

  override get docKeyUnstable(): boolean {
    return !this.docKey && this.fieldName instanceof RegExp;
  }

  protected get docKeySegment(): string[] {
    return [
      'multipartFields',
      this.docKey ||
        (typeof this.fieldName === 'string'
          ? this.fieldName
          : this.fieldName.source),
    ];
  }

  /**
   * Exports the part as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpMultipartField {
    return omitUndefined({
      fieldName: this.fieldName,
      fieldType: this.fieldType,
      required: this.required,
      ...super.toJSON(options),
    });
  }
}
