import { omitUndefined } from '@jsopen/objects';
import type { Combine, ThunkAsync, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DataTypeMap } from '../common/data-type-map.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { CLASS_NAME_PATTERN, DECORATOR, kDataTypeMap } from '../constants.js';
import { DataType } from '../data-type/data-type.js';
import type { EnumType } from '../data-type/enum-type.js';
import {
  type WSOperationDecorator,
  WSOperationDecoratorFactory,
} from '../decorators/ws-operation.decorator.js';
import { parseRegExp } from '../utils/parse-regexp.util.js';
import { WSController } from './ws-controller.js';

/**
 * Types used by {@link WSOperation}.
 */
export namespace WSOperation {
  /**
   * Metadata of an operation, as stored by the `WSOperation()` decorator.
   */
  export interface Metadata extends Pick<
    OpraSchema.WSOperation,
    'description' | 'event'
  > {
    arguments?: {
      type:
        ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray> | string;
      parameterIndex: number;
      required?: boolean;
    }[];
    types?: ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>[];
    response?: ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>[];
  }

  /**
   * Options of the `WSOperation()` decorator.
   */
  export interface Options extends Partial<Pick<Metadata, 'description'>> {
    /**
     * The event name the operation handles, or a `RegExp` that
     * matches event names. A string starting with `/` (such as
     * `'/^game-.+/'`) is parsed into a `RegExp`; any other string must match
     * exactly. Defaults to the method name.
     */
    event?: string | RegExp;
    /**
     * The type of the value sent back to the client. Omit it for a
     * fire-and-forget event.
     */
    response?:
      string | ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      name: string;
      types?: DataType[];
      arguments?: {
        type: DataType | string | Type;
        parameterIndex: number;
        required?: boolean;
      }[];
    },
    Pick<Metadata, 'description'>
  > {
    event?: string | RegExp;
    response?: DataType | string | Type;
  }
}

/**
 * The static side of {@link WSOperation}: its constructor and its use as a
 * method decorator.
 */
export interface WSOperationStatic {
  /**
   * Constructs a new instance. Operations are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param controller - The controller.
   * @param args - The init arguments.
   * @throws `TypeError` if the name is not a valid identifier, or an
   *   argument or response type does not resolve to a type.
   */
  new (controller: WSController, args: WSOperation.InitArguments): WSOperation;

  /**
   * Method decorator that declares a controller method as a WebSocket event
   * handler. The event is matched by `options.event`: an exact string, a
   * `RegExp`, or a string starting with `/` that is parsed into a `RegExp`.
   * Without `event`, the method name is the event name. Declare the event
   * arguments with `WsParam()` on the method parameters.
   *
   * @param options - Operation options.
   * @throws `TypeError` if it is applied to a symbol-keyed method.
   *
   * @example
   * ```ts
   * @WSController()
   * export class GameController {
   *   @WSOperation({ event: 'add-player', response: Player })
   *   addPlayer(ctx: SocketioContext, @WsParam() player: Player) {
   *     return this.gameService.addPlayer(player);
   *   }
   * }
   * ```
   */ <T extends WSOperation.Options>(options?: T): WSOperationDecorator;

  prototype: WSOperation;
}

/**
 * A WebSocket operation: it maps an event name or pattern to a handler
 * method, with the types of the event arguments and an optional response
 * type.
 *
 * @remarks
 * Declare an operation by decorating a controller method with
 * `WSOperation()`. At run time, get it from
 * `document.getWsApi().findOperation()`.
 */
export interface WSOperation extends WSOperationClass {}

export const WSOperation = function (this: WSOperation, ...args: any[]) {
  // Decorator
  if (!this) {
    const [type, options] = args as [
      type: ThunkAsync<Type> | string,
      options: WSOperation.Options,
    ];
    const decoratorChain: Function[] = [];
    return (WSOperation[DECORATOR] as WSOperationDecoratorFactory).call(
      undefined,
      decoratorChain,
      type,
      options,
    );
  }

  // Constructor
  const [resource, initArgs] = args as [
    WSController,
    WSOperation.InitArguments,
  ];
  DocumentElement.call(this, resource);
  if (!CLASS_NAME_PATTERN.test(initArgs.name))
    throw new TypeError(`Invalid operation name (${initArgs.name})`);
  const _this = asMutable(this);
  _this.types = _this.node[kDataTypeMap] = new DataTypeMap();
  // noinspection JSConstantReassignment
  _this.name = initArgs.name;
  _this.description = initArgs.description;
  if (initArgs.event)
    this.event =
      initArgs.event instanceof RegExp
        ? initArgs.event
        : initArgs.event.startsWith('/')
          ? parseRegExp(initArgs.event)
          : initArgs.event;
  else _this.event = this.name;
  if (initArgs?.arguments) {
    _this.arguments = initArgs.arguments.map(arg => {
      const type =
        arg.type instanceof DataType
          ? arg.type
          : _this.owner.node.getDataType(arg.type);
      return {
        type,
        parameterIndex: arg.parameterIndex,
        required: arg.required,
      };
    });
  } else _this.arguments = [];
  if (initArgs?.response)
    _this.response =
      initArgs.response instanceof DataType
        ? initArgs.response
        : _this.owner.node.getDataType(initArgs.response);
} as WSOperationStatic;

class WSOperationClass extends DocumentElement {
  protected get docKeySegment(): string[] {
    return ['operations', this.docKey || this.name];
  }

  /**
   * The controller the operation belongs to.
   */
  declare readonly owner: WSController;
  /**
   * The operation name (the method name).
   */
  declare readonly name: string;
  /**
   * A description of the operation.
   */
  declare description?: string;
  /**
   * The event name the operation handles, or a `RegExp` that matches event
   * names. Defaults to the operation name.
   */
  declare event: string | RegExp;
  /**
   * The event arguments, in order: the data type of each argument and the
   * index of the method parameter it is passed to.
   */
  declare arguments: {
    type: DataType;
    parameterIndex: number;
    required?: boolean;
  }[];
  /**
   * The data types declared locally on this operation.
   */
  declare types: DataTypeMap;
  /**
   * The type of the value sent back to the client. `undefined` for a
   * fire-and-forget event.
   */
  declare response?: DataType;

  /**
   * Exports the operation as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.WSOperation {
    /* A named type is written with the namespace of its document, an embedded one in place */
    const typeRef = (type: DataType) =>
      type.name ? this.node.getDataTypeNameWithNs(type) : type.toJSON(options);
    let types: Record<string, OpraSchema.DataType> | undefined;
    if (this.types.size) {
      types = {};
      for (const v of this.types.values()) {
        if (v.inScope(options?.scope)) types[v.name!] = v.toJSON(options);
      }
    }
    return applyTranslations(
      this,
      omitUndefined<OpraSchema.WSOperation>({
        kind: OpraSchema.WSOperation.Kind,
        description: this.description,
        // A RegExp is written as its /source/flags text, which the constructor parses back
        event: this.event instanceof RegExp ? String(this.event) : this.event,
        types,
        // A required argument is written as an object, others as the type alone
        arguments: this.arguments?.length
          ? this.arguments.map(arg =>
              arg.required
                ? { type: typeRef(arg.type) as any, required: true }
                : (typeRef(arg.type) as any),
            )
          : undefined,
        response: this.response ? (typeRef(this.response) as any) : undefined,
      }),
      options,
      ['description'],
    );
  }
}

WSOperation.prototype = WSOperationClass.prototype;
WSOperation[DECORATOR] = WSOperationDecoratorFactory;
