import { Client } from '@elastic/elasticsearch';
import { ServiceBase } from '@opra/core';

export interface ElasticService {
  /**
   * Interceptor function for handling callback execution with provided arguments.
   *
   * @param next - The callback function to be intercepted.
   * @param command - The command information.
   * @param _this - The reference to the current object.
   * @returns The promise that resolves to the result of the callback execution.
   */
  interceptor?(
    next: () => any,
    command: ElasticService.CommandInfo,
    _this: any,
  ): Promise<any>;
}

/**
 * Base class for services that use an Elasticsearch client.
 *
 * @remarks
 * It holds the client and runs every command through the interceptors and
 * `onError`. Do not use it directly; extend `ElasticCollectionService`
 * instead.
 */
export class ElasticService extends ServiceBase {
  /**
   * Represents an Elasticsearch client instance or a function that returns one.
   */
  client?: Client | ((_this: any) => Client);

  /**
   * Callback function for handling errors.
   *
   * @param error - The error object.
   * @param _this - The context object.
   */
  onError?: (error: unknown, _this: any) => void | Promise<void>;

  /**
   * Constructs a new instance.
   *
   * @param options - The options for the service.
   */
  constructor(options?: ElasticService.Options) {
    super(options);
    this.interceptor = options?.interceptor;
    this.client = options?.client;
    this.onError = options?.onError;
  }

  /**
   * Retrieves the Elasticsearch client.
   *
   * @returns The Elasticsearch client.
   * @throws {@link Error} if the client is not set.
   */
  getClient(): Client {
    // @ts-ignore
    const db =
      typeof this.client === 'function'
        ? (this.client as Function)(this)
        : this.client;
    if (!db) throw new Error(`Client not set!`);
    return db;
  }

  protected async _executeCommand(
    command: ElasticService.CommandInfo,
    commandFn: () => any,
  ): Promise<any> {
    let proto: any;
    const next = async () => {
      proto = proto ? Object.getPrototypeOf(proto) : this;
      while (proto) {
        if (
          proto.interceptor &&
          Object.prototype.hasOwnProperty.call(proto, 'interceptor')
        ) {
          return await proto.interceptor.call(this, next, command, this);
        }
        proto = Object.getPrototypeOf(proto);
        if (!(proto instanceof ElasticService)) break;
      }
      return commandFn();
    };
    try {
      return await next();
    } catch (e: any) {
      Error.captureStackTrace(e, this._executeCommand);
      await this.onError?.(e, this);
      throw e;
    }
  }
}

/**
 * The namespace for the ElasticService.
 *
 */
export namespace ElasticService {
  /**
   * The constructor options of ElasticService.
   */
  export interface Options extends ServiceBase.Options {
    /**
     * The Elasticsearch client. Either a static `Client`, or a function that
     * receives the service and returns one, for example to pick a cluster per
     * request.
     */
    client?: ElasticService['client'];
    /**
     * Function that wraps every operation of the service. It receives a
     * `next` function that runs the operation, the `CommandInfo` and the
     * service. Use it for logging, tracing or access control.
     */
    interceptor?: ElasticService['interceptor'];
    /**
     * Called whenever a command throws, before the error is rethrown. It
     * receives the error and the service. Use it to log or report errors.
     */
    onError?: ElasticService['onError'];
  }

  /**
   * The CRUD operation types: `'create'`, `'read'`, `'update'` and `'delete'`.
   */
  export type CrudOp = 'create' | 'read' | 'update' | 'delete';

  /**
   * Describes the operation being executed. The service passes it to the
   * interceptor, to the lifecycle hooks, to `idGenerator` and to a
   * `DocumentFilter` function.
   */
  export interface CommandInfo {
    /** The CRUD operation type. */
    crud: CrudOp;
    /**
     * The name of the public method that was called, such as `'findMany'`,
     * `'update'` or `'deleteMany'`. `create` reports `'createOnly'`.
     */
    method: string;
    /**
     * `true` if the operation targets one document by its id, `false` if it
     * works on the documents that match a filter.
     */
    byId: boolean;
    /** The id of the target document, when `byId` is `true`. */
    documentId?: any;
    /** The input data of a create or update operation. */
    input?: any;
    /** The options passed to the method. */
    options?: any;
  }
}
