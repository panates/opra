import { omitUndefined } from '@jsopen/objects';
import type { Combine, ThunkAsync, Type, TypeThunkAsync } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { type Validator, vg } from 'valgen';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DataTypeMap } from '../common/data-type-map.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { CLASS_NAME_PATTERN, DECORATOR, kDataTypeMap } from '../constants.js';
import { DataType } from '../data-type/data-type.js';
import type { EnumType } from '../data-type/enum-type.js';
import {
  type MQOperationDecorator,
  MQOperationDecoratorFactory,
} from '../decorators/mq-operation.decorator.js';
import { patternFromJSON } from '../utils/parse-regexp.util.js';
import type { MQController } from './mq-controller.js';
import type { MQHeader } from './mq-header.js';
import type { MQOperationResponse } from './mq-operation-response.js';

/**
 * Types used by {@link MQOperation}.
 */
export namespace MQOperation {
  /**
   * Metadata of an operation, as stored by the `MQOperation()` decorator.
   */
  export interface Metadata extends Pick<
    OpraSchema.MQOperation,
    'description' | 'channel'
  > {
    type: TypeThunkAsync | string;
    keyType?: TypeThunkAsync | string;
    types?: ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>[];
    headers?: MQHeader.Metadata[];
    response?: MQOperationResponse.Metadata;
    designType?: Type;
    keyDesignType?: Type;
  }

  /**
   * Options of the `MQOperation()` decorator.
   */
  export interface Options extends Partial<
    Pick<Metadata, 'description' | 'keyType'>
  > {
    /**
     * The channel (topic or queue) or channels the operation listens on.
     * Defaults to the method name.
     */
    channel?: (string | RegExp) | (string | RegExp)[];
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      name: string;
      types?: DataType[];
      type?: DataType | string | Type;
      keyType?: DataType | string | Type;
    },
    Pick<Metadata, 'description' | 'channel' | 'designType' | 'keyDesignType'>
  > {}
}

/**
 * The static side of {@link MQOperation}: its constructor and its use as a
 * method decorator.
 */
export interface MQOperationStatic {
  /**
   * Constructs a new instance. Operations are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param controller - The controller.
   * @param args - The init arguments.
   * @throws `TypeError` if the name is not a valid identifier, or `type` or
   *   `keyType` does not resolve to a type.
   */
  new (controller: MQController, args: MQOperation.InitArguments): MQOperation;

  /**
   * Method decorator that declares a controller method as a message queue
   * operation.
   *
   * @param type - The payload type: a class, a type name, or a thunk
   *   returning one.
   * @param options - Operation options.
   * @throws `TypeError` if it is applied to a symbol-keyed method.
   *
   * @example
   * ```ts
   * @MQController({ description: 'Order events' })
   * class OrdersController {
   *   @MQOperation(OrderCreated, { channel: 'orders.created' })
   *   async orderCreated(context: KafkaContext) {}
   * }
   * ```
   */ <T extends MQOperation.Options>(
    type: ThunkAsync<Type> | string,
    options?: T,
  ): MQOperationDecorator;

  prototype: MQOperation;
}

/**
 * A message queue operation: it maps a channel (topic or queue) pattern to
 * the payload and key types of its messages, and carries headers and an
 * optional response.
 *
 * @remarks
 * Declare an operation by decorating a controller method with
 * `MQOperation()`. At run time, get it from
 * `document.getMqApi().findOperation()`.
 */
export interface MQOperation extends MQOperationClass {}

export const MQOperation = function (this: MQOperation, ...args: any[]) {
  // Decorator
  if (!this) {
    const [type, options] = args as [
      type: ThunkAsync<Type> | string,
      options: MQOperation.Options,
    ];
    const decoratorChain: Function[] = [];
    return (MQOperation[DECORATOR] as MQOperationDecoratorFactory).call(
      undefined,
      decoratorChain,
      type,
      options,
    );
  }

  // Constructor
  const [resource, initArgs] = args as [
    MQController,
    MQOperation.InitArguments,
  ];
  DocumentElement.call(this, resource);
  if (!CLASS_NAME_PATTERN.test(initArgs.name))
    throw new TypeError(`Invalid operation name (${initArgs.name})`);
  const _this = asMutable(this);
  _this.headers = [];
  _this.types = _this.node[kDataTypeMap] = new DataTypeMap();
  _this.name = initArgs.name;
  _this.description = initArgs.description;
  // A schema writes a RegExp channel as /source/flags text
  _this.channel = patternFromJSON(initArgs.channel)!;
  if (initArgs?.type) {
    _this.type =
      initArgs?.type instanceof DataType
        ? initArgs.type
        : _this.owner.node.getDataType(initArgs.type);
  }
  if (initArgs?.keyType) {
    _this.keyType =
      initArgs?.keyType instanceof DataType
        ? initArgs.keyType
        : _this.owner.node.getDataType(initArgs.keyType);
  }
  _this.designType = initArgs.designType;
  _this.keyDesignType = initArgs.keyDesignType;
} as MQOperationStatic;

class MQOperationClass extends DocumentElement {
  protected get docKeySegment(): string[] {
    return ['operations', this.docKey || this.name];
  }

  /**
   * The controller the operation belongs to.
   */
  declare readonly owner: MQController;
  /**
   * The operation name (the method name).
   */
  declare readonly name: string;
  /**
   * The channel (topic or queue) or channels the operation listens on. A
   * `RegExp` matches every channel the pattern accepts.
   */
  declare channel: string | RegExp | (string | RegExp)[];
  /**
   * A description of the operation.
   */
  declare description?: string;
  /**
   * The data type of the message payload.
   */
  declare type: DataType;
  /**
   * The data type of the message key, such as a Kafka partition key.
   */
  declare keyType?: DataType;
  /**
   * The data types declared locally on this operation.
   */
  declare types: DataTypeMap;
  /**
   * The headers of the message.
   */
  declare headers: MQHeader[];
  /**
   * The response message, if the operation sends one.
   */
  declare response: MQOperationResponse;
  /**
   * The TypeScript design type of the payload.
   */
  declare designType?: Type;
  /**
   * The TypeScript design type of the key.
   */
  declare keyDesignType?: Type;

  /**
   * Finds a header declared on the operation. String names are matched
   * case-insensitively; a header with a `RegExp` name matches every name
   * the pattern accepts. Controller headers are not searched.
   *
   * @param paramName - The header name.
   * @returns The header, or `undefined` if not found.
   */
  findHeader(paramName: string): MQHeader | undefined {
    const paramNameLower = paramName.toLowerCase();
    let prm: any;
    for (prm of this.headers) {
      if (typeof prm.name === 'string') {
        prm._nameLower = prm._nameLower || prm.name.toLowerCase();
        if (prm._nameLower === paramNameLower) return prm;
      }
      if (prm.name instanceof RegExp && prm.name.test(paramName)) return prm;
    }
  }

  /**
   * Exports the operation as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MQOperation {
    /* A named type is written with the namespace of its document, an embedded one in place */
    const typeRef = (type: DataType): any =>
      type.name ? this.node.getDataTypeNameWithNs(type) : type.toJSON(options);
    let types: Record<string, OpraSchema.DataType> | undefined;
    if (this.types.size) {
      types = {};
      for (const v of this.types.values()) {
        if (v.inScope(options?.scope)) types[v.name!] = v.toJSON(options);
      }
    }
    const out = applyTranslations(
      this,
      omitUndefined<OpraSchema.MQOperation>({
        kind: OpraSchema.MQOperation.Kind,
        description: this.description,
        channel: this.channel,
        types,
        type: typeRef(this.type),
        keyType: this.keyType ? typeRef(this.keyType) : undefined,
        response: this.response?.toJSON(options),
      }),
      options,
      ['description'],
    );
    if (this.headers.length) {
      out.headers = [];
      for (const prm of this.headers) {
        out.headers.push(prm.toJSON(options));
      }
    }
    return out;
  }

  /**
   * Generates a valgen validator for the message payload: the codec of
   * `type`, or one that accepts any value when there is no type.
   *
   * @param codec - `'decode'` for incoming messages, `'encode'` for outgoing
   *   ones.
   * @param options - Codec options.
   * @param properties - Constraint properties passed to the type's codec.
   * @returns The validator.
   */
  generateCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
    properties?: any,
  ): Validator {
    return (
      this.type?.generateCodec(codec, options, {
        ...properties,
        designType: this.designType,
      }) || vg.isAny()
    );
  }

  /**
   * Generates a valgen validator for the message key: the codec of
   * `keyType`. It never throws; when there is no `keyType`, the validator
   * accepts any value.
   *
   * @param codec - `'decode'` for incoming messages, `'encode'` for outgoing
   *   ones.
   * @param options - Codec options.
   * @param properties - Constraint properties passed to the type's codec.
   * @returns The validator.
   */
  generateKeyCodec(
    codec: 'encode' | 'decode',
    options?: DataType.GenerateCodecOptions,
    properties?: any,
  ): Validator {
    return (
      this.keyType?.generateCodec(codec, options, {
        ...properties,
        designType: this.keyDesignType,
      }) || vg.isAny()
    );
  }
}

MQOperation.prototype = MQOperationClass.prototype;
MQOperation[DECORATOR] = MQOperationDecoratorFactory;
