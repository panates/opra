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
 * Types used by {@link HttpParameter}.
 */
export namespace HttpParameter {
  /**
   * Metadata of a parameter, as stored by decorators.
   */
  export interface Metadata extends StrictOmit<
    OpraSchema.HttpParameter,
    'type'
  > {
    name: string | RegExp;
    type?:
      | string
      | TypeThunkAsync
      | EnumType.EnumObject
      | EnumType.EnumArray
      | object;
    /**
     * Marks the parameter as the key of the entity (a path parameter added
     * by `KeyParam()`).
     */
    keyParam?: boolean;
    /**
     * The TypeScript design type the parameter was declared with.
     */
    designType?: Type;
    /**
     * Authoring-only; never exported. See `DocumentElement#docKey`.
     * Required in practice for a RegExp-named parameter, which has no
     * stable name of its own to key documentation by.
     */
    docKey?: string;
  }

  /**
   * Options a parameter can be declared with.
   */
  export interface Options extends Partial<StrictOmit<Metadata, 'type'>> {
    /**
     * The data type of the parameter: a type name, a class, an enum object
     * or array, or a thunk returning one of them.
     */
    type?: string | TypeThunkAsync | object;
    /**
     * A function the HTTP adapter applies to the value after it is decoded
     * by its type (to the whole array for array parameters). Its return
     * value becomes the parameter value.
     */
    parser?: (v: any) => any;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      type?: DataType;
    },
    Metadata
  > {
    /**
     * A function the HTTP adapter applies to the value after it is decoded
     * by its type (to the whole array for array parameters). Its return
     * value becomes the parameter value.
     */
    parser?: (v: any) => any;
  }
}

/**
 * Constructor type of {@link HttpParameter}.
 */
interface HttpParameterStatic {
  new (
    owner: DocumentElement,
    args: HttpParameter.InitArguments,
  ): HttpParameter;

  prototype: HttpParameter;
}

/**
 * An HTTP parameter in one of four locations: `path`, `query`, `header` or
 * `cookie`. Parameters are declared on a controller (shared by all its
 * operations) or on an operation; responses can declare header and cookie
 * parameters too. The HTTP adapter decodes and validates parameter values
 * with their type before the handler runs.
 */
export interface HttpParameter extends HttpParameterClass {}

export const HttpParameter = function (
  this: HttpParameter,
  owner: DocumentElement,
  initArgs: HttpParameter.InitArguments,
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
  _this.location = initArgs.location;
  _this.docKey = initArgs.docKey;
  _this.deprecated = initArgs.deprecated;
  _this.required = initArgs.required;
  if (_this.required == null && initArgs.location === 'path')
    _this.required = true;
  _this.default = initArgs.default;
  _this.arraySeparator = initArgs.arraySeparator;
  _this.keyParam = initArgs.keyParam;
  _this.parser = initArgs.parser;
  _this.designType = initArgs.designType;
} as Function as HttpParameterStatic;

class HttpParameterClass extends Value {
  /**
   * The controller, operation or response the parameter belongs to.
   */
  declare readonly owner: DocumentElement;

  override get docKeyUnstable(): boolean {
    return !this.docKey && this.name instanceof RegExp;
  }

  protected get docKeySegment(): string[] {
    return [
      'parameters',
      this.docKey ||
        (typeof this.name === 'string' ? this.name : this.name.source),
    ];
  }

  /**
   * Where the parameter is read from: `'path'`, `'query'`, `'header'` or
   * `'cookie'`.
   */
  declare location: OpraSchema.HttpParameterLocation;
  /**
   * Whether the parameter is the key of the entity.
   */
  declare keyParam?: boolean;
  /**
   * Whether the parameter is deprecated. A string is the deprecation
   * message.
   */
  declare deprecated?: boolean | string;
  /**
   * Whether the parameter must have a value. Defaults to `true` for `path`
   * parameters.
   */
  declare required?: boolean;
  /**
   * The value used when the parameter is missing.
   */
  declare readonly default?: any;
  /**
   * The separator of array values in one parameter value. The HTTP adapter
   * uses `,` when it is not set.
   */
  declare arraySeparator?: string;
  /**
   * A function the HTTP adapter applies to the value after it is decoded
   * by its type. Its return value becomes the parameter value.
   */
  declare parser?: (v: any) => any;
  /**
   * The TypeScript design type the parameter was declared with.
   */
  declare designType?: Type;

  /**
   * Exports the parameter as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpParameter {
    return applyTranslations(
      this,
      omitUndefined<OpraSchema.HttpParameter>({
        ...super.toJSON(options),
        name: this.name,
        location: this.location,
        arraySeparator: this.arraySeparator,
        keyParam: this.keyParam,
        required: this.required,
        default: this.default,
        deprecated: this.deprecated,
      }),
      options,
      ['description', 'deprecated'],
    );
  }

  /**
   * Generates a valgen validator for the parameter value: the codec of its
   * type (or one that accepts any value), with `default` applied when the
   * value is missing.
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
    const fn =
      this.type?.generateCodec(codec, options, {
        ...properties,
        designType: this.designType,
      }) || vg.isAny();
    if (this.default !== undefined) {
      return vg.required(fn, {
        default: this.default,
      });
    }
    return fn;
  }
}

HttpParameter.prototype = HttpParameterClass.prototype;
