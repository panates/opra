import 'reflect-metadata';
import { omitUndefined } from '@jsopen/objects';
import { asMutable, type Combine, type Type } from 'ts-gems';
import { type Validator, validator, vg } from 'valgen';
import { cloneObject } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import type { DocumentElement } from '../common/document-element.js';
import { DocumentInitContext } from '../common/document-init-context.js';
import { applyTranslations } from '../common/translate-doc.js';
import { DATATYPE_METADATA, DECORATOR } from '../constants.js';
import { DataType } from './data-type.js';

/**
 * Types used by {@link EnumType}.
 */
export namespace EnumType {
  /**
   * An enum given as an object (for example a TypeScript `enum`). The
   * object values are the accepted values; the keys are recorded as their
   * aliases.
   */
  export type EnumObject = Record<string, string | number>;
  /**
   * An enum given as an array of accepted values.
   */
  export type EnumArray = readonly (string | number)[];

  /**
   * Metadata of an enum type, as stored by the `EnumType()` factory.
   */
  export interface Metadata extends Combine<
    {
      kind: OpraSchema.EnumType.Kind;
      base?: EnumObject | EnumArray | string;
      name: string;
    },
    DataType.Metadata,
    OpraSchema.EnumType
  > {}

  /**
   * Options of the `EnumType()` factory. `name` registers the type in the
   * document so that it can be referenced by name; `description` describes
   * it.
   *
   * @typeParam T - The enum object or array.
   * @typeParam Keys - The keys `meanings` accepts: the array items, or the
   *   object keys.
   */
  export interface Options<
    T,
    Keys extends string | number | symbol = T extends readonly any[]
      ? T[number]
      : keyof T,
  > extends Combine<
    {
      /**
       * A registered enum type this type extends, given by name or by its
       * source object or array. Its values are accepted too.
       */
      base?: EnumObject | EnumArray | string;
      /**
       * A description for each value, keyed by the array item or by the
       * object key.
       */
      meanings?: Record<Keys, string>;
    },
    DataType.Options
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      kind: OpraSchema.EnumType.Kind;
      base?: EnumType;
      instance?: object;
    },
    DataType.InitArguments,
    EnumType.Metadata
  > {}
}

/**
 * The static side of {@link EnumType}: its constructor and its factory call
 * signatures.
 */
export interface EnumTypeStatic {
  /**
   * Constructs a new instance. Enum types are created by
   * `ApiDocumentFactory` while a document is built; get them from the
   * document instead of constructing them.
   *
   * @param owner - The element that owns the type.
   * @param args - The init arguments.
   */
  new (owner: DocumentElement, args?: EnumType.InitArguments): EnumType;

  /**
   * Declares an enum object as an enum type and returns it. The returned
   * object is the source merged with `base` (base values first).
   *
   * @param enumSource - The enum object. Its values are the accepted
   *   values; numeric keys (the reverse mappings of a TypeScript numeric
   *   enum) are skipped.
   * @param base - An enum object whose entries are merged into the
   *   returned object.
   * @param options - Type options.
   * @throws `TypeError` if `base` is an array.
   */
  <T extends EnumType.EnumObject, B extends EnumType.EnumObject>(
    enumSource: T,
    base?: B,
    options?: EnumType.Options<T>,
  ): B & T;

  /**
   * Declares an enum array as an enum type. Returns a new array of the
   * `base` items followed by the source items.
   *
   * @param enumSource - The array of accepted values.
   * @param base - An array whose items are prepended to the result.
   * @param options - Type options.
   * @throws `TypeError` if `base` is not an array.
   */
  <T extends EnumType.EnumArray, B extends EnumType.EnumArray>(
    enumSource: T,
    base?: B,
    options?: EnumType.Options<T>,
  ): B & T;

  /**
   * Declares an enum object or array as an enum type and returns it. This
   * is a factory, not a decorator: use the returned value as a field,
   * parameter or response type, or list it in the `types` of the document.
   *
   * @param target - The enum object or array.
   * @param options - Type options.
   * @returns The given object or array, carrying the enum metadata.
   *
   * @example
   * ```ts
   * // From an array; `as const` keeps the literal item types
   * export const Gender = EnumType(['M', 'F', 'O'] as const, {
   *   name: 'Gender',
   *   meanings: { M: 'Male', F: 'Female', O: 'Other' },
   * });
   *
   * // From a TypeScript enum: the values are accepted, the keys are aliases
   * enum Status { Active = 'active', Passive = 'passive' }
   * EnumType(Status, { name: 'Status' });
   * ```
   */
  <T extends EnumType.EnumObject | EnumType.EnumArray>(
    target: T,
    options?: EnumType.Options<T>,
  ): T;
}

/**
 * A data type that accepts one of a fixed set of values.
 *
 * @remarks
 * `EnumType()` called as a function marks an enum object or array as an
 * enum type; the `EnumType` instance is created when the document is
 * built.
 */
export interface EnumType extends EnumTypeClass {}

export const EnumType = function (this: EnumType | void, ...args: any[]) {
  // Injector
  if (!this) return EnumType[DECORATOR].apply(undefined, args);
  // Constructor
  const [owner, initArgs, context] = args as [
    DocumentElement,
    EnumType.InitArguments,
    DocumentInitContext | undefined,
  ];
  DataType.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  _this.kind = OpraSchema.EnumType.Kind;
  if (initArgs.base) {
    // noinspection SuspiciousTypeOfGuard
    if (!(initArgs.base instanceof EnumType)) {
      throw new TypeError(
        `"${(initArgs.base as DataType).kind}" can't be set as base for a "${_this.kind}"`,
      );
    }
    _this.base = initArgs.base;
  }
  _this.instance = initArgs.instance;
  _this.ownAttributes = cloneObject(initArgs.attributes || {});
  _this.attributes = _this.base ? cloneObject(_this.base.attributes) : {};
  for (const [k, el] of Object.entries(_this.ownAttributes)) {
    _this.attributes[k] = el;
  }
} as EnumTypeStatic;

class EnumTypeClass extends DataType {
  declare readonly kind: OpraSchema.EnumType.Kind;
  /**
   * The enum type this type extends.
   */
  declare readonly base?: EnumType;
  /**
   * The enum object or array the type was created from.
   */
  declare readonly instance?: object;
  /**
   * The accepted values, each with its alias and description, including
   * the values inherited from `base`.
   */
  declare readonly attributes: Record<
    string | number,
    OpraSchema.EnumType.ValueInfo
  >;
  /**
   * The values declared on this type itself, without inherited ones.
   */
  declare readonly ownAttributes: Record<
    string | number,
    OpraSchema.EnumType.ValueInfo
  >;

  /**
   * Returns whether this type is the given enum type or extends it.
   *
   * @param baseType - A `DataType`, a type name or an enum object or array.
   * @throws `TypeError` if a name or object does not resolve to a type.
   */
  extendsFrom(baseType: DataType | string | Type | object): boolean {
    if (!(baseType instanceof DataType))
      baseType = this.node.getDataType(baseType);
    if (!(baseType instanceof EnumType)) return false;
    if (baseType === this) return true;
    return !!this.base?.extendsFrom(baseType);
  }

  /**
   * Generates a valgen validator that accepts only the values in
   * `attributes`.
   */
  generateCodec(): Validator {
    const numericKeys = new Set(
      Object.entries(this.attributes)
        .filter(([, info]) => info.type === 'number')
        .map(([key]) => key),
    );
    if (!numericKeys.size)
      return vg.isEnum(Object.keys(this.attributes) as any);
    /* valgen matches values strictly, so a number value is checked as the number */
    const isEnum = vg.isEnum(this.getValues() as any);
    // A number arrives as a string in a query or a header: it is turned into the number
    const toNumber = validator('enumValue', (input: any) =>
      typeof input === 'string' && numericKeys.has(input)
        ? Number(input)
        : input,
    );
    return vg.pipe([toNumber, isEnum]);
  }

  /**
   * Returns the value of an entry of `attributes`: a number for a value marked `type: 'number'`,
   * otherwise the key.
   *
   * @param key - The key of the entry.
   */
  getValue(key: string): string | number {
    return this.attributes[key]?.type === 'number' ? Number(key) : key;
  }

  /**
   * Returns the accepted values, numbers as numbers.
   */
  getValues(): (string | number)[] {
    return Object.keys(this.attributes).map(key => this.getValue(key));
  }

  /**
   * Exports the type as a plain schema object. Only own values are written;
   * the base is referenced by name.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.EnumType {
    const superJson = super.toJSON(options);
    const baseName = this.base
      ? this.node.getDataTypeNameWithNs(this.base)
      : undefined;
    const attributes = cloneObject(this.ownAttributes);
    if (options?.lang || options?.collect) {
      // Only each value's `description` is prose — the value keys
      // themselves are data and stay untouched.
      for (const [key, info] of Object.entries(attributes)) {
        applyTranslations(
          this,
          info as any,
          options,
          ['description'],
          ['values', key],
        );
      }
    }
    return omitUndefined<OpraSchema.EnumType>({
      ...superJson,
      kind: this.kind,
      base: baseName,
      attributes,
    });
  }

  protected _locateBase(
    callback: (base: EnumType) => boolean,
  ): EnumType | undefined {
    if (!this.base) return;
    if (callback(this.base)) return this.base;
    if ((this.base as any)._locateBase)
      return (this.base as any)._locateBase(callback);
  }
}

EnumType.prototype = EnumTypeClass.prototype;
Object.assign(EnumType, EnumTypeClass);

function EnumTypeFactory(enumSource: object, ...args: any[]) {
  const base = args.length >= 2 ? args[0] : undefined;
  const options = args.length >= 2 ? args[1] : args[0];
  let attributes: Record<string | number, OpraSchema.EnumType.ValueInfo> = {};
  let out = enumSource;
  if (Array.isArray(enumSource)) {
    if (base) {
      if (!Array.isArray(base))
        throw new TypeError(
          'Both "target" and "base" arguments should be array',
        );
      out = [...base, ...enumSource];
    }
    attributes = {};
    // Unlike an enum object, an array has no reverse mappings to skip: every item is a value
    enumSource.forEach(k => {
      const description = options?.meanings?.[k];
      attributes[k] = omitUndefined({
        description,
        type: typeof k === 'number' ? ('number' as const) : undefined,
      });
    });
  } else {
    if (base) {
      if (Array.isArray(base))
        throw new TypeError(
          'Both "target" and "base" arguments should be enum object',
        );
      out = { ...base, ...enumSource };
    }
    Object.keys(enumSource).forEach(k => {
      if (!isNaN(Number(k))) return;
      const description = options?.meanings?.[k];
      const value = enumSource[k];
      attributes[value] = omitUndefined({
        alias: k,
        description,
        type: typeof value === 'number' ? ('number' as const) : undefined,
      });
    });
  }
  const metadata: EnumType.Metadata = {
    kind: OpraSchema.EnumType.Kind,
    attributes,
    // The base given as the second argument is the base too, not only merged into the object
    base: options?.base ?? base,
    name: options?.name,
    description: options?.description,
  };
  Object.defineProperty(out, DATATYPE_METADATA, {
    value: metadata,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  return out;
}

EnumType.prototype = EnumTypeClass.prototype;
EnumType[DECORATOR] = EnumTypeFactory;
