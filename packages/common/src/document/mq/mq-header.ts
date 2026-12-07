import { omitUndefined } from '@jsopen/objects';
import {
  asMutable,
  type Combine,
  type StrictOmit,
  type Type,
  type TypeThunkAsync,
} from 'ts-gems';
import { type Validator, vg } from 'valgen';
import type { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { Value } from '../common/value.js';
import { DataType } from '../data-type/data-type.js';
import type { EnumType } from '../data-type/enum-type.js';
import { parseRegExp } from '../utils/parse-regexp.util.js';

/**
 * Types used by {@link MQHeader}.
 */
export namespace MQHeader {
  /**
   * Metadata of a header, as stored by decorators.
   */
  export interface Metadata extends StrictOmit<OpraSchema.MQHeader, 'type'> {
    /**
     * The header name, or a `RegExp` that matches header names. A string
     * starting with `/` is parsed into a case-insensitive `RegExp`.
     */
    name: string | RegExp;
    /**
     * The data type of the header: a type name, a class, an enum object or
     * array, or a thunk returning one of them.
     */
    type?:
      | string
      | TypeThunkAsync
      | EnumType.EnumObject
      | EnumType.EnumArray
      | object;
    /**
     * The TypeScript design type the header was declared with.
     */
    designType?: Type;
  }

  /**
   * Options a header can be declared with.
   */
  export interface Options extends Partial<StrictOmit<Metadata, 'type'>> {
    /**
     * The data type of the header.
     */
    type?: string | TypeThunkAsync | object;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      type?: DataType;
    },
    Metadata
  > {}
}

/**
 * Constructor type of {@link MQHeader}.
 */
interface MQHeaderStatic {
  new (owner: DocumentElement, args: MQHeader.InitArguments): MQHeader;

  prototype: MQHeader;
}

/**
 * A message header declared on a message queue controller, operation or
 * response. Headers carry transport metadata, such as correlation ids or
 * routing keys.
 */
export interface MQHeader extends MQHeaderClass {}

export const MQHeader = function (
  this: MQHeader,
  owner: DocumentElement,
  initArgs: MQHeader.InitArguments,
) {
  if (!this)
    throw new TypeError('"this" should be passed to call class constructor');
  Value.call(this, owner, initArgs);
  const _this = asMutable(this);
  if (initArgs.name) {
    _this.name =
      initArgs.name instanceof RegExp
        ? initArgs.name
        : initArgs.name.startsWith('/')
          ? parseRegExp(initArgs.name, {
              includeFlags: 'i',
              excludeFlags: 'm',
            })
          : initArgs.name;
  }
  _this.deprecated = initArgs.deprecated;
  _this.required = initArgs.required;
  _this.designType = initArgs.designType;
} as Function as MQHeaderStatic;

class MQHeaderClass extends Value {
  /**
   * The controller, operation or response the header belongs to.
   */
  declare readonly owner: DocumentElement;

  override get docKeyUnstable(): boolean {
    return !this.docKey && this.name instanceof RegExp;
  }

  protected get docKeySegment(): string[] {
    return [
      'headers',
      this.docKey ||
        (typeof this.name === 'string' ? this.name : this.name.source),
    ];
  }

  /**
   * Whether the header is deprecated. A string is the deprecation message.
   */
  declare deprecated?: boolean | string;
  /**
   * Whether the header must be present.
   */
  declare required?: boolean;
  /**
   * The TypeScript design type the header was declared with.
   */
  declare designType?: Type;

  /**
   * Exports the header as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MQHeader {
    return applyTranslations(
      this,
      omitUndefined<OpraSchema.MQHeader>({
        ...super.toJSON(options),
        name: this.name,
        required: this.required,
        deprecated: this.deprecated,
      }),
      options,
      ['description', 'deprecated'],
    );
  }

  /**
   * Generates a valgen validator for the header value: the codec of its
   * type, or one that accepts any value when it has no type.
   *
   * @param codec - `'decode'` for input, `'encode'` for output.
   * @param options - Codec options.
   * @param properties - Constraint properties passed to the type's codec.
   * @returns The validator.
   */
  generateCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
    properties?: any,
  ): Validator {
    return (
      this.type?.generateCodec(codec, options, {
        ...properties,
        designType: this.designType,
      }) || vg.isAny()
    );
  }
}

MQHeader.prototype = MQHeaderClass.prototype;
