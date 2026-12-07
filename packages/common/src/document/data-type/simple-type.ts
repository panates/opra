import 'reflect-metadata';
import { omitUndefined } from '@jsopen/objects';
import type { Combine, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { isAny, type Validator } from 'valgen';
import { cloneObject } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import type { DocumentElement } from '../common/document-element.js';
import { DocumentInitContext } from '../common/document-init-context.js';
import { applyTranslations } from '../common/translate-doc.js';
import { DECORATOR } from '../constants.js';
import {
  AttributeDecoratorFactory,
  SimpleTypeDecoratorFactory,
} from '../decorators/simple-type.decorator.js';
import { DataType } from './data-type.js';

/**
 * Types used by {@link SimpleType}.
 */
export namespace SimpleType {
  /**
   * Metadata of a simple type, as stored by the `SimpleType()` decorator.
   */
  export interface Metadata extends Combine<
    {
      kind: OpraSchema.SimpleType.Kind;
    },
    DataType.Metadata,
    OpraSchema.SimpleType
  > {}

  /**
   * Options of the `SimpleType()` decorator.
   */
  export interface Options extends Combine<
    Pick<OpraSchema.SimpleType, 'nameMappings'>,
    DataType.Options
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      kind: OpraSchema.SimpleType.Kind;
      base?: SimpleType;
      ctor?: Type;
      properties?: object;
      designType?: boolean;
      generateDecoder?: SimpleType.ValidatorGenerator;
      generateEncoder?: SimpleType.ValidatorGenerator;
    },
    DataType.InitArguments,
    SimpleType.Metadata
  > {}

  /**
   * A constraint parameter a simple type accepts, such as `minLength` of
   * `string`. Declared with `SimpleType.Attribute()`; codec generators read
   * the values from `properties`.
   */
  export interface Attribute extends OpraSchema.Attribute {}

  /**
   * A function that generates the decoder or encoder of a simple type from
   * its constraint properties.
   */
  export type ValidatorGenerator = (
    properties: Record<string, any>,
    args: {
      dataType: SimpleType;
      element: DocumentElement;
      scope?: string;
    },
  ) => Validator;
}

/**
 * The static side of {@link SimpleType}: its constructor, its use as a
 * class decorator, and the `Attribute()` property decorator.
 */
export interface SimpleTypeStatic extends SimpleTypeDecoratorFactory {
  /**
   * Constructs a new instance. Simple types are created by
   * `ApiDocumentFactory` while a document is built; get them from the
   * document instead of constructing them.
   *
   * @param owner - The element that owns the type.
   * @param initArgs - The init arguments.
   * @param context - The init context that collects errors.
   * @throws `TypeError` if an attribute overwrites a sealed attribute of the
   *   base type.
   */
  new (
    owner: DocumentElement,
    initArgs: SimpleType.InitArguments,
    context?: DocumentInitContext,
  ): SimpleType;

  prototype: SimpleType;

  /**
   * Property decorator that declares a constraint attribute of a simple
   * type class.
   */
  Attribute: AttributeDecoratorFactory;
}

/**
 * A scalar (leaf) data type, such as `string`, `integer` or `email`. The
 * built-in types are simple types; a custom simple type extends one of
 * them. Constraint values (such as `minLength`) are kept in `properties`
 * and passed to the decoder and encoder generators.
 *
 * @remarks
 * Declare a simple type by decorating a class with `SimpleType()`. At run
 * time, get the `SimpleType` instance from the document (for example
 * `document.node.getSimpleType('email')`).
 */
export interface SimpleType extends SimpleTypeClass {}

export const SimpleType = function (this: SimpleType | void, ...args: any[]) {
  // Decorator
  if (!this) return SimpleType[DECORATOR](...args);
  // Constructor
  const [owner, initArgs, context] = args as [
    DocumentElement,
    SimpleType.InitArguments,
    DocumentInitContext | undefined,
  ];
  DataType.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  _this.kind = OpraSchema.SimpleType.Kind;
  if (initArgs.base) {
    // noinspection SuspiciousTypeOfGuard
    if (!(initArgs.base instanceof SimpleType)) {
      throw new TypeError(
        `"${(initArgs.base as DataType).kind}" can't be set as base for a "${this.kind}"`,
      );
    }
    _this.base = initArgs.base;
  }

  _this.properties = initArgs.properties;
  _this.ownNameMappings = { ...initArgs.nameMappings };
  _this.nameMappings = {
    ..._this.base?.nameMappings,
    ...initArgs.nameMappings,
  };
  _this.ownAttributes = cloneObject(initArgs.attributes || {});
  _this.attributes = _this.base ? cloneObject(_this.base.attributes) : {};
  if (_this.ownAttributes) {
    for (const [k, el] of Object.entries(_this.ownAttributes)) {
      if (_this.attributes[k]?.sealed)
        throw new TypeError(`Sealed attribute "${k}" can not be overwritten`);
      _this.attributes[k] = el;
    }
  }
  (_this as any)._generateDecoder = initArgs.generateDecoder;
  (_this as any)._generateEncoder = initArgs.generateEncoder;
} as SimpleTypeStatic;

abstract class SimpleTypeClass extends DataType {
  declare readonly kind: OpraSchema.SimpleType.Kind;
  /**
   * The simple type this type extends.
   */
  declare readonly base?: SimpleType;
  /**
   * The constraint attributes the type accepts, including the ones
   * inherited from `base`.
   */
  declare readonly attributes: Record<string, SimpleType.Attribute>;
  /**
   * The names of the type in other languages (for example `js`, `json`),
   * including the ones inherited from `base`.
   */
  declare readonly nameMappings: Record<string, string>;
  /**
   * The attributes declared on this type itself.
   */
  declare readonly ownAttributes: Record<string, SimpleType.Attribute>;
  /**
   * The name mappings declared on this type itself.
   */
  declare readonly ownNameMappings: Record<string, string>;
  /**
   * Generates the decoder from the constraint properties.
   */
  protected _generateDecoder?: SimpleType.ValidatorGenerator;
  /**
   * Generates the encoder from the constraint properties.
   */
  protected _generateEncoder?: SimpleType.ValidatorGenerator;
  /**
   * The constraint values of the type (for example `{ minLength: 3 }`),
   * passed to the codec generators.
   */
  properties?: any;

  /**
   * Returns an inline variant of this type with the given constraint
   * properties. The given object is linked to this type through its
   * prototype, so every other member is inherited.
   *
   * @param properties - The properties to override. The object itself is
   *   changed and returned.
   * @returns The variant.
   */
  extend<T>(properties: Partial<T>): SimpleType & T {
    Object.setPrototypeOf(properties, this);
    return properties as any;
  }

  /**
   * Returns whether this type is the given simple type or extends it
   * through its base chain.
   *
   * @param baseType - A `DataType`, a type name or a class.
   * @returns `false` if the given type is not a simple type.
   * @throws `TypeError` if a name or class does not resolve to a type.
   */
  extendsFrom(baseType: DataType | string | Type | object): boolean {
    if (!(baseType instanceof DataType))
      baseType = this.node.getDataType(baseType);
    if (!(baseType instanceof SimpleType)) return false;
    if (baseType === this) return true;
    return !!this.base?.extendsFrom(baseType);
  }

  /**
   * Generates a valgen validator for values of this type. The decoder or
   * encoder generator of this type is used, or the one of its base; when
   * there is none, the validator accepts any value (`isAny`).
   *
   * @typeParam T - The shape of the constraint properties.
   * @param codec - `'decode'` for input, `'encode'` for output.
   * @param options - Codec options. `documentElement` and `scope` are passed
   *   to the generator.
   * @param properties - Constraint properties merged over `this.properties`.
   * @returns The validator.
   *
   * @example
   * ```ts
   * const stringType = document.node.getSimpleType('string');
   * const decode = stringType.generateCodec('decode', null, {
   *   minLength: 3,
   *   maxLength: 20,
   * });
   * decode('abc'); // 'abc'
   * ```
   */
  generateCodec<T extends Record<string, any> | object = object>(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions | null,
    properties?: Partial<T>,
  ): Validator {
    const prop = {
      ...this.properties,
      ...properties,
    };
    if (codec === 'decode') {
      let t: SimpleType | undefined = this;
      while (t) {
        if (t._generateDecoder)
          return t._generateDecoder(prop, {
            dataType: this,
            element: options?.documentElement || this.owner,
            scope: options?.scope,
          });
        t = this.base;
      }
      return isAny;
    }
    let t: SimpleType | undefined = this;
    while (t) {
      if (t._generateEncoder)
        return t._generateEncoder(prop, {
          dataType: this,
          element: options?.documentElement || this.owner,
          scope: options?.scope,
        });
      t = this.base;
    }
    return isAny;
  }

  /**
   * Exports the type as a plain schema object, with own attributes, own
   * name mappings and properties.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.SimpleType {
    const superJson = super.toJSON(options);
    const baseName = this.base
      ? this.node.getDataTypeNameWithNs(this.base)
      : undefined;
    const attributes = omitUndefined<any>(this.ownAttributes);
    // An attribute's own `description` is prose like any other — keyed
    // under this type, one level down (`attributes.<name>.description`).
    for (const [key, attr] of Object.entries<any>(attributes)) {
      if (attr && typeof attr === 'object') {
        applyTranslations(
          this,
          attr,
          options,
          ['description'],
          ['attributes', key],
        );
      }
    }
    let properties: any;
    if (this.properties && typeof this.properties.toJSON === 'function') {
      properties = this.properties.toJSON(this.properties, this.owner, options);
    } else properties = this.properties ? cloneObject(this.properties) : {};
    const out: OpraSchema.SimpleType = {
      ...superJson,
      kind: this.kind,
      base: baseName,
      attributes:
        attributes && Object.keys(attributes).length ? attributes : undefined,
      properties: Object.keys(properties).length ? properties : undefined,
    };
    if (Object.keys(this.ownNameMappings).length)
      out.nameMappings = { ...this.ownNameMappings };
    return omitUndefined(out, true);
  }

  protected _locateBase(
    callback: (base: SimpleType) => boolean,
  ): SimpleType | undefined {
    if (!this.base) return;
    if (callback(this.base)) return this.base;
    if ((this.base as any)._locateBase)
      return (this.base as any)._locateBase(callback);
  }
}

SimpleType.prototype = SimpleTypeClass.prototype;
Object.assign(SimpleType, SimpleTypeDecoratorFactory);
SimpleType[DECORATOR] = SimpleTypeDecoratorFactory;
SimpleType.Attribute = AttributeDecoratorFactory;
