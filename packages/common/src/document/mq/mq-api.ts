import type { StrictOmit, Type } from 'ts-gems';
import { ResponsiveMap } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { ApiBase } from '../common/api-base.js';
import { MQController } from './mq-controller.js';
import { MQOperation } from './mq-operation.js';

/**
 * Types used by {@link MQApi}.
 */
export namespace MQApi {
  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments
    extends
      ApiBase.InitArguments,
      StrictOmit<OpraSchema.MQApi, 'controllers'> {}
}

/**
 * The message queue API of a document: the registry of its MQ controllers,
 * for a platform such as Kafka or RabbitMQ.
 *
 * @remarks
 * Get it with `document.mqApi` or `document.getMqApi()`.
 */
export class MQApi extends ApiBase {
  protected get docKeySegment(): string {
    return 'api';
  }

  // noinspection JSUnusedGlobalSymbols
  protected _controllerReverseMap: WeakMap<Type, MQController | null> =
    new WeakMap();
  /**
   * The document that owns the API.
   */
  declare readonly owner: ApiDocument;
  /**
   * Always `'mq'`.
   */
  readonly transport = 'mq';
  /**
   * The name of the message queue platform, such as `'Kafka'` or
   * `'RabbitMQ'`.
   */
  platform: string;
  /**
   * The controllers, keyed by name (case-insensitive).
   */
  controllers: ResponsiveMap<MQController> = new ResponsiveMap();

  /**
   * Constructs a new instance. MQ APIs are created by `ApiDocumentFactory`.
   *
   * @param init - The init arguments.
   */
  constructor(init: MQApi.InitArguments) {
    super(init);
    this.platform = init.platform;
  }

  /**
   * Finds a controller by its class.
   *
   * @param controller - The controller class.
   * @returns The controller, or `undefined` if not found.
   */
  findController(controller: Type): MQController | undefined;
  /**
   * Finds a controller by its name (case-insensitive).
   *
   * @param name - The controller name.
   * @returns The controller, or `undefined` if not found.
   */
  findController(name: string): MQController | undefined;
  findController(arg0: string | Type): MQController | undefined {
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
  ): MQOperation | undefined;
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
   * const op = document.getMqApi().findOperation('Orders', 'orderCreated');
   * ```
   */
  findOperation(
    controllerName: string,
    operationName: string,
  ): MQOperation | undefined;
  findOperation(
    arg0: string | Type,
    operationName: string,
  ): MQOperation | undefined {
    const controller = this.findController(arg0 as any);
    return controller?.operations.get(operationName);
  }

  /**
   * Exports the API as a plain schema object, with all controllers.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MQApi {
    const schema = super.toJSON(options);
    const out: OpraSchema.MQApi = {
      ...schema,
      transport: this.transport,
      platform: this.platform,
      controllers: {},
    };
    for (const v of this.controllers.values()) {
      out.controllers[v.name] = v.toJSON(options);
    }
    return out;
  }
}
