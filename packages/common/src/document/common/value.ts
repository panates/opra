import { omitUndefined } from '@jsopen/objects';
import type { Combine, StrictOmit, TypeThunkAsync } from 'ts-gems';
import { asMutable } from 'ts-gems';
import type { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DataType } from '../data-type/data-type.js';
import type { EnumType } from '../data-type/enum-type.js';
import { DocumentElement } from './document-element.js';

/**
 * Types used by {@link Value}.
 */
export namespace Value {
  /**
   * Metadata of a value, as stored by decorators.
   */
  export interface Metadata extends StrictOmit<OpraSchema.Value, 'type'> {
    type?:
      | string
      | TypeThunkAsync
      | EnumType.EnumObject
      | EnumType.EnumArray
      | object;
  }

  /**
   * Options a value can be declared with.
   */
  export interface Options extends Partial<StrictOmit<Metadata, 'type'>> {
    type?: string | TypeThunkAsync | object;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      type?: DataType;
    },
    Metadata
  > {}
}

/**
 * Constructor type of {@link Value}.
 */
interface ValueStatic {
  new (owner: DocumentElement, args: Value.InitArguments): Value;

  prototype: Value;
}

/**
 * The base class of named, typed values: HTTP parameters (`HttpParameter`)
 * and message queue headers (`MQHeader`).
 */
export interface Value extends ValueClass {}

export const Value = function (
  this: Value,
  owner: DocumentElement,
  initArgs: Value.InitArguments,
) {
  if (!this)
    throw new TypeError('"this" should be passed to call class constructor');
  DocumentElement.call(this, owner);
  // if (args.name && !PARAMETER_NAME_PATTERN.test(args.name))
  //   throw new TypeError(`"${args.name}" is not a valid parameter name`);
  const _this = asMutable(this);
  _this.description = initArgs.description;
  _this.type = initArgs.type;
  _this.examples = initArgs.examples;
  _this.isArray = initArgs.isArray;
} as Function as ValueStatic;

class ValueClass extends DocumentElement {
  /**
   * The element that owns the value.
   */
  declare readonly owner: DocumentElement;
  /**
   * The name of the value. A `RegExp` matches every name that fits the
   * pattern. For an `HttpParameter`, a string starting with `/` (such as
   * `'/^x-.+/'`) is parsed into a case-insensitive `RegExp`.
   */
  declare readonly name: string | RegExp;
  /**
   * The data type of the value. When it is `undefined`, the value is
   * exported with the type `any`.
   */
  type?: DataType;
  /**
   * A description of the value.
   */
  description?: string;
  /**
   * Example values, as an array or as a record keyed by example name.
   */
  examples?: any[] | Record<string, any>;
  /**
   * Whether the value is an array.
   *
   * @deprecated Use an `ArrayType` as the `type` instead.
   */
  isArray?: boolean;

  /**
   * Exports the value as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.Value {
    const typeName = this.type
      ? this.node.getDataTypeNameWithNs(this.type)
      : undefined;
    return omitUndefined<OpraSchema.Value>({
      type: this.type
        ? typeName
          ? typeName
          : this.type.toJSON(options)
        : 'any',
      description: this.description,
      isArray: this.isArray,
      examples: this.examples,
    });
  }
}

Value.prototype = ValueClass.prototype;
