import type { StrictOmit, Type } from 'ts-gems';
import { ResponsiveMap } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { ApiBase } from '../common/api-base.js';
import { WSController } from './ws-controller.js';
import { WSOperation } from './ws-operation.js';

/**
 * Types used by {@link WSApi}.
 */
export namespace WSApi {
  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments
    extends
      ApiBase.InitArguments,
      StrictOmit<OpraSchema.WSApi, 'controllers'> {}
}

/**
 * The WebSocket API of a document: the registry of its WebSocket
 * controllers.
 *
 * @remarks
 * Get it with `document.wsApi` or `document.getWsApi()`.
 */
export class WSApi extends ApiBase {
  protected get docKeySegment(): string {
    return 'api';
  }

  // noinspection JSUnusedGlobalSymbols
  protected _controllerReverseMap: WeakMap<Type, WSController | null> =
    new WeakMap();
  /**
   * The document that owns the API.
   */
  declare readonly owner: ApiDocument;
  /**
   * Always `'ws'`.
   */
  readonly transport = 'ws';
  /**
   * The controllers, keyed by name (case-insensitive).
   */
  controllers: ResponsiveMap<WSController> = new ResponsiveMap();

  /**
   * Constructs a new instance. WebSocket APIs are created by
   * `ApiDocumentFactory`.
   *
   * @param init - The init arguments.
   */
  constructor(init: WSApi.InitArguments) {
    super(init);
  }

  /**
   * Finds a controller by its class.
   *
   * @param controller - The controller class.
   * @returns The controller, or `undefined` if not found.
   */
  findController(controller: Type): WSController | undefined;
  /**
   * Finds a controller by its name (case-insensitive).
   *
   * @param name - The controller name.
   * @returns The controller, or `undefined` if not found.
   */
  findController(name: string): WSController | undefined;
  findController(arg0: string | Type): WSController | undefined {
    if (typeof arg0 === 'function') {
      /* Check for cached mapping */
      const controller = this._controllerReverseMap.get(arg0);
      if (controller != null) return controller;
      /* Lookup for ctor in all controllers */
      for (const c of this.controllers.values()) {
        if (c.ctor === arg0) {
          this._controllerReverseMap.set(arg0, c);
          return c;
        }
      }
      this._controllerReverseMap.set(arg0, null);
      return;
    }
    return this.controllers.get(arg0);
  }

  /**
   * Finds an operation of a controller.
   *
   * @param controller - The controller class.
   * @param operationName - The operation name.
   * @returns The operation, or `undefined` if the controller or the
   *   operation is not found.
   */
  findOperation(
    controller: Type,
    operationName: string,
  ): WSOperation | undefined;
  /**
   * Finds an operation of a controller.
   *
   * @param controllerName - The controller name.
   * @param operationName - The operation name.
   * @returns The operation, or `undefined` if the controller or the
   *   operation is not found.
   *
   * @example
   * ```ts
   * const op = document.getWsApi().findOperation('Chat', 'sendMessage');
   * ```
   */
  findOperation(
    controllerName: string,
    operationName: string,
  ): WSOperation | undefined;
  findOperation(
    arg0: string | Type,
    operationName: string,
  ): WSOperation | undefined {
    const controller = this.findController(arg0 as any);
    return controller?.operations.get(operationName);
  }

  /**
   * Exports the API as a plain schema object, with all controllers.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.WSApi {
    const schema = super.toJSON(options);
    const out: OpraSchema.WSApi = {
      ...schema,
      transport: this.transport,
      controllers: {},
    };
    for (const v of this.controllers.values()) {
      out.controllers[v.name] = v.toJSON(options);
    }
    return out;
  }
}
