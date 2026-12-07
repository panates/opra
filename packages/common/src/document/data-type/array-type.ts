import 'reflect-metadata';
import { omitUndefined } from '@jsopen/objects';
import type { Combine, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { type Validator, vg } from 'valgen';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import type { DocumentElement } from '../common/document-element.js';
import type { DocumentInitContext } from '../common/document-init-context.js';
import { DATATYPE_METADATA, DECORATOR } from '../constants.js';
import type { ComplexType } from './complex-type.js';
import { DataType } from './data-type.js';
import { EnumType } from './enum-type.js';
import type { MappedType } from './mapped-type.js';
import type { MixinType } from './mixin-type.js';
import type { SimpleType } from './simple-type.js';
import type { UnionType } from './union-type.js';

/**
 * Types used by {@link ArrayType}.
 */
export namespace ArrayType {
  /**
   * Metadata of an array type, as stored by the `ArrayType()` factory.
   */
  export interface Metadata extends Combine<
    {
      kind: OpraSchema.ArrayType.Kind;
      name?: string;
      type: Type;
    },
    DataType.Metadata,
    OpraSchema.ArrayType
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      kind: OpraSchema.ArrayType.Kind;
      type:
        | ArrayType
        | ComplexType
        | EnumType
        | MappedType
        | MixinType
        | SimpleType
        | UnionType;
      ctor?: Type;
    },
    DataType.InitArguments,
    ArrayType.Metadata
  > {}

  /**
   * Options of the `ArrayType()` factory: `minOccurs` and `maxOccurs` (the
   * minimum and maximum number of items), plus the common data type options
   * such as `name` and `description`.
   */
  export interface Options extends Combine<
    Pick<OpraSchema.ArrayType, 'minOccurs' | 'maxOccurs'>,
    DataType.Options
  > {}
}

/**
 * The static side of {@link ArrayType}: its constructor and its factory
 * call signature.
 */
export interface ArrayTypeStatic {
  /**
   * Constructs a new instance. Array types are created by
   * `ApiDocumentFactory` while a document is built; get them from the
   * document instead of constructing them.
   *
   * @param owner - The element that owns the type.
   * @param args - The init arguments.
   */
  new (owner: DocumentElement, args: ArrayType.InitArguments): ArrayType;

  /**
   * Creates a class that declares an array of the given element type. Use
   * the result as a field, parameter, body or response type; it becomes an
   * `ArrayType` instance when the document is built.
   *
   * @param type - The element type: a type name, a decorated class, an enum
   *   object or another data type source.
   * @param options - `minOccurs`, `maxOccurs` and common type options.
   * @returns A class carrying the array type metadata.
   *
   * @example
   * ```ts
   * @ApiField({ type: ArrayType(Address, { minOccurs: 1, maxOccurs: 5 }) })
   * declare addresses: Address[];
   * ```
   */
  (
    type: string | Type | EnumType.EnumObject | object,
    options?: ArrayType.Options,
  ): Type;

  prototype: ArrayType;
}

/**
 * A data type that wraps one element type and describes an array of it.
 *
 * @remarks
 * `ArrayType()` called as a function returns a class carrying the array
 * metadata; the `ArrayType` instance is created when the document is
 * built.
 */
export interface ArrayType extends ArrayTypeClass {}

export const ArrayType = function (this: ArrayType, ...args: any[]) {
  // ArrayType factory
  if (!this) {
    return ArrayType[DECORATOR].apply(undefined, args);
  }
  // Constructor
  const [owner, initArgs, context] = args as [
    DocumentElement,
    ArrayType.InitArguments,
    DocumentInitContext | undefined,
  ];
  DataType.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  _this.kind = OpraSchema.ArrayType.Kind;
  _this.type = initArgs.type;
  _this.minOccurs = initArgs.minOccurs;
  _this.maxOccurs = initArgs.maxOccurs;
} as ArrayTypeStatic;

class ArrayTypeClass extends DataType {
  declare readonly kind: OpraSchema.ArrayType.Kind;
  /**
   * The element type.
   */
  declare readonly type:
    | ComplexType
    | MixinType
    | MappedType
    | SimpleType
    | UnionType
    | EnumType
    | ArrayType;
  /**
   * The minimum number of items.
   */
  declare readonly minOccurs?: number;
  /**
   * The maximum number of items.
   */
  declare readonly maxOccurs?: number;

  /**
   * Exports the type as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.ArrayType {
    const superJson = super.toJSON(options);
    const typeName = this.node.getDataTypeNameWithNs(this.type);
    return omitUndefined<OpraSchema.ArrayType>({
      ...superJson,
      kind: this.kind as any,
      type: typeName ? typeName : this.type.toJSON(options),
      minOccurs: this.minOccurs,
      maxOccurs: this.maxOccurs,
    });
  }

  /**
   * Generates a valgen validator for arrays: the element codec wrapped in
   * an array validator, followed by the `minOccurs` and `maxOccurs` length
   * checks.
   *
   * @param codec - `'decode'` for input, `'encode'` for output.
   * @param options - Codec options, passed to the element codec.
   * @param properties - Constraint properties passed to the element codec.
   * @returns The validator.
   */
  generateCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
    properties?: object,
  ): Validator {
    let fn = this.type.generateCodec(codec, options, properties);
    fn = vg.isArray(fn);
    const fns: any[] = [];
    if (this.minOccurs) fns.push(vg.lengthMin(this.minOccurs));
    if (this.maxOccurs) fns.push(vg.lengthMax(this.maxOccurs));
    if (fns.length > 0) return vg.pipe([fn, ...fns], { returnIndex: 0 });
    return fn;
  }

  /**
   * Always returns `false`; array types do not take part in inheritance.
   */
  extendsFrom(): boolean {
    return false;
  }

  protected _locateBase(): ArrayType | undefined {
    return;
  }
}

ArrayType.prototype = ArrayTypeClass.prototype;
ArrayType[DECORATOR] = ArrayTypeFactory;

function ArrayTypeFactory(clasRefs: Type, options?: ArrayType.Options): Type {
  class ArrayClass {}

  const metadata: ArrayType.Metadata = {
    ...options,
    kind: OpraSchema.ArrayType.Kind,
    type: clasRefs,
  };
  Reflect.defineMetadata(DATATYPE_METADATA, metadata, ArrayClass);
  return ArrayClass as any;
}
