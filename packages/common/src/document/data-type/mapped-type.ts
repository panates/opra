import 'reflect-metadata';
import { omitUndefined } from '@jsopen/objects';
import { asMutable, type Combine, type Type } from 'ts-gems';
import type { Field } from '../../schema/data-type/field.interface.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import type { DocumentInitContext } from '../common/document-init-context.js';
import { ApiField } from './api-field.js';
import type { ComplexType } from './complex-type.js';
import { ComplexTypeBase } from './complex-type-base.js';
import { DataType } from './data-type.js';
import type { MixinType } from './mixin-type.js';
import { getIsInheritedPredicateFn } from './utils/get-is-inherited-predicate-fn.js';

/**
 * Types used by {@link MappedType}.
 */
export namespace MappedType {
  /**
   * Metadata of a mapped type, as stored by `OmitType()`, `PickType()`,
   * `PartialType()` and `RequiredType()`.
   */
  export interface Metadata extends Combine<
    {
      kind: OpraSchema.MappedType.Kind;
      base: Type | string;
    },
    DataType.Metadata,
    Pick<ComplexType.Metadata, 'additionalFields'>,
    OpraSchema.MappedType
  > {}

  /**
   * Field selection options of a mapped type.
   *
   * @typeParam T - The base class.
   * @typeParam K - The field names.
   */
  export interface Options<T, K = keyof T> {
    /**
     * The fields to keep; the others are left out.
     */
    pick?: readonly K[];
    /**
     * The fields to leave out.
     */
    omit?: readonly K[];
    /**
     * The fields to make optional, or `true` for all fields.
     */
    partial?: readonly K[] | boolean;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      kind: OpraSchema.MappedType.Kind;
      base: ComplexType | MappedType | MixinType;
      ctor?: Type;
    },
    DataType.InitArguments,
    MappedType.Metadata
  > {}
}

/**
 * Constructor type of {@link MappedType}.
 */
export interface MappedTypeStatic {
  /**
   * Constructs a new instance. Mapped types are created by
   * `ApiDocumentFactory` while a document is built; get them from the
   * document instead of constructing them.
   *
   * @param owner - The element that owns the type.
   * @param args - The init arguments.
   */
  new (owner: DocumentElement, args: MappedType.InitArguments): MappedType;

  /* Used by extensions */
  _applyMixin(
    targetType: Type,
    sourceType: Type,
    options: MappedType.Options<any> & {
      isInheritedPredicate: (fieldName: string) => boolean;
    },
  ): void;

  prototype: MappedType;
}

/**
 * An object type derived from a base complex, mapped or mixin type by
 * picking, omitting, or changing the `required` flag of its fields. It is
 * the runtime counterpart of `OmitType()`, `PickType()`, `PartialType()` and
 * `RequiredType()`, and shares the field API of `ComplexTypeBase`.
 *
 * @remarks
 * Only one of `pick`, `omit`, `partial` and `required` is applied, checked
 * in that order. `keyField` is taken over from the base when the key field
 * is kept, `ctor` and the discriminator settings are taken over as they
 * are, and `additionalFields` is taken over unless `pick` is set (it is
 * still taken over when it is `false` or `['error', ...]`).
 */
export interface MappedType extends MappedTypeClass {}

export const MappedType = function (this: MappedType, ...args: any[]) {
  if (!this)
    throw new TypeError('"this" should be passed to call class constructor');
  // Constructor
  const [owner, initArgs, context] = args as [
    DocumentElement,
    MappedType.InitArguments,
    DocumentInitContext | undefined,
  ];
  ComplexTypeBase.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  _this.kind = OpraSchema.MappedType.Kind;
  if (initArgs.base) {
    // noinspection SuspiciousTypeOfGuard
    if (!(initArgs.base instanceof ComplexTypeBase)) {
      throw new TypeError(
        `"${(initArgs.base as DataType).kind}" can't be set as base for a "${this.kind}"`,
      );
    }
    _this.base = initArgs.base;
    _this.ctor = initArgs.ctor || _this.base.ctor;

    if (initArgs.pick)
      _this.pick = initArgs.pick.map(f => _this.base.normalizeFieldPath(f));
    else if (initArgs.omit)
      _this.omit = initArgs.omit.map(f => _this.base.normalizeFieldPath(f));
    else if (initArgs.partial) {
      _this.partial = Array.isArray(initArgs.partial)
        ? initArgs.partial.map(f => _this.base.normalizeFieldPath(f))
        : initArgs.partial;
    } else if (initArgs.required) {
      _this.required = Array.isArray(initArgs.required)
        ? initArgs.required.map(f => _this.base.normalizeFieldPath(f))
        : initArgs.required;
    }

    /* Copy fields from base */
    const isInheritedPredicate = getIsInheritedPredicateFn(
      _this.pick,
      _this.omit,
    );
    const partial = Array.isArray(_this.partial)
      ? _this.partial.map(x => x.toLowerCase())
      : _this.partial;
    const required = Array.isArray(_this.required)
      ? _this.required.map(x => x.toLowerCase())
      : _this.required;
    for (const [k, v] of _this.base.fieldEntries('*')) {
      if (!isInheritedPredicate(k)) continue;
      const meta = { ...v } as ApiField.InitArguments;
      if (
        partial === true ||
        (Array.isArray(partial) && partial.includes(v.name.toLowerCase()))
      ) {
        meta.required = false;
      } else if (
        required === true ||
        (Array.isArray(required) && required.includes(v.name.toLowerCase()))
      ) {
        meta.required = true;
      }
      const field = new ApiField(this, meta);
      (_this as any)._fields.set(field.name, field);
    }

    if (
      !_this.pick ||
      _this.base.additionalFields === false ||
      (Array.isArray(_this.base.additionalFields) &&
        _this.base.additionalFields?.[0] === 'error')
    ) {
      _this.additionalFields = _this.base.additionalFields;
    }
    if (initArgs.base.keyField && isInheritedPredicate(initArgs.base.keyField))
      _this.keyField = initArgs.base.keyField;
    _this.discriminatorField = (initArgs.base as any).discriminatorField;
    _this.discriminatorValue = (initArgs.base as any).discriminatorValue;
  }
} as Function as MappedTypeStatic;

class MappedTypeClass extends ComplexTypeBase {
  declare readonly kind: OpraSchema.MappedType.Kind;
  /**
   * The type the fields are taken from.
   */
  declare readonly base: ComplexType | MappedType | MixinType;
  declare readonly ctor?: Type;
  /**
   * The names of the fields left out of the base.
   */
  readonly omit?: Field.Name[];
  /**
   * The names of the fields kept from the base.
   */
  readonly pick?: Field.Name[];
  /**
   * The fields made optional, or `true` for all fields.
   */
  readonly partial?: Field.Name[] | boolean;
  /**
   * The fields made required, or `true` for all fields.
   */
  readonly required?: Field.Name[] | boolean;
  /**
   * The discriminator field, taken over from the base.
   */
  declare discriminatorField?: string;
  /**
   * The discriminator value, taken over from the base.
   */
  declare discriminatorValue?: string;

  /**
   * Returns whether this type is the given type or extends it through its
   * base chain.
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
   * Exports the type as a plain schema object, with the base referenced by
   * name and the field selection (`pick`, `omit`, `partial`, `required`).
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MappedType {
    const superJson = super.toJSON(options);
    const baseName = this.base
      ? this.node.getDataTypeNameWithNs(this.base)
      : undefined;
    return omitUndefined<OpraSchema.MappedType>({
      ...superJson,
      base: baseName ? baseName : this.base.toJSON(options),
      kind: this.kind as any,
      pick: this.pick,
      omit: this.omit,
      partial: this.partial,
      required: this.required,
      discriminatorField: this.discriminatorField,
      discriminatorValue: this.discriminatorValue,
    });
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

MappedType.prototype = MappedTypeClass.prototype;
MappedType._applyMixin = () => undefined;
