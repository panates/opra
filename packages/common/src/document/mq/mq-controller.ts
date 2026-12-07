import { omitUndefined } from '@jsopen/objects';
import type { Combine, ThunkAsync, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { ResponsiveMap } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DataTypeMap } from '../common/data-type-map.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { CLASS_NAME_PATTERN, DECORATOR, kDataTypeMap } from '../constants.js';
import type { EnumType } from '../data-type/enum-type.js';
import { MQControllerDecoratorFactory } from '../decorators/mq-controller.decorator.js';
import {
  colorFgMagenta,
  colorFgYellow,
  colorReset,
  nodeInspectCustom,
} from '../utils/inspect.util.js';
import type { MQApi } from './mq-api.js';
import type { MQHeader } from './mq-header.js';
import type { MQOperation } from './mq-operation.js';

/**
 * Types used by {@link MQController}.
 */
export namespace MQController {
  /**
   * Metadata of a controller, as stored by the `MQController()` decorator.
   */
  export interface Metadata extends Pick<
    OpraSchema.MQController,
    'description'
  > {
    name: string;
    types?: ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>[];
    operations?: Record<string, MQOperation.Metadata>;
    headers?: MQHeader.Metadata[];
  }

  /**
   * Options of the `MQController()` decorator.
   */
  export interface Options extends Partial<
    Pick<OpraSchema.MQController, 'description'>
  > {
    /**
     * The controller name.
     */
    name?: string;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      instance?: object;
      ctor?: Type;
    },
    Pick<Metadata, 'name' | 'description'>
  > {}
}

/**
 * The static side of {@link MQController}: its constructor and its use as a
 * class decorator.
 */
export interface MQControllerStatic extends MQControllerDecoratorFactory {
  /**
   * Constructs a new instance. Controllers are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param owner - The API or the parent controller.
   * @param args - The init arguments.
   * @throws `TypeError` if the name is not a valid identifier.
   */
  new (
    owner: MQApi | MQController,
    args: MQController.InitArguments,
  ): MQController;

  prototype: MQController;
}

/**
 * A message queue controller: a group of operations that share headers and
 * local data types.
 *
 * @remarks
 * Declare a controller by decorating a class with `MQController()`. At run
 * time, get it from `document.getMqApi().findController()`.
 */
export interface MQController extends MQControllerClass {}

export const MQController = function (
  this: MQController | void,
  ...args: any[]
) {
  // ClassDecorator
  if (!this) return MQController[DECORATOR].apply(undefined, args);

  // Constructor
  const [owner, initArgs] = args as [
    MQApi | MQController,
    MQController.InitArguments,
  ];
  DocumentElement.call(this, owner);
  if (!CLASS_NAME_PATTERN.test(initArgs.name))
    throw new TypeError(`Invalid resource name (${initArgs.name})`);
  const _this = asMutable(this);
  _this.kind = OpraSchema.MQController.Kind;
  _this.types = _this.node[kDataTypeMap] = new DataTypeMap();
  _this.operations = new ResponsiveMap();
  _this.headers = [];
  _this.name = initArgs.name;
  _this.description = initArgs.description;
  _this.instance = initArgs.instance;
  _this.ctor = initArgs.ctor;
  (_this as any)._controllerReverseMap = new WeakMap();
  (_this as any)._initialize?.(initArgs);
} as MQControllerStatic;

class MQControllerClass extends DocumentElement {
  protected get docKeySegment(): string[] {
    return ['controllers', this.docKey || this.name];
  }

  declare protected _controllerReverseMap: WeakMap<Type, MQController | null>;
  /**
   * Always `'MQController'`.
   */
  declare readonly kind: OpraSchema.MQController.Kind;
  /**
   * The controller name.
   */
  declare readonly name: string;
  /**
   * A description of the controller.
   */
  declare description?: string;
  /**
   * Not used by message queue controllers; it is never set.
   */
  declare path: string;
  /**
   * The controller instance whose methods handle the operations. It is set
   * by the platform adapter.
   */
  declare instance?: any;
  /**
   * The decorated controller class.
   */
  declare ctor?: Type;
  /**
   * Headers shared by all operations of the controller.
   */
  declare headers: MQHeader[];
  /**
   * The operations, keyed by name (case-insensitive).
   */
  declare operations: ResponsiveMap<MQOperation>;
  /**
   * The data types declared locally on this controller.
   */
  declare types: DataTypeMap;

  /**
   * Finds a header declared on this controller, or on a parent
   * `MQController`. String names are matched case-insensitively; a header
   * with a `RegExp` name matches every name the pattern accepts.
   *
   * @param paramName - The header name.
   * @param _location - Not used. Message headers have no location; the
   *   parameter is kept so existing calls still compile, and will be removed
   *   in the next major version.
   * @returns The header, or `undefined` if not found.
   */
  findHeader(
    paramName: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _location?: unknown,
  ): MQHeader | undefined {
    const paramNameLower = paramName.toLowerCase();
    let prm: any;
    for (prm of this.headers) {
      if (typeof prm.name === 'string') {
        prm._nameLower = prm._nameLower || prm.name.toLowerCase();
        if (prm._nameLower === paramNameLower) return prm;
      }
      if (prm.name instanceof RegExp && prm.name.test(paramName)) return prm;
    }
    if (this.node.parent && this.node.parent.element instanceof MQController) {
      return this.node.parent.element.findHeader(paramName);
    }
  }

  toString(): string {
    return `[MQController ${this.name}]`;
  }

  /**
   * Exports the controller as a plain schema object, with its operations,
   * types and headers.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MQController {
    const out = applyTranslations(
      this,
      omitUndefined<OpraSchema.MQController>({
        kind: this.kind,
        description: this.description,
      }),
      options,
      ['description'],
    );
    if (this.operations.size) {
      out.operations = {};
      for (const v of this.operations.values()) {
        out.operations[v.name] = v.toJSON(options);
      }
    }
    if (this.types.size) {
      out.types = {};
      for (const v of this.types.values()) {
        out.types[v.name!] = v.toJSON(options);
      }
    }
    if (this.headers.length) {
      out.headers = [];
      for (const prm of this.headers) {
        out.headers.push(prm.toJSON(options));
      }
    }
    return out;
  }

  protected [nodeInspectCustom](): string {
    return `[${colorFgYellow}MQController${colorFgMagenta + this.name + colorReset}]`;
  }
}

MQController.prototype = MQControllerClass.prototype;
Object.assign(MQController, MQControllerDecoratorFactory);
MQController[DECORATOR] = MQControllerDecoratorFactory;
