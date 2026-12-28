import hashObject from 'object-hash';
import { asMutable, type StrictOmit, type Type } from 'ts-gems';
import { type Validator, validator, vg } from 'valgen';
import {
  FieldsProjection,
  parseFieldsProjection,
  ResponsiveMap,
} from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { DocumentElement } from '../common/document-element.js';
import { DocumentInitContext } from '../common/document-init-context.js';
import type { ApiField } from './api-field.js';
import type { ComplexType } from './complex-type.js';
import { DataType } from './data-type.js';

/**
 * The pattern one segment of a field path must match: an optional `+` or
 * `-` sign followed by the field name.
 */
export const FIELD_PATH_PATTERN = /^([+-])?([a-z$_][\w.]*)$/i;

/**
 * Constructor type of {@link ComplexTypeBase}.
 */
interface ComplexTypeBaseStatic {
  /**
   * Constructs a new instance.
   *
   * @param owner - The element that owns the type.
   * @param initArgs - The init arguments.
   * @param context - The init context that collects errors.
   */
  new (
    owner: DocumentElement,
    initArgs: DataType.InitArguments,
    context?: DocumentInitContext,
  ): ComplexTypeBase;

  prototype: ComplexTypeBase;
}

/**
 * The base of the object types `ComplexType`, `MappedType` and `MixinType`.
 * It holds the fields and the methods that list, find and parse them.
 */
export interface ComplexTypeBase extends ComplexTypeBaseClass {}

export const ComplexTypeBase = function (
  this: ComplexTypeBase | void,
  ...args: any[]
) {
  if (!this)
    throw new TypeError('"this" should be passed to call class constructor');
  // Constructor
  const [owner, initArgs, context] = args as [
    DocumentElement,
    ComplexType.InitArguments,
    DocumentInitContext | undefined,
  ];
  DataType.call(this, owner, initArgs, context);
  const _this = asMutable(this);
  (_this as any)._fields = new ResponsiveMap();
} as Function as ComplexTypeBaseStatic;

abstract class ComplexTypeBaseClass extends DataType {
  /**
   * The class the type was declared with. Decoded objects are created as
   * instances of it.
   */
  readonly ctor?: Type;
  declare protected _fields: ResponsiveMap<ApiField>;
  /**
   * How fields that are not declared are handled: `true` keeps them as
   * they are, a `DataType` validates each of them with that type, and
   * `['error']` or `['error', message]` rejects them. When `false` or
   * `undefined`, they are dropped.
   */
  readonly additionalFields?:
    boolean | DataType | ['error'] | ['error', string];
  /**
   * The name of the key field (the identifier) of the type.
   */
  readonly keyField?: OpraSchema.Field.Name;

  /**
   * Returns the number of fields.
   *
   * @param scope - Only fields available in this scope are included; `'*'`
   *   includes every field regardless of scope.
   */
  fieldCount(scope?: string): number {
    if (scope === '*') return this._fields.size;
    let count = 0;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    for (const i of this.fields(scope)) count++;
    return count;
  }

  /**
   * Iterates over the fields as `[name, field]` pairs.
   *
   * @param scope - Only fields available in this scope are included; `'*'`
   *   includes every field regardless of scope.
   */
  fieldEntries(scope?: string): IterableIterator<[string, ApiField]> {
    let iterator: IterableIterator<[string, ApiField]> | undefined =
      this._fields.entries();
    if (scope === '*') return iterator;
    let r: IteratorResult<[string, ApiField]>;
    return {
      next() {
        while (iterator) {
          r = iterator.next();
          if (r.done) break;
          if (r.value && r.value[1].inScope(scope)) break;
        }
        if (r.done) return { done: r.done, value: undefined };
        return {
          done: r.done,
          value: [r.value[0], r.value[1].forScope(scope)],
        };
      },
      return(value?: [string, ApiField]) {
        iterator = undefined;
        return { done: true, value };
      },
      [Symbol.iterator]() {
        return this;
      },
    };
  }

  /**
   * Iterates over the fields.
   *
   * @param scope - Only fields available in this scope are included; `'*'`
   *   includes every field regardless of scope.
   *
   * @example
   * ```ts
   * for (const field of customerType.fields('public')) {
   *   console.log(field.name, field.type.name);
   * }
   * ```
   */
  fields(scope?: string): IterableIterator<ApiField> {
    let iterator: IterableIterator<[string, ApiField]> | undefined =
      this.fieldEntries(scope);
    let r: IteratorResult<[string, ApiField]>;
    return {
      next() {
        if (!iterator) return { done: true, value: undefined };
        r = iterator!.next();
        return { done: r.done, value: r.value?.[1] };
      },
      return(value?: ApiField) {
        iterator = undefined;
        return { done: true, value };
      },
      [Symbol.iterator]() {
        return this;
      },
    };
  }

  /**
   * Iterates over the field names.
   *
   * @param scope - Only fields available in this scope are included; `'*'`
   *   includes every field regardless of scope.
   */
  fieldNames(scope?: string): IterableIterator<string> {
    if (scope === '*') return this._fields.keys();
    let iterator: IterableIterator<[string, ApiField]> | undefined =
      this.fieldEntries(scope);
    let r: IteratorResult<[string, ApiField]>;
    return {
      next() {
        if (!iterator) return { done: true, value: undefined };
        r = iterator!.next();
        return { done: r.done, value: r.value?.[0] };
      },
      return(value?: string) {
        iterator = undefined;
        return { done: true, value };
      },
      [Symbol.iterator]() {
        return this;
      },
    };
  }

  /**
   * Finds a field by name, or by a dot-separated path into nested complex
   * fields (`address.city`). Names are matched case-insensitively.
   *
   * @param nameOrPath - The field name or path.
   * @param scope - The field must be available in this scope; `'*'`
   *   ignores scopes.
   * @returns The field, or `undefined` if there is no field with that name
   *   in the scope.
   * @throws `Error` or `TypeError` if a path segment before the last one
   *   cannot be resolved.
   */
  findField(nameOrPath: string, scope?: string | '*'): ApiField | undefined {
    if (nameOrPath.includes('.')) {
      const fieldPath = this.parseFieldPath(nameOrPath, { scope });
      if (fieldPath.length === 0)
        throw new Error(
          `Field "${nameOrPath}" does not exist in scope "${scope}"`,
        );
      const lastItem = fieldPath.pop();
      return lastItem?.field;
    }
    const field = this._fields.get(nameOrPath);
    if (field && field.inScope(scope)) return field.forScope(scope);
  }

  /**
   * Returns a field by name or dot-separated path, like `findField()`, but
   * throws when it is not found.
   *
   * @param nameOrPath - The field name or path.
   * @param scope - The field must be available in this scope.
   * @returns The field.
   * @throws `Error` if the field does not exist or is not available in the
   *   scope.
   */
  getField(nameOrPath: string, scope?: string): ApiField {
    const field = this.findField(nameOrPath, '*');
    if (field && !field.inScope(scope))
      throw new Error(
        `Field "${nameOrPath}" does not exist in scope "${scope || 'null'}"`,
      );
    if (!field) {
      throw new Error(`Field (${nameOrPath}) does not exist`);
    }
    return field.forScope(scope);
  }

  /**
   * Parses a dot-separated field path and resolves each segment to its
   * field and data type.
   *
   * @param fieldPath - The path, such as `address.city`. A segment can
   *   start with a `+` or `-` sign.
   * @param options - `allowSigns`: `'first'` keeps the sign of the first
   *   segment only, `'each'` keeps the sign of every segment; otherwise
   *   signs are dropped. `scope`: fields must be available in this scope.
   * @returns One item per segment.
   * @throws `TypeError` if a segment is not a valid name or a non-complex
   *   field has child segments.
   * @throws `Error` if a field is unknown and the type does not accept
   *   additional fields.
   *
   * @example
   * ```ts
   * const path = customerType.parseFieldPath('-address.city', {
   *   allowSigns: 'first',
   * });
   * // [{ fieldName: 'address', sign: '-', ... }, { fieldName: 'city', ... }]
   * ```
   */
  parseFieldPath(
    fieldPath: string,
    options?: {
      allowSigns?: 'first' | 'each';
      scope?: string | '*';
    },
  ): ComplexType.ParsedFieldPath[] {
    let dataType: DataType | undefined = this;
    let field: ApiField | undefined;
    const arr = fieldPath.split('.');
    const len = arr.length;
    const out: ComplexType.ParsedFieldPath[] = [];
    const objectType = this.owner.node.getDataType('object');
    const allowSigns = options?.allowSigns;
    const getStrPath = () => out.map(x => x.fieldName).join('.');

    for (let i = 0; i < len; i++) {
      const item: ComplexType.ParsedFieldPath = {
        fieldName: arr[i],
        dataType: objectType,
      };
      out.push(item);

      const m = FIELD_PATH_PATTERN.exec(arr[i]);
      if (!m) throw new TypeError(`Invalid field name (${getStrPath()})`);
      if (m[1]) {
        if ((i === 0 && allowSigns === 'first') || allowSigns === 'each')
          item.sign = m[1] as any;
        item.fieldName = m[2];
      }

      if (dataType) {
        if (dataType instanceof ComplexTypeBase) {
          field = dataType.findField(item.fieldName, options?.scope);
          if (field) {
            item.fieldName = field.name;
            item.field = field;
            item.dataType = field.type;
            dataType = field.type;
            continue;
          }
          if (dataType.additionalFields === true) {
            item.additionalField = true;
            item.dataType = objectType;
            dataType = undefined;
            continue;
          }
          if (dataType.additionalFields instanceof DataType) {
            item.additionalField = true;
            item.dataType = dataType.additionalFields;
            dataType = dataType.additionalFields;
            continue;
          }
          throw new Error(
            `Unknown field (${out.map(x => x.fieldName).join('.')})`,
          );
        }
        throw new TypeError(
          `"${out.map(x => x.fieldName).join('.')}" field is not a complex type and has no child fields`,
        );
      }
      item.additionalField = true;
      item.dataType = objectType;
    }
    return out;
  }

  /**
   * Parses a field path and returns it with each name written as declared
   * (the declared case), keeping the signs allowed by `allowSigns`.
   *
   * @param fieldPath - The path, such as `Address.CITY`.
   * @param options - The same options as `parseFieldPath()`.
   * @returns The normalized path, such as `address.city`.
   * @throws The errors `parseFieldPath()` throws.
   */
  normalizeFieldPath(
    fieldPath: string,
    options?: {
      allowSigns?: 'first' | 'each';
      scope?: string;
    },
  ): string {
    return this.parseFieldPath(fieldPath, options)
      .map(x => (x.sign || '') + x.fieldName)
      .join('.');
  }

  /**
   * Generates a valgen validator for objects of this type. Each field is
   * converted by its own codec; required fields must be present unless
   * `options.partial` is set.
   *
   * @param codec - `'decode'` for incoming data (input), `'encode'` for
   *   outgoing data (output).
   * @param options - Codec options.
   * @returns The validator.
   *
   * @example
   * ```ts
   * const decode = customerType.generateCodec('decode', {
   *   partial: true,
   *   ignoreReadonlyFields: true,
   * });
   * const customer = decode(input); // throws on invalid input
   * ```
   */
  generateCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
  ): Validator {
    const context: GenerateCodecContext = (options as any)?.cache
      ? (options as GenerateCodecContext)
      : {
          ...options,
          projection: Array.isArray(options?.projection)
            ? parseFieldsProjection(options.projection)
            : options?.projection,
          currentPath: '',
        };

    const schema = this._generateSchema(codec, context);

    let additionalFields: any;
    if (this.additionalFields instanceof DataType) {
      additionalFields = this.additionalFields.generateCodec(codec, options);
    } else if (typeof this.additionalFields === 'boolean')
      additionalFields = this.additionalFields;
    else if (Array.isArray(this.additionalFields)) {
      if (this.additionalFields.length < 2) additionalFields = 'error';
      else {
        const message = this.additionalFields[1] as string;
        additionalFields = validator((input, ctx, _this) =>
          ctx.fail(_this, message, input),
        );
      }
    }

    const fn = vg.isObject(schema, {
      ctor: this.name === 'object' ? Object : this.ctor,
      additionalFields,
      name: this.name,
      coerce: true,
      caseInSensitive: options?.caseInSensitive,
      onFail: options?.onFail,
    });
    return fn;
  }

  /**
   * Builds the valgen object schema with one rule per field.
   *
   * @param codec - `'decode'` or `'encode'`.
   * @param context - The codec options and generation state.
   */
  protected _generateSchema(
    codec: 'encode' | 'decode',
    context: GenerateCodecContext,
  ): vg.isObject.Schema {
    context.fieldCache = context.fieldCache || new Map();
    const schema: vg.isObject.Schema = {};
    const { currentPath, projection } = context;
    const pickList = !!(
      projection && Object.values(projection).find(p => !p.sign)
    );
    // Process fields
    let fieldName: string;
    for (const baseField of this.fields('*')) {
      /* Ignore field if required scope(s) do not match field scopes */
      if (!baseField.inScope(context.scope)) {
        schema[baseField.name] = vg.isUndefined({ coerce: true });
        continue;
      }
      /* The field as seen in the scope, with a matching Override() applied */
      const field = baseField.forScope(context.scope);
      if (
        !(context.keepKeyFields && this.keyField) &&
        /* Ignore field if readonly and ignoreReadonlyFields option true */
        ((context.ignoreReadonlyFields && field.readonly) ||
          /* Ignore field if writeonly and ignoreWriteonlyFields option true */
          (context.ignoreWriteonlyFields && field.writeonly))
      ) {
        schema[field.name] = vg.isUndefined({ coerce: true });
        continue;
      }
      fieldName = field.name;
      let p: any;
      if (projection !== '*') {
        p = projection?.[fieldName.toLowerCase()];
        if (
          /* Ignore if field is omitted */
          p?.sign === '-' ||
          /* Ignore if default fields ignored and field is not in projection */
          (pickList && !p) ||
          /* Ignore if default fields enabled and fields is exclusive */
          (!pickList && field.exclusive && !p)
        ) {
          schema[field.name] = vg.isUndefined({ coerce: true });
          continue;
        }
      }
      const subProjection =
        typeof projection === 'object'
          ? projection[fieldName]?.projection || '*'
          : projection;
      let cacheItem = context.fieldCache.get(field);
      const cacheKey =
        typeof subProjection === 'string'
          ? subProjection
          : hashObject(subProjection || {});
      if (!cacheItem) {
        cacheItem = {};
        context.fieldCache.set(field, cacheItem);
      }
      const defaultGenerator = (): Validator => {
        const cached = cacheItem[cacheKey];
        if (cached) return cached;
        /* In progress: the type refers to itself. The codec being generated
         * is looked up when the rule runs, so it applies at every depth */
        if (cached === null) return recursiveRule(() => cacheItem[cacheKey]!);
        cacheItem[cacheKey] = null;
        const xfn = field.generateCodec(codec, {
          ...context,
          partial: context.partial === 'deep' ? context.partial : undefined,
          projection: subProjection,
          currentPath: currentPath + (currentPath ? '.' : '') + fieldName,
        } as GenerateCodecContext);
        cacheItem[cacheKey] = xfn;
        return xfn;
      };
      const fn = context.fieldHook
        ? context.fieldHook(field, context.currentPath, defaultGenerator)
        : defaultGenerator();
      schema[fieldName] =
        context.partial || !(field.required || fn.id === 'required')
          ? optionalRule(fn, context)
          : fn.id === 'required'
            ? fn
            : vg.required(fn);
    }
    if (context.allowPatchOperators) {
      schema._$pull = vg.optional(vg.isAny());
      schema._$push = vg.optional(vg.isAny());
    }
    return schema;
  }
}

ComplexTypeBase.prototype = ComplexTypeBaseClass.prototype;

/** Runs a codec that is still being generated when the rule is built. A value
 *  that refers back to itself is left out where it repeats, as
 *  `safeJsonStringify()` does; following it would never end. */
function recursiveRule(getCodec: () => Validator): Validator {
  const active = new Set<unknown>();
  return validator((input, context) => {
    if (input === null || typeof input !== 'object')
      return getCodec()(input, undefined, context);
    if (active.has(input)) return undefined;
    active.add(input);
    try {
      return getCodec()(input, undefined, context);
    } finally {
      active.delete(input);
    }
  });
}

/** Wraps the codec of an optional field by the way the options treat `null`. */
function optionalRule(fn: Validator, options: GenerateCodecContext): Validator {
  if (options.ignoreNullOptionals) return vg.optional(ignoreNull(fn));
  return options.allowNullOptionals ? vg.nullable(fn) : vg.optional(fn);
}

/** Turns `null` into `undefined`, unless the rule takes `null` itself: an
 *  `any` field keeps it, and a field with a default value gets the default. */
function ignoreNull(fn: Validator): Validator {
  let takesNull: boolean | undefined;
  return validator((input, context) => {
    if (input === null) {
      if (takesNull === undefined) {
        try {
          fn(null);
          takesNull = true;
        } catch {
          takesNull = false;
        }
      }
      if (!takesNull) return undefined;
    }
    return fn(input, undefined, context);
  });
}

type GenerateCodecContext = StrictOmit<
  DataType.GenerateCodecOptions,
  'projection'
> & {
  currentPath: string;
  projection?: FieldsProjection | '*';
  fieldCache?: Map<ApiField, Record<string, Validator | null>>;
};
