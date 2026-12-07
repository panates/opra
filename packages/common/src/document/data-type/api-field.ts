import { omitUndefined } from '@jsopen/objects';
import type { Combine, StrictOmit, Type, TypeThunkAsync } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { type Validator, vg } from 'valgen';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { DECORATOR } from '../constants.js';
import { ApiFieldDecoratorFactory } from '../decorators/api-field-decorator.js';
import { testScopeMatch } from '../utils/test-scope-match.js';
import type { ComplexType } from './complex-type.js';
import { ComplexTypeBase } from './complex-type-base.js';
import type { DataType } from './data-type.js';
import type { EnumType } from './enum-type.js';
import type { MappedType } from './mapped-type.js';
import type { MixinType } from './mixin-type.js';

/**
 * The static side of {@link ApiField}: its constructor and its use as a
 * property decorator.
 */
export interface ApiFieldConstructor extends ApiFieldDecoratorFactory {
  prototype: ApiField;

  new (
    owner: ComplexType | MappedType | MixinType,
    args: ApiField.InitArguments,
  ): ApiField;
}

/**
 * A field of a complex, mapped or mixin type: its name, data type,
 * constraints, scopes and per-scope overrides.
 *
 * @remarks
 * `ApiField()` is also the property decorator that declares a field on a
 * class decorated with `ComplexType()`. The field type is inferred from the
 * TypeScript design type (`design:type` metadata); the `type` option
 * overrides it, and is needed for arrays, enums and forward references.
 *
 * @example
 * ```ts
 * @ComplexType()
 * class Customer {
 *   @ApiField({ readonly: true })
 *   declare _id: number;
 *
 *   @ApiField({ required: true })
 *   declare name: string;
 *
 *   @ApiField({ type: 'email' })
 *   declare email?: string;
 *
 *   @ApiField({ type: GenderEnum })
 *   declare gender?: Gender;
 *
 *   @ApiField({ type: ArrayType(Address) })
 *   declare addresses?: Address[];
 * }
 * ```
 */
export interface ApiField extends ApiFieldClass {}

export const ApiField = function (this: ApiField | void, ...args: any[]) {
  // Decorator
  if (!(this instanceof ApiField)) {
    const [options] = args;
    return ApiField[DECORATOR](options);
  }
  // Constructor
  const [owner, initArgs] = args as [ComplexType, ApiField.InitArguments];
  DocumentElement.call(this, owner);
  const _this = asMutable(this);
  _this.name = initArgs.name;
  const origin = initArgs.origin || owner;
  /* istanbul ignore next */
  if (!(origin instanceof ComplexTypeBase)) {
    throw new Error(
      'Field origin should be one of ComplexType, MappedType or MixinType',
    );
  }
  _this.origin = origin;
  _this.type = initArgs.type || owner.node.getDataType('any');
  _this.description = initArgs.description;
  _this.docKey = initArgs.docKey;
  _this.isArray = initArgs.isArray;
  _this.isNestedEntity = initArgs.isNestedEntity;
  _this.default = initArgs.default;
  _this.fixed = initArgs.fixed;
  _this.required = initArgs.required;
  _this.exclusive = initArgs.exclusive;
  _this.localization = initArgs.localization;
  _this.keyField = initArgs.keyField;
  _this.deprecated = initArgs.deprecated;
  _this.readonly = initArgs.readonly;
  _this.writeonly = initArgs.writeonly;
  _this.examples = initArgs.examples;
  _this.override = initArgs.override;
  _this.scopePattern = initArgs.scopePattern
    ? Array.isArray(initArgs.scopePattern)
      ? initArgs.scopePattern
      : [initArgs.scopePattern]
    : undefined;
  _this.designType = initArgs.designType;
  _this.override = initArgs.override;
} as ApiFieldConstructor;

class ApiFieldClass extends DocumentElement {
  declare protected _overrideCache?: Record<string, this>;

  protected get docKeySegment(): string[] {
    return ['fields', this.docKey || this.name];
  }

  /**
   * The type the field belongs to.
   */
  declare readonly owner: ComplexType | MappedType | MixinType;
  /**
   * The type the field was declared on. It differs from `owner` for a field
   * inherited from a base or constituent type.
   */
  readonly origin?: ComplexType | MappedType | MixinType;
  /**
   * The scopes the field is available in. A string matches a scope exactly;
   * a `RegExp` is tested against it. When `undefined`, the field is in every
   * scope.
   */
  declare readonly scopePattern?: (string | RegExp)[];
  /**
   * The TypeScript design type of the decorated property.
   */
  declare readonly designType?: Type;
  /**
   * The field name.
   */
  declare readonly name: string;
  /**
   * The data type of the field. Defaults to `any`.
   */
  declare readonly type: DataType;
  /**
   * A description of the field.
   */
  declare readonly description?: string;
  /**
   * Whether the value is an array.
   *
   * @deprecated Use an `ArrayType` as the `type` instead.
   */
  declare readonly isArray?: boolean;
  /**
   * Whether the field is a nested entity within its parent.
   */
  declare readonly isNestedEntity?: boolean;
  /**
   * The default value, applied when the value is missing.
   */
  declare readonly default?: any;
  /**
   * The fixed value. The field can not take any other value.
   */
  declare readonly fixed?: any;
  /**
   * Whether the field must have a value.
   */
  declare readonly required?: boolean;
  /**
   * Whether the field is left out of results unless it is asked for
   * explicitly (for example with a `+field` projection).
   */
  declare readonly exclusive?: boolean;
  /**
   * Whether the field is a candidate for localization.
   */
  declare readonly localization?: boolean;
  /**
   * The key field of the items when the field is an array of a complex
   * type.
   */
  declare readonly keyField?: string;
  /**
   * Whether the field is deprecated. A string is the deprecation message.
   */
  declare readonly deprecated?: boolean | string;
  /**
   * Whether the field is read-only. Read-only fields are dropped from input
   * when a codec is generated with `ignoreReadonlyFields`.
   */
  declare readonly readonly?: boolean;
  /**
   * Whether the field is write-only. Write-only fields are dropped from
   * output when a codec is generated with `ignoreWriteonlyFields`.
   */
  declare readonly writeonly?: boolean;
  /**
   * Example values, as an array or as a record keyed by example name.
   */
  declare readonly examples?: any[] | Record<string, any>;
  /**
   * Per-scope overrides, added with `ApiField().Override()`.
   */
  declare readonly override: ApiField.InitArguments['override'];

  /**
   * Returns whether the field is available in the given scope. A field
   * without a `scopePattern` is in every scope, and `'*'` matches every
   * field.
   *
   * @param scope - The scope to test.
   */
  inScope(scope?: string | '*'): boolean {
    return testScopeMatch(scope, this.scopePattern);
  }

  /**
   * Returns the field as seen in the given scope: when an override matches
   * the scope, a copy with the override applied; otherwise the field itself.
   * The first matching override wins.
   *
   * @param scope - The scope.
   */
  forScope(scope?: string): this {
    if (!(scope && this.override)) return this;
    this._overrideCache = this._overrideCache || {};
    let field = this._overrideCache[scope];
    if (field) return field;
    if (scope !== '*') {
      for (const o of this.override) {
        if (testScopeMatch(scope, o.scopePattern)) {
          field = omitUndefined({
            ...o,
            id: undefined,
            owner: undefined,
            node: undefined,
            origin: undefined,
            name: undefined,
            type: undefined,
            override: undefined,
            _overrideCache: undefined,
            scopePattern: o.scopePattern,
          }) as this;
          Object.setPrototypeOf(field, this);
          break;
        }
      }
    }
    field = field || this;
    this._overrideCache[scope] = field;
    return field;
  }

  /**
   * Exports the field as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.Field {
    const typeName = this.type
      ? this.node.getDataTypeNameWithNs(this.type)
      : undefined;
    return applyTranslations(
      this,
      omitUndefined<OpraSchema.Field>({
        type: typeName ? typeName : (this.type?.toJSON(options) as any),
        description: this.description,
        isArray: this.isArray || undefined,
        isNestedEntity: this.isNestedEntity || undefined,
        default: this.default,
        fixed: this.fixed,
        required: this.required || undefined,
        exclusive: this.exclusive || undefined,
        localization: this.localization || undefined,
        keyField: this.keyField || undefined,
        deprecated: this.deprecated || undefined,
        readonly: this.readonly || undefined,
        writeonly: this.writeonly || undefined,
        examples: this.examples,
      }) as OpraSchema.Field,
      options,
      ['description', 'deprecated'],
    );
  }

  /**
   * Generates a valgen validator for the field value. A `fixed` value
   * accepts only that value; otherwise the codec of the field type is used
   * and the `default` is applied.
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
    if (this.fixed) return vg.fixed(this.fixed);
    let fn =
      this.type?.generateCodec(codec, options, {
        ...properties,
        designType: this.designType,
      }) || vg.isAny();
    if (this.default !== undefined) {
      fn = vg.required(fn, {
        default: this.default,
      });
    }
    if (this.isArray && !(this.type.kind === OpraSchema.ArrayType.Kind))
      fn = vg.isArray(fn);
    return fn;
  }
}

ApiField.prototype = ApiFieldClass.prototype;
Object.assign(ApiField, ApiFieldDecoratorFactory);
ApiField[DECORATOR] = ApiFieldDecoratorFactory;

/**
 * Types used by {@link ApiField}.
 */
export namespace ApiField {
  /**
   * Metadata of a field, as stored by the `ApiField()` decorator.
   */
  export interface Metadata extends Combine<
    {
      /**
       * The data type of the field. When omitted, it is inferred from the
       * TypeScript design type of the property. It can be a type name (such
       * as `'email'` or `'ns:Address'`), a decorated class, an enum object or
       * array (`EnumType()` result), an `ArrayType()` result, a schema object,
       * or a thunk returning one of them. Give it for arrays (the design type
       * is only `Array`), enums and forward references.
       */
      type?:
        | string
        | OpraSchema.DataType
        | TypeThunkAsync
        | EnumType.EnumObject
        | EnumType.EnumArray
        | object;
    },
    OpraSchema.Field
  > {
    /**
     * The scopes the field is available in.
     */
    scopePattern?: (string | RegExp) | (string | RegExp)[];
    /**
     * Per-scope overrides, added with `ApiField().Override()`.
     */
    override?: StrictOmit<
      Metadata,
      'override' | 'type' | 'isArray' | 'isNestedEntity'
    >[];
    /**
     * The TypeScript design type of the decorated property.
     */
    designType?: Type;
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Options of the `ApiField()` decorator. Besides `type` and
   * `scopePattern`, they include `description`, `required`, `readonly`,
   * `writeonly`, `default`, `fixed`, `exclusive`, `localization`,
   * `keyField`, `deprecated` and `examples`.
   */
  export interface Options extends Partial<
    StrictOmit<Metadata, 'override' | 'scopePattern'>
  > {
    /**
     * The scopes the field is available in: a string or `RegExp`, or an
     * array of them. A string matches a scope exactly; a `RegExp` is tested
     * against it. The field is decoded, encoded and exported only for a
     * matching scope (the `scope` of the service, adapter or export call);
     * outside it the field is dropped. Without a pattern the field is in
     * every scope.
     *
     * @example
     * ```ts
     * @ApiField({ scopePattern: ['admin', /^internal-/] })
     * declare costPrice?: number;
     * ```
     */
    scopePattern?: (string | RegExp) | (string | RegExp)[];
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      name: string;
      origin?: ComplexType | MappedType | MixinType;
      type?: DataType;
    },
    Metadata
  > {}
}
