import 'reflect-metadata';
import { omitUndefined } from '@jsopen/objects';
import type { Combine, Type, TypeThunkAsync } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import type { DocumentElement } from '../common/document-element.js';
import { DocumentInitContext } from '../common/document-init-context.js';
import { DECORATOR } from '../constants.js';
import { ComplexTypeDecorator } from '../decorators/complex-type.decorator.js';
import { ApiField } from './api-field.js';
import { ComplexTypeBase } from './complex-type-base.js';
import { DataType } from './data-type.js';
import type { MappedType } from './mapped-type.js';
import type { MixinType } from './mixin-type.js';

/**
 * Types used by {@link ComplexType}.
 */
export namespace ComplexType {
  /**
   * Metadata of a complex type, as stored by the `ComplexType()` decorator.
   */
  export interface Metadata extends Combine<
    {
      kind: OpraSchema.ComplexType.Kind;
      fields?: Record<string, ApiField.Metadata>;
      additionalFields?:
        boolean | string | TypeThunkAsync | ['error'] | ['error', string];
    },
    DataType.Metadata,
    OpraSchema.ComplexType
  > {}

  /**
   * Options of the `ComplexType()` decorator.
   */
  export interface Options extends Combine<
    Pick<
      Metadata,
      | 'additionalFields'
      | 'keyField'
      | 'discriminatorField'
      | 'discriminatorValue'
    >,
    DataType.Options,
    Pick<OpraSchema.ComplexType, 'abstract'>
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      kind: OpraSchema.ComplexType.Kind;
      base?: ComplexType | MappedType | MixinType;
      fields?: Record<string, ApiField.InitArguments | ApiField>;
      additionalFields?: boolean | DataType | ['error'] | ['error', string];
    },
    DataType.InitArguments,
    ComplexType.Metadata
  > {}

  /**
   * One segment of a field path parsed by `parseFieldPath()`.
   */
  export interface ParsedFieldPath {
    /**
     * The field name, as declared when the field is found.
     */
    fieldName: string;
    /**
     * The data type of the segment: the type of the field, or `object` for
     * an undeclared field.
     */
    dataType: DataType;
    /**
     * The field, or `undefined` for an undeclared (additional) field.
     */
    field?: ApiField;
    /**
     * `true` when the segment is not a declared field but is accepted as an
     * additional field.
     */
    additionalField?: boolean;
    /**
     * The sign the segment was written with, kept as `parseFieldPath()`'s
     * `allowSigns` option allows.
     */
    sign?: '+' | '-';
  }
}

/**
 * The static side of {@link ComplexType}: its constructor and its use as a
 * class decorator.
 */
export interface ComplexTypeStatic {
  /**
   * Constructs a new instance. Complex types are created by
   * `ApiDocumentFactory` while a document is built; get them from the
   * document instead of constructing them.
   *
   * @param owner - The element that owns the type.
   * @param args - The init arguments.
   * @param context - The init context that collects errors.
   */
  new (
    owner: DocumentElement,
    args?: ComplexType.InitArguments,
    context?: DocumentInitContext,
  ): ComplexType;

  /**
   * Class decorator that declares a class as a complex type. The type is
   * named after the class unless `options.name` is given, or is unnamed
   * when `options.embedded` is `true`. Declare the fields with `ApiField()`.
   *
   * @param options - Type options.
   * @throws `TypeError` if `options.name` is not a valid type name.
   *
   * @example
   * ```ts
   * @ComplexType({ description: 'A customer', keyField: '_id' })
   * class Customer {
   *   @ApiField()
   *   declare _id: number;
   *
   *   @ApiField({ required: true })
   *   declare name: string;
   * }
   * ```
   */
  (options?: ComplexType.Options): ClassDecorator;

  prototype: ComplexType;

  extend<T extends Type>(
    typeClass: T,
    fields: Record<string, ApiField.Options>,
  ): T;
}

/**
 * The runtime object type of a document: a set of named fields, optionally
 * based on another complex, mapped or mixin type whose fields it inherits.
 *
 * @remarks
 * Declare a complex type by decorating a class with `ComplexType()`. At run
 * time, get the `ComplexType` instance from the document (for example
 * `document.node.getComplexType(Customer)`) instead of constructing it.
 */
export interface ComplexType extends ComplexTypeClass {}

export const ComplexType = function (this: ComplexType | void, ...args: any[]) {
  // Decorator
  if (!this) return ComplexType[DECORATOR].apply(undefined, args);
  // Constructor
  const [owner, initArgs] = args as [
    DocumentElement,
    ComplexType.InitArguments,
  ];
  const context: DocumentInitContext =
    args[2] || new DocumentInitContext({ maxErrors: 0 });
  ComplexTypeBase.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  _this.kind = OpraSchema.ComplexType.Kind;
  _this.discriminatorField = initArgs.discriminatorField;
  _this.discriminatorValue = initArgs.discriminatorValue;
  if (initArgs.base) {
    context.enter('.base', () => {
      // noinspection SuspiciousTypeOfGuard
      if (!(initArgs.base instanceof ComplexTypeBase)) {
        throw new TypeError(
          `"${(initArgs.base! as DataType).kind}" can't be set as base for a "${this.kind}"`,
        );
      }
      _this.base = initArgs.base;
      _this.additionalFields = _this.base.additionalFields;
      _this.keyField = _this.base.keyField;

      /* Copy fields from base */
      for (const v of _this.base.fields('*')) {
        (_this as any)._fields.set(v.name, new ApiField(this, v));
      }
    });
  }
  if (initArgs.additionalFields !== undefined)
    _this.additionalFields = initArgs.additionalFields;
  if (initArgs.keyField !== undefined) _this.keyField = initArgs.keyField;
  _this.ctor = initArgs.ctor || _this.base?.ctor;

  /* Add own fields */
  if (initArgs.fields) {
    context.enter('.fields', () => {
      for (const [k, v] of Object.entries(initArgs.fields!)) {
        const field = new ApiField(this, {
          ...v,
          name: k,
        });
        (this as any)._fields.set(field.name, field);
      }
    });
  }
} as Function as ComplexTypeStatic;

abstract class ComplexTypeClass extends ComplexTypeBase {
  declare readonly kind: OpraSchema.ComplexType.Kind;
  /**
   * The type this type extends. Its fields, `keyField`, `additionalFields`
   * and `ctor` are taken over unless this type sets its own.
   */
  readonly base?: ComplexType | MappedType | MixinType;
  declare readonly ctor?: Type;
  /**
   * The field whose value tells the subtypes of a polymorphic base apart.
   */
  declare discriminatorField?: string;
  /**
   * The value of `discriminatorField` that identifies this type.
   */
  declare discriminatorValue?: string;

  /**
   * Returns whether this type is the given type or extends it, directly or
   * through its base chain.
   *
   * @param baseType - A `DataType`, a type name or a class.
   * @returns `false` if the given type is not a complex, mapped or mixin
   *   type.
   * @throws `TypeError` if a name or class does not resolve to a type.
   */
  extendsFrom(baseType: DataType | string | Type | object): boolean {
    if (!(baseType instanceof DataType))
      baseType = this.node.getDataType(baseType);
    if (!(baseType instanceof ComplexTypeBase)) return false;
    if (baseType === this) return true;
    return !!this.base?.extendsFrom(baseType);
  }

  /**
   * Exports the type as a plain schema object. Only the fields declared on
   * this type (not inherited ones) and available in the scope are written.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.ComplexType {
    const superJson = super.toJSON(options);
    const baseName = this.base
      ? this.node.getDataTypeNameWithNs(this.base)
      : undefined;
    const out: OpraSchema.ComplexType = {
      ...superJson,
      kind: this.kind,
      base: this.base
        ? baseName
          ? baseName
          : this.base.toJSON(options)
        : undefined,
      discriminatorField: this.discriminatorField,
      discriminatorValue: this.discriminatorValue,
    };
    if (this.additionalFields) {
      if (this.additionalFields instanceof DataType) {
        const typeName = this.node.getDataTypeNameWithNs(this.additionalFields);
        out.additionalFields = typeName
          ? typeName
          : (this.additionalFields.toJSON(options) as OpraSchema.DataType);
      } else out.additionalFields = this.additionalFields;
    }
    if (this._fields?.size) {
      const fields = {};
      let i = 0;
      for (const field of this._fields.values()) {
        if (field.origin === this && field.inScope(options?.scope)) {
          // `forScope()` applies any `.Override(scopePattern, ...)` for
          // this scope (e.g. `readonly: false` in "db") before
          // serializing — a plain `field.toJSON()` would always emit the
          // field's base (un-overridden) values, regardless of scope.
          fields[field.name] = field.forScope(options?.scope).toJSON(options);
          i++;
        }
      }
      if (i) out.fields = fields;
    }
    return omitUndefined(out);
  }

  protected _locateBase(
    callback: (base: ComplexTypeBase) => boolean,
  ): ComplexTypeBase | undefined {
    if (!this.base) return;
    if (callback(this.base)) return this.base;
    if ((this.base as any)._locateBase)
      return (this.base as any)._locateBase(callback);
  }
}

ComplexType.prototype = ComplexTypeClass.prototype;
Object.assign(ComplexType, ComplexTypeDecorator);
ComplexType[DECORATOR] = ComplexTypeDecorator;
