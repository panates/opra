import 'reflect-metadata';
import { omitUndefined } from '@jsopen/objects';
import type { Class, Combine, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import {
  inheritPropertyInitializers,
  mergePrototype,
} from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import type { DocumentElement } from '../common/document-element.js';
import type { DocumentInitContext } from '../common/document-init-context.js';
import { DATATYPE_METADATA, DECORATOR } from '../constants.js';
import { ApiField } from './api-field.js';
import type { ComplexType } from './complex-type.js';
import { ComplexTypeBase } from './complex-type-base.js';
import { DataType } from './data-type.js';
import type { MappedType } from './mapped-type.js';

/**
 * Types used by {@link MixinType}.
 */
export namespace MixinType {
  /**
   * Metadata of a mixin type, as stored by the `MixinType()` factory.
   */
  export interface Metadata extends Combine<
    {
      kind: OpraSchema.MixinType.Kind;
      name?: string;
      types: Type[];
    },
    DataType.Metadata,
    Pick<ComplexType.Metadata, 'additionalFields'>,
    OpraSchema.MixinType
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      kind: OpraSchema.MixinType.Kind;
      types: (ComplexType | MappedType | MixinType)[];
      ctor?: Type;
    },
    DataType.InitArguments,
    MixinType.Metadata
  > {}
}

/**
 * The static side of {@link MixinType}: its constructor and its factory
 * call signatures.
 */
export interface MixinTypeStatic {
  /**
   * Constructs a new instance. Mixin types are created by
   * `ApiDocumentFactory` while a document is built; get them from the
   * document instead of constructing them.
   *
   * @param owner - The element that owns the type.
   * @param args - The init arguments.
   */
  new (owner: DocumentElement, args: MixinType.InitArguments): MixinType;

  /**
   * Creates a class that mixes the fields of the given types into one flat
   * field map. Use it as a base class of a `ComplexType()` class, or as a
   * body or response type; it becomes a `MixinType` when the document is
   * built.
   *
   * @param types - The complex, mapped or mixin type classes. `undefined`
   *   items are skipped; when only one class is left, it is returned as is.
   * @param options - Type options, such as `name` and `description`.
   * @returns The new class. It inherits the property initializers and
   *   prototype methods of every given class.
   * @throws `TypeError` if no class is given, or a class is not a complex,
   *   mapped or mixin type.
   *
   * @example
   * ```ts
   * @ComplexType()
   * class Customer extends MixinType([Person, Record, AuditInfo]) {
   *   @ApiField()
   *   declare customerNo: string;
   * }
   * ```
   */ <A1 extends any[], I1, S1, A2 extends any[], I2, S2>(
    types: [Class<A1, I1, S1>, Class<A2, I2, S2>],
    options?: DataType.Options,
  ): Class<any[], I1 & I2, S1 & S2>;

  /**
   * Creates a class that mixes the fields of the given types. See the
   * two-type overload.
   *
   * @param types - The complex, mapped or mixin type classes.
   * @param options - Type options, such as `name` and `description`.
   * @returns The new class.
   */ <
    A1 extends any[],
    I1,
    S1,
    A2 extends any[],
    I2,
    S2,
    A3 extends any[],
    I3,
    S3,
  >(
    types: [Class<A1, I1, S1>, Class<A2, I2, S2>, Class<A3, I3, S3>],
    options?: DataType.Options,
  ): Class<any[], I1 & I2 & I3, S1 & S2 & S3>;

  /**
   * Creates a class that mixes the fields of the given types. See the
   * two-type overload.
   *
   * @param types - The complex, mapped or mixin type classes.
   * @param options - Type options, such as `name` and `description`.
   * @returns The new class.
   */ <
    A1 extends any[],
    I1,
    S1,
    A2 extends any[],
    I2,
    S2,
    A3 extends any[],
    I3,
    S3,
    A4 extends any[],
    I4,
    S4,
  >(
    types: [
      Class<A1, I1, S1>,
      Class<A2, I2, S2>,
      Class<A3, I3, S3>,
      Class<A4, I4, S4>,
    ],
    options?: DataType.Options,
  ): Class<any[], I1 & I2 & I3 & I4, S1 & S2 & S3 & S4>;

  /**
   * Creates a class that mixes the fields of the given types. See the
   * two-type overload.
   *
   * @param types - The complex, mapped or mixin type classes.
   * @param options - Type options, such as `name` and `description`.
   * @returns The new class.
   */ <
    A1 extends any[],
    I1,
    S1,
    A2 extends any[],
    I2,
    S2,
    A3 extends any[],
    I3,
    S3,
    A4 extends any[],
    I4,
    S4,
    A5 extends any[],
    I5,
    S5,
  >(
    types: [
      Class<A1, I1, S1>,
      Class<A2, I2, S2>,
      Class<A3, I3, S3>,
      Class<A4, I4, S4>,
      Class<A5, I5, S5>,
    ],
    options?: DataType.Options,
  ): Class<any[], I1 & I2 & I3 & I4 & I5, S1 & S2 & S3 & S4 & S5>;

  prototype: MixinType;
}

/**
 * An object type that merges the fields of several complex, mapped or mixin
 * types into one flat field map.
 *
 * @remarks
 * The constituents are merged in declaration order:
 *
 * - When two constituents have a field with the same name, the last one
 *   wins.
 *
 * - `keyField` is taken from the last constituent that has one.
 *
 * - `additionalFields` is `true` if any constituent allows additional
 *   fields; otherwise it is the first other setting found.
 */
export interface MixinType extends MixinTypeClass {}

export const MixinType = function (this: MixinType, ...args: any[]) {
  // MixinType factory
  if (!this) {
    return MixinType[DECORATOR].apply(undefined, args);
  }
  // Constructor
  const [owner, initArgs, context] = args as [
    DocumentElement,
    MixinType.InitArguments,
    DocumentInitContext | undefined,
  ];
  ComplexTypeBase.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  _this.kind = OpraSchema.MixinType.Kind;
  _this.types = [];
  for (const base of initArgs.types) {
    if (_this.additionalFields !== true) {
      if (base.additionalFields === true) _this.additionalFields = true;
      else if (!_this.additionalFields)
        _this.additionalFields = base.additionalFields;
    }
    for (const v of base.fields('*')) {
      const field = new ApiField(this, v);
      (_this as any)._fields.set(field.name, field);
    }
    _this.types.push(base);
    if (base.keyField) _this.keyField = base.keyField;
  }
} as MixinTypeStatic;

class MixinTypeClass extends ComplexTypeBase {
  declare readonly kind: OpraSchema.MixinType.Kind;
  /**
   * The constituent types, in declaration order.
   */
  declare readonly types: (ComplexType | MixinType | MappedType)[];

  /**
   * Returns whether this type is the given type, or any constituent is or
   * extends it.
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
    for (const t of this.types) {
      if (t.extendsFrom(baseType)) return true;
    }
    return false;
  }

  /**
   * Exports the type as a plain schema object, with the constituents
   * referenced by name.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MixinType {
    const superJson = super.toJSON(options);
    return omitUndefined<OpraSchema.MixinType>({
      ...superJson,
      kind: this.kind as any,
      types: this.types.map(base => {
        const baseName = this.node.getDataTypeNameWithNs(base);
        return baseName ? baseName : base.toJSON(options);
      }),
    });
  }

  protected _locateBase(
    callback: (base: ComplexTypeBase) => boolean,
  ): ComplexTypeBase | undefined {
    for (const t of this.types) {
      if (callback(t)) return t;
      if ((t as any)._locateBase) {
        const x = (t as any)._locateBase(callback);
        if (x) return x;
      }
    }
  }
}

MixinType.prototype = MixinTypeClass.prototype;
MixinType[DECORATOR] = MixinTypeFactory;

function MixinTypeFactory(clasRefs: Type[], options?: DataType.Options): Type {
  // Filter undefined items
  clasRefs = clasRefs.filter(x => typeof x === 'function') as [Type];
  if (!clasRefs.length) throw new TypeError('No Class has been provided');
  if (clasRefs.length === 1) return clasRefs[0] as any;
  const className = clasRefs[0].name + 'Mixin';

  const MixinClass = {
    [className]: class {
      constructor() {
        for (const c of clasRefs) inheritPropertyInitializers(this, c);
      }
    },
  }[className];

  const metadata: MixinType.Metadata = {
    ...options,
    kind: OpraSchema.MixinType.Kind,
    types: [],
  };
  Reflect.defineMetadata(DATATYPE_METADATA, metadata, MixinClass);

  for (const c of clasRefs) {
    const itemMeta = Reflect.getMetadata(DATATYPE_METADATA, c);
    if (!(
      itemMeta &&
      (itemMeta.kind === OpraSchema.ComplexType.Kind ||
        itemMeta.kind === OpraSchema.MixinType.Kind ||
        itemMeta.kind === OpraSchema.MappedType.Kind)
    )) {
      throw new TypeError(
        `Class "${c.name}" is not a ${OpraSchema.ComplexType.Kind}, ${OpraSchema.MixinType.Kind} or ${OpraSchema.MappedType.Kind}`,
      );
    }
    metadata.types.push(c);
    mergePrototype(MixinClass.prototype, c.prototype);
  }

  return MixinClass as any;
}
