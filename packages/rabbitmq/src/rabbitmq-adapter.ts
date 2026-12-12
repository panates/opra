import zlib from 'node:zlib';
import typeIs from '@browsery/type-is';
import { updateErrorMessage } from '@jsopen/objects';
import {
  ApiDocument,
  MQApi,
  MQController,
  OperationResult,
  OpraException,
  OpraSchema,
} from '@opra/common';
import { kAssetCache, PlatformAdapter, runInterceptors } from '@opra/core';
import { parse as parseContentType } from 'content-type';
import iconv from 'iconv-lite';
import * as rabbit from 'rabbitmq-client';
import type { Envelope, MessageBody } from 'rabbitmq-client/lib/codec.js';
import { promisify } from 'util';
import { type Validator, vg } from 'valgen';
import { ConfigBuilder } from './config-builder.js';
import { RabbitmqContext } from './rabbitmq-context.js';

const gunzipAsync = promisify(zlib.gunzip);
const deflateAsync = promisify(zlib.deflate);
const inflateAsync = promisify(zlib.inflate);
const brotliAsync = promisify(zlib.brotliCompress);

const globalErrorTypes = ['unhandledRejection', 'uncaughtException'];
const signalTraps = ['SIGTERM', 'SIGINT', 'SIGUSR2'];
const noOp = () => undefined;

/**
 * RabbitMQ platform adapter for Opra.
 *
 * This adapter handles communication with RabbitMQ, including connection management,
 * queue subscription, message parsing, and operation execution.
 */
export class RabbitmqAdapter extends PlatformAdapter<RabbitmqAdapter.Events> {
  static readonly PlatformName = 'rabbitmq';
  /** The header that marks a reply as an error reply, its body `{ errors: [...] }`. */
  static readonly ErrorHeader = 'opra-error';
  protected _config: RabbitmqAdapter.Config;
  protected _controllerInstances = new Map<MQController, any>();
  protected _connection?: rabbit.Connection;
  protected _consumers: rabbit.Consumer[] = [];
  protected _status: RabbitmqAdapter.Status = 'idle';
  readonly transform: OpraSchema.Transport = 'mq';
  readonly platform = RabbitmqAdapter.PlatformName;
  readonly interceptors: (
    RabbitmqAdapter.InterceptorFunction | RabbitmqAdapter.IRabbitmqInterceptor
  )[];

  /**
   * Initializes a new instance of the RabbitmqAdapter.
   *
   * @param document - The API document instance.
   * @param config - Configuration options for the RabbitMQ adapter.
   * @throws {@link TypeError} Throws if the document does not expose a RabbitMQ API.
   */
  constructor(document: ApiDocument, config: RabbitmqAdapter.Config) {
    super(config);
    this._document = document;
    this._config = config;
    if (!(
      this.document.api instanceof MQApi &&
      this.document.api.platform === RabbitmqAdapter.PlatformName
    )) {
      throw new TypeError(`The document doesn't expose a RabbitMQ Api`);
    }
    this.interceptors = [...(config.interceptors || [])];
    globalErrorTypes.forEach(type => {
      process.on(type, e => {
        this._emitError(e);
        return this.close();
      });
    });
    signalTraps.forEach(type => {
      process.once(type, () => this.close());
    });
  }

  /**
   * Gets the MQ API instance associated with this adapter.
   */
  get api(): MQApi {
    return this.document.getMqApi();
  }

  /**
   * Gets the active RabbitMQ connection, if any.
   */
  get connection(): rabbit.Connection | undefined {
    return this._connection;
  }

  /**
   * Gets the optional scope for this adapter.
   */
  get scope(): string | undefined {
    return this._config.scope;
  }

  /**
   * Gets the current status of the adapter.
   */
  get status(): RabbitmqAdapter.Status {
    return this._status;
  }

  /**
   * Starts the RabbitMQ service by establishing a connection and subscribing to queues.
   *
   * @returns A promise that resolves when the service has started.
   * @throws {@link Error} Throws if the connection or subscription fails.
   */
  async start() {
    if (this.status !== 'idle') return;
    this._status = 'starting';
    // const handlerArgs: HandlerArguments[] = [];
    const configBuilder = new ConfigBuilder(this.document, this._config);
    await configBuilder.build();
    this._connection = new rabbit.Connection(configBuilder.connectionOptions);
    try {
      /* Establish connection */
      await this._connection.onConnect().catch(e => {
        updateErrorMessage(e, `RabbitMQ connection error. ${e.message}`);
        throw e;
      });
      this.logger?.info?.(
        `Connected RabbitMQ at ${configBuilder.connectionOptions.urls}`,
      );

      /* Subscribe to queues */
      const promises: Promise<void>[] = [];
      for (const args of configBuilder.handlerArgs) {
        for (const queue of args.topics) {
          const handler = this._createHandler(args);
          promises.push(
            new Promise<void>((resolve, reject) => {
              const consumer = this._connection!.createConsumer(
                {
                  ...args.consumerConfig,
                  queueOptions: {
                    ...args.consumerConfig.queueOptions,
                    durable: args.consumerConfig.queueOptions?.durable ?? true,
                  },
                  queue,
                },
                async (msg, reply) => {
                  await this.emitAsync('message', msg, queue).catch(noOp);
                  try {
                    await handler(consumer, queue, msg, reply);
                  } catch (e) {
                    this._emitError(e);
                  }
                },
              );
              this._consumers.push(consumer);
              consumer.on('ready', () => {
                this.logger?.info?.(`Subscribed to topic "${queue}"`);
                resolve();
              });
              consumer.on('error', (err: any) => {
                updateErrorMessage(
                  err,
                  `Consumer error (${queue})". ${err.message}`,
                );
                err.queue = queue;
                reject(err);
              });
            }),
          );
        }
      }
      await Promise.all(promises);
      this._status = 'started';
    } catch (err) {
      this._emitError(err);
      await this.close();
    }
  }

  /**
   * Closes all connections and stops the service.
   *
   * @returns A promise that resolves when all connections are closed.
   */
  async close() {
    if (this._consumers.length)
      await Promise.allSettled(
        this._consumers.map(consumer => consumer.close()),
      );
    await this._connection?.close();
    this._connection = undefined;
    this._consumers = [];
    this._controllerInstances.clear();
    this._status = 'idle';
  }

  /**
   * Retrieves the controller instance for a given path.
   *
   * @param controllerPath - The path of the controller.
   * @returns The controller instance, or undefined if not found.
   */
  getControllerInstance<T>(controllerPath: string): T | undefined {
    const controller = this.api.findController(controllerPath);
    return controller && this._controllerInstances.get(controller);
  }

  /**
   * Creates a message handler for a specific operation.
   *
   * @param args - Arguments required to create the handler.
   * @returns A function that processes incoming RabbitMQ messages.
   */
  protected _createHandler(args: ConfigBuilder.OperationArguments) {
    const { controller, instance, operation } = args;
    /* Prepare parsers */
    const decodePayload = operation.generateCodec('decode', {
      scope: this.scope,
      ignoreReadonlyFields: true,
    });
    /* A reply goes as the response type, without its write-only fields */
    const encodeResponse = operation.response?.type?.generateCodec('encode', {
      scope: this.scope,
      ignoreWriteonlyFields: true,
    });
    operation.headers.forEach(header => {
      let decode = this[kAssetCache].get<Validator>(header, 'decode');
      if (!decode) {
        decode = header.generateCodec('decode', {
          scope: this.scope,
          ignoreReadonlyFields: true,
        });
        this[kAssetCache].set(header, 'decode', decode);
      }
    });

    return async (
      consumer: rabbit.Consumer,
      queue: string,
      message: rabbit.AsyncMessage,
      _reply: RabbitmqAdapter.ReplyFunction,
    ) => {
      if (!message) return;
      const operationHandler = instance[operation.name] as Function;
      let replyCalled = false;
      const reply: RabbitmqAdapter.ReplyFunction = async (
        body: MessageBody,
        envelope?: Envelope,
      ) => {
        if (replyCalled) return;
        replyCalled = true;
        return _reply(body, envelope);
      };
      const headers: any = {};
      /* Create context */
      const context = new RabbitmqContext({
        __adapter: this,
        __contDef: controller,
        __controller: instance,
        __oprDef: operation,
        __handler: operationHandler,
        queue,
        consumer,
        message,
        content: undefined,
        headers,
        reply,
      });
      try {
        /* Parse and decode `payload` */
        let content = await this._parseContent(message);
        if (content && decodePayload) {
          if (Buffer.isBuffer(content)) content = content.toString('utf-8');
          content = decodePayload(content);
        }
        // message.properties.
        /* Parse and decode `headers` */
        if (message.headers) {
          for (const [k, v] of Object.entries(message.headers)) {
            const header = operation.findHeader(k);
            const decode =
              this[kAssetCache].get<Validator>(header, 'decode') || vg.isAny();
            headers[k] = decode(Buffer.isBuffer(v) ? v.toString() : v);
          }
        }
        (context as any).content = content;
      } catch (e) {
        this._emitError(e, context);
        if (message.replyTo) await this._replyError(reply, e);
        return;
      }
      await this.emitAsync('create-context', context);

      try {
        /* The interceptors wrap the execution; they used to be stored but never run */
        await runInterceptors(this.interceptors, context, async () => {
          await context.emitAsync('before-execute', context);
          await this.emitAsync('context-before-execute', context);
          /* Call operation handler */
          const result = await operationHandler.call(instance, context);
          await context.emitAsyncSafe('after-execute', result, context);
          await this.emitAsyncSafe('context-after-execute', result, context);
          // Only an RPC message, one with replyTo, takes a reply
          if (message.replyTo)
            await this._replyResult(reply, result, encodeResponse);
        });
      } catch (e: any) {
        this._emitError(e, context);
        if (message.replyTo) await this._replyError(reply, e);
      } finally {
        await context.emitAsyncSafe('finish', context);
        await this.emitAsyncSafe('context-finish', context);
      }
    };
  }

  /**
   * Parses the content of a RabbitMQ message, handling encodings like gzip, deflate, and brotli.
   *
   * @param msg - The message to parse.
   * @returns The parsed content, which may be a string, buffer, or object.
   */
  protected async _parseContent(msg: rabbit.AsyncMessage) {
    if (!Buffer.isBuffer(msg.body)) return msg.body;
    if (!msg.body?.length) return;
    let content: any = msg.body;
    if (msg.contentEncoding) {
      switch (msg.contentEncoding) {
        case 'gzip':
        case 'x-gzip': {
          content = await gunzipAsync(content);
          break;
        }
        case 'deflate':
        case 'x-deflate': {
          content = await deflateAsync(content);
          break;
        }
        case 'inflate':
        case 'x-inflate': {
          content = await inflateAsync(content);
          break;
        }
        case 'br': {
          content = await brotliAsync(content);
          break;
        }
        case 'base64': {
          content = content.toString('base64');
          break;
        }
      }
    }
    const mediaType = msg.contentType
      ? parseContentType(msg.contentType || '')
      : undefined;
    if (mediaType && typeIs.is(mediaType.type, ['json', 'xml', 'txt'])) {
      const charset =
        (mediaType.parameters.charset || '').toLowerCase() || 'utf-8';
      content = iconv.decode(content, charset) as any;
      if (typeIs.is(mediaType.type, ['json'])) return JSON.parse(content);
    }
    return content;
  }

  /**
   * Replies to an RPC message with the result of its handler: the payload encoded as the
   * response type, an empty body for `undefined`, or an error reply for an `OperationResult`
   * with errors. Does nothing when the handler has replied itself.
   *
   * @param reply - The reply function of the message.
   * @param result - The value the handler returned.
   * @param encode - The encoder of the response type, if the operation has one.
   */
  protected async _replyResult(
    reply: RabbitmqAdapter.ReplyFunction,
    result: any,
    encode?: Validator,
  ) {
    let payload = result;
    if (result instanceof OperationResult) {
      if (result.errors?.length) return this._replyError(reply, result.errors);
      payload = result.payload;
    }
    if (payload !== undefined && encode) payload = encode(payload);
    if (payload === undefined) return reply(Buffer.alloc(0));
    if (typeof payload === 'string')
      return reply(payload, { contentType: 'text/plain' });
    if (Buffer.isBuffer(payload))
      return reply(payload, { contentType: 'application/octet-stream' });
    // rabbitmq-client sends a string as text/plain; JSON goes as a Buffer
    return reply(Buffer.from(JSON.stringify(payload)), {
      contentType: 'application/json',
    });
  }

  /**
   * Replies to an RPC message with errors: the `opra-error` header and an `{ errors }` body.
   * Does nothing when the handler has replied itself.
   *
   * @param reply - The reply function of the message.
   * @param error - The error, or the errors, to send.
   */
  protected async _replyError(
    reply: RabbitmqAdapter.ReplyFunction,
    error: any,
  ) {
    const errors = this._wrapExceptions(Array.isArray(error) ? error : [error]);
    const dev =
      process.env.NODE_ENV === 'dev' || process.env.NODE_ENV === 'development';
    const issues = errors.map(e => {
      // An Error's message is not enumerable; send the plain issue, as HTTP does
      const issue: any = e.toJSON();
      if (!dev) delete issue.stack;
      return issue;
    });
    const body = this._getResultEncoder()({ errors: issues });
    await reply(Buffer.from(JSON.stringify(body)), {
      contentType: 'application/json',
      headers: { [RabbitmqAdapter.ErrorHeader]: true },
    }).catch(e => this._emitError(e));
  }

  /** The encoder of `OperationResult`, created on first use. */
  protected _getResultEncoder(): Validator {
    let encode = this[kAssetCache].get<Validator>(this, 'operation-result');
    if (!encode) {
      encode = this.document.node
        .getDataType(OperationResult)
        .generateCodec('encode', {
          scope: this.scope,
          ignoreWriteonlyFields: true,
        });
      this[kAssetCache].set(this, 'operation-result', encode);
    }
    return encode;
  }

  /**
   * Emits an error event and logs the error.
   *
   * @param error - The error to emit.
   * @param context - The RabbitMQ context associated with the error.
   */
  protected _emitError(error: any, context?: RabbitmqContext) {
    Promise.resolve()
      .then(async () => {
        const logger = this.logger;
        if (context) {
          if (!context.errors.length) context.errors.push(error);
          context.errors = this._wrapExceptions(context.errors);
          if (context.listenerCount('error')) {
            await context
              .emitAsync('error', context.errors[0], context)
              .catch(noOp);
          }
          if (logger?.error) {
            context.errors.forEach(err => logger.error(err));
          }
        } else logger?.error(error);
        if (this.listenerCount('error')) this.emit('error', error, context);
      })
      .catch(noOp);
  }

  /**
   * Wraps exceptions into OpraException instances.
   *
   * @param exceptions - An array of exceptions to wrap.
   * @returns An array of OpraException instances.
   */
  protected _wrapExceptions(exceptions: any[]): OpraException[] {
    const wrappedErrors = exceptions.map(e =>
      e instanceof OpraException ? e : new OpraException(e),
    );
    if (!wrappedErrors.length)
      wrappedErrors.push(new OpraException('Internal Server Error'));
    return wrappedErrors;
  }
}

export namespace RabbitmqAdapter {
  export type NextCallback = () => Promise<any>;

  export type ReplyFunction = (
    body: MessageBody,
    envelope?: Envelope,
  ) => Promise<void>;

  export type Status = 'idle' | 'starting' | 'started';

  export interface ConnectionOptions extends Pick<
    rabbit.ConnectionOptions,
    | 'username'
    | 'password'
    | 'acquireTimeout'
    | 'connectionName'
    | 'connectionTimeout'
    | 'frameMax'
    | 'heartbeat'
    | 'maxChannels'
    | 'retryHigh'
    | 'retryLow'
    | 'noDelay'
    | 'tls'
    | 'socket'
  > {
    urls?: string[];
  }

  export interface ConsumerConfig extends Pick<
    rabbit.ConsumerProps,
    | 'concurrency'
    | 'requeue'
    | 'qos'
    | 'queueOptions'
    | 'exchanges'
    | 'exchangeBindings'
    | 'exclusive'
  > {}

  export interface Config extends PlatformAdapter.Options {
    /**
     * RabbitMQ connection: a URL, a list of URLs or connection options.
     *
     * @defaultValue `'amqp://guest:guest@localhost:5672'`
     */
    connection?: string | string[] | ConnectionOptions;
    /** Defaults applied to every operation before its own settings. */
    defaults?: {
      /** Default consumer options. */
      consumer?: ConsumerConfig;
    };
    /** Validation scope used to decode and encode messages. No scope is
     *  applied when not set. */
    scope?: string;
    /** Interceptors to wrap the execution of operations, in array order. Each
     *  calls `next()` to continue; the operation handler runs after the last
     *  one, and does not run when an interceptor skips `next()`. */
    interceptors?: (InterceptorFunction | IRabbitmqInterceptor)[];
    /**
     * Not used: setting it has no effect.
     *
     * @deprecated Will be removed in the next major version.
     */
    logExtra?: boolean;
  }

  export type InterceptorFunction = IRabbitmqInterceptor['intercept'];

  export type IRabbitmqInterceptor = {
    intercept(context: RabbitmqContext, next: NextCallback): Promise<any>;
  };

  export interface Events {
    /** Emitted for errors, after they are logged and emitted on the
     *  `RabbitmqContext`. */
    error: [error: Error, context: RabbitmqContext | undefined];
    /** Emitted for every message received, with the queue it came from,
     *  before it is handled. */
    message: [message: rabbit.AsyncMessage, queue: string];
    /** Emitted when a new `RabbitmqContext` is created, before interceptors run. */
    'create-context': [context: RabbitmqContext];
    /** Emitted after the context's `before-execute` event, before the
     *  operation handler is called. */
    'context-before-execute': [context: RabbitmqContext];
    /** Emitted after the operation handler returns without an error, and
     *  before the reply is sent. Listeners are called with the handler's
     *  result first and the context second. */
    'context-after-execute': [responseValue: any, context: RabbitmqContext];
    /** Emitted when the operation ends, whether it succeeded or failed.
     *  Listeners are called with the context only. */
    'context-finish': [context: RabbitmqContext];
  }
}
