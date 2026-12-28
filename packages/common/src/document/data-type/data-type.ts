import { omitUndefined } from '@jsopen/objects';
import { asMutable, type StrictOmit, type Type } from 'ts-gems';
import type { ValidationOptions, Validator } from 'valgen';
import { FieldsProjection } from '../../helpers/index.js';
import type { DataTypeBase } from '../../schema/data-type/data-type.interface.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import { DocumentInitContext } from '../common/document-init-context.js';
import { applyTranslations } from '../common/translate-doc.js';
import { CLASS_NAME_PATTERN } from '../constants.js';
import {
  colorFgMagenta,
  colorFgYellow,
  colorReset,
  nodeInspectCustom,
} from '../utils/inspect.util.js';
import { testScopeMatch } from '../utils/test-scope-match.js';
import type { ApiField } from './api-field.js';

/**
 * Types used by {@link DataType}.
 */
export namespace DataType {
  /**
   * Metadata of a data type, as stored by decorators.
   */
  export interface Metadata extends DataTypeBase {
    /**
     * The name the type is registered with in the document, so that it can
     * be referenced by name. It must start with a letter and contain only
     * letters, digits and underscores. A type without a name is embedded.
     */
    name?: string;
    /**
     * The scopes the type is available in. A string matches a scope
     * exactly; a `RegExp` is tested against it. Without a pattern the type
     * is available in every scope.
     */
    scopePattern?: (string | RegExp) | (string | RegExp)[];
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Options a data type can be declared with.
   */
  export interface Options extends Partial<
    StrictOmit<Metadata, 'kind' | 'examples'>
  > {
    /**
     * Declares the type as embedded (anonymous).
     */
    embedded?: boolean;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends DataType.Metadata {}

  /**
   * Options for `generateCodec()`. They also take the `ValidationOptions`
   * of valgen (such as `coerce` and `onFail`).
   */
  export interface GenerateCodecOptions extends ValidationOptions {
    /**
     * The element type lookups start from in codecs that resolve types at
     * run time (for example the `Filter` and `FieldPath` types). Defaults to
     * the owner of the data type.
     */
    documentElement?: DocumentElement;
    /**
     * Only fields available in this scope are kept; the others are
     * dropped. `'*'` keeps every field.
     */
    scope?: string;
    /**
     * Matches input field names case-insensitively.
     */
    caseInSensitive?: boolean;
    /**
     * Makes every field optional. `true` applies to the top level only;
     * `'deep'` applies to nested complex fields too.
     */
    partial?: boolean | 'deep';
    /**
     * The fields to keep. An array of field paths is parsed: a plain name
     * picks the field (other fields are dropped), a name prefixed with `-`
     * drops it, and `+` adds an `exclusive` field to the default fields.
     * Exclusive fields are dropped unless they are listed. `'*'` keeps all
     * fields, exclusive ones included.
     */
    projection?: string[] | FieldsProjection | '*';
    /**
     * When `true` and the type has a `keyField`, `ignoreReadonlyFields` and
     * `ignoreWriteonlyFields` have no effect, so key fields are kept.
     */
    keepKeyFields?: boolean;
    /**
     * Drops `readonly` fields. Used when decoding input.
     */
    ignoreReadonlyFields?: boolean;
    /**
     * Drops `writeonly` fields. Used when encoding output.
     */
    ignoreWriteonlyFields?: boolean;
    /**
     * Accepts the patch operator fields `_$pull` and `_$push` (any value).
     */
    allowPatchOperators?: boolean;
    /**
     * Lets optional fields take `null` as well as `undefined`, for example
     * to clear a value in a PATCH request. By default `null` is rejected for
     * optional fields.
     */
    allowNullOptionals?: boolean;
    /**
     * Reads `null` in an optional field as if the field was left out, where
     * the type of the field does not take `null`. An `any` field keeps the
     * `null`, and a field with a default value gets its default. Used when reading records
     * from a database, which may hold `null` for a field without a value.
     * It takes precedence over `allowNullOptionals`.
     */
    ignoreNullOptionals?: boolean;
    /**
     * Called for each field when its codec is generated. Return
     * `defaultGenerator()` to keep the default codec, or another validator
     * to replace it.
     */
    fieldHook?: (
      field: ApiField,
      currentPath: string,
      defaultGenerator: () => Validator,
    ) => Validator;
  }
}

interface DataTypeStatic {
  new (
    owner: DocumentElement,
    args?: DataType.InitArguments,
    context?: DocumentInitContext,
  ): DataType;

  prototype: DataType;
}

/**
 * The abstract base of every data type in a document: `SimpleType`,
 * `ComplexType`, `EnumType`, `ArrayType`, `MappedType`, `MixinType` and
 * `UnionType`.
 */
export interface DataType extends DataTypeClass {}

export const DataType = function (
  this: DataType,
  owner: DocumentElement,
  initArgs: DataType.InitArguments,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  context?: DocumentInitContext,
) {
  if (!this)
    throw new TypeError('"this" should be passed to call class constructor');
  if (initArgs?.name && !CLASS_NAME_PATTERN.test(initArgs.name)) {
    throw new TypeError(`"${initArgs.name}" is not a valid DataType name`);
  }
  DocumentElement.call(this, owner);
  const _this = asMutable(this);
  _this.kind = initArgs.kind;
  _this.scopePattern = initArgs.scopePattern
    ? Array.isArray(initArgs.scopePattern)
      ? initArgs.scopePattern
      : [initArgs.scopePattern]
    : undefined;
  _this.name = initArgs.name;
  _this.description = initArgs.description;
  _this.docKey = initArgs.docKey;
  _this.abstract = initArgs.abstract;
  _this.examples = initArgs.examples;
} as Function as DataTypeStatic;

abstract class DataTypeClass extends DocumentElement {
  /**
   * The kind of the data type, such as `'ComplexType'` or `'SimpleType'`.
   */
  declare readonly kind: OpraSchema.DataType.Kind;

  /**
   * An embedded (anonymous) type has no name and therefore no key of its
   * own. What it contains (fields, enum values, examples) is keyed under
   * whatever declares it; its own description is not translated, see
   * `docKeyBorrowed`.
   */
  protected get docKeySegment(): string[] | undefined {
    const key = this.docKey || this.name;
    return key ? ['types', key] : undefined;
  }

  /**
   * `true` for an embedded (anonymous) type without a `docKey`. Its owner is
   * often not even the element that declares it: a parameter's type is owned
   * by the operation or the controller of the parameter.
   */
  override get docKeyBorrowed(): boolean {
    return !this.docKey && !this.name;
  }

  /**
   * The element that owns the type: the document, a controller or an
   * operation for named types, or the declaring element for embedded ones.
   */
  declare readonly owner: DocumentElement;
  /**
   * The scopes the type is available in. A string matches a scope exactly;
   * a `RegExp` is tested against it. When `undefined`, the type is
   * available in every scope.
   */
  declare readonly scopePattern?: (string | RegExp)[];
  /**
   * The name the type is registered with, or `undefined` for an embedded
   * type.
   */
  declare readonly name?: string;
  /**
   * A description of the type.
   */
  declare readonly description?: string;
  /**
   * Whether the type is abstract: it is meant to be extended, not used
   * directly.
   */
  declare readonly abstract?: boolean;
  /**
   * Example values of the type, each with an optional description.
   */
  declare readonly examples?: OpraSchema.DataTypeExample[];

  /**
   * Generates a valgen validator that converts and validates values of
   * this type.
   *
   * @param codec - `'decode'` for incoming data (input), `'encode'` for
   *   outgoing data (output).
   * @param options - Codec options.
   * @param properties - Type-specific constraint properties, used by
   *   simple types.
   * @returns The validator.
   */
  abstract generateCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
    properties?: any,
  ): Validator;

  /**
   * `true` when the type has no name (an embedded, anonymous type).
   */
  get embedded(): any {
    return !this.name;
  }

  /**
   * Returns whether this type extends the given type.
   *
   * @param baseType - A `DataType`, a type name, a class or an enum object.
   */
  abstract extendsFrom(baseType: DataType | string | Type | object): boolean;

  /**
   * Returns whether the type is available in the given scope. A type
   * without a `scopePattern` is in every scope, and `'*'` matches every
   * type. A type with a `scopePattern` is not available when `scope` is
   * `undefined`.
   *
   * @param scope - The scope to test.
   */
  inScope(scope?: string | '*'): boolean {
    return testScopeMatch(scope, this.scopePattern);
  }

  /**
   * Exports the type as a plain schema object.
   *
   * @param options - Export options.
   * @throws `TypeError` if a base type is not available in the scope.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.DataType {
    /* Locate base model which is not available for given scope */
    const outOfScope = this._locateBase(dt => !dt.inScope(options?.scope));
    if (outOfScope) {
      const baseName = this.node.getDataTypeNameWithNs(outOfScope);
      throw new TypeError(
        `"${baseName}" model is not available for "${options?.scope || 'null'}" scope`,
      );
    }
    const out = applyTranslations(
      this,
      omitUndefined({
        kind: this.kind,
        description: this.description,
        abstract: this.abstract,
      }) as OpraSchema.DataType,
      options,
      ['description'],
    );
    if (this.examples) {
      // Only an example's `description` is prose — its `value` is data and
      // is copied through untouched.
      out.examples = this.examples.map((ex, i) =>
        applyTranslations(
          this,
          { ...ex },
          options,
          ['description'],
          ['examples', (ex as any).docKey || String(i)],
        ),
      );
    }
    return out;
  }

  toString(): string {
    return `[${Object.getPrototypeOf(this).constructor.name} ${this.name || '#Embedded'}]`;
  }

  /**
   * Returns the first type in the base chain (this type included) for which
   * `callback` returns `true`.
   *
   * @param callback - The test function.
   */
  protected abstract _locateBase(
    callback: (base: DataType) => boolean,
  ): DataType | undefined;

  [nodeInspectCustom](): string {
    return (
      `[${colorFgYellow + Object.getPrototypeOf(this).constructor.name + colorReset}` +
      ` ${colorFgMagenta + this.name + colorReset}]`
    );
  }
}

DataType.prototype = DataTypeClass.prototype;
