import zlib from 'node:zlib';
import typeIs from '@browsery/type-is';
import { updateErrorMessage } from '@jsopen/objects';
import {
  ApiDocument,
  MQApi,
  MQController,
  MQOperation,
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
const inflateAsync = promisify(zlib.inflate);
const brotliDecompressAsync = promisify(zlib.brotliDecompress);

const globalErrorTypes = ['unhandledRejection', 'uncaughtException'];
const signalTraps = ['SIGTERM', 'SIGINT', 'SIGUSR2'];
const noOp = () => undefined;

/**
 * Converts the adapter's connection options to those of `rabbitmq-client`, which takes one
 * `url` and, for a cluster, `hosts`: the first URL gives the credentials and the virtual host,
 * every URL a host to connect to. A URL without a user name takes `username` and `password`,
 * or `guest` as the AMQP URI spec says; rabbitmq-client would log in with an empty name.
 */
function toConnectionProps(
  options: RabbitmqAdapter.ConnectionOptions,
): rabbit.ConnectionOptions {
  const { urls, ...props } = options;
  if (!urls?.length) return props;
  const url = new URL(urls[0]);
  if (!url.username) {
    url.username = encodeURIComponent(props.username ?? 'guest');
    url.password = encodeURIComponent(props.password ?? 'guest');
  }
  return {
    ...props,
    url: url.href,
    ...(urls.length > 1 && { hosts: urls.map(u => new URL(u).host) }),
  };
}

/** Sends a response: the reply of an RPC message, or a publish to the response channels. */
type ResponseSender = (body: Buffer, envelope: Envelope) => Promise<any>;

/** How an operation responds. */
interface Responder {
  operation: MQOperation;
  /** The queues of the response channels. */
  queues: string[];
  encode?: Validator;
  encodeHeaders: Map<string, Validator>;
  requiredHeaders: string[];
}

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
  /** The publisher that sends to response channels, created on first use. */
  protected _publisher?: rabbit.Publisher;
  /** The response queues declared so far. */
  protected _declaredQueues = new Set<string>();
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
   * @throws {@link Error} when the connection or a subscription fails. The error is also
   * emitted as an `error` event, and the adapter is closed.
   * @throws {@link TypeError} when the response channel of an operation is a pattern, which
   * names no queue to send to. The adapter does not connect.
   */
  async start() {
    if (this.status !== 'idle') return;
    this._status = 'starting';
    const configBuilder = new ConfigBuilder(this.document, this._config);
    /* A configuration error, such as a response that can not be sent, refuses to start */
    try {
      await configBuilder.build();
      for (const args of configBuilder.handlerArgs)
        this._createResponder(args.operation);
    } catch (e) {
      this._status = 'idle';
      throw e;
    }
    this._connection = new rabbit.Connection(
      toConnectionProps(configBuilder.connectionOptions),
    );
    try {
      /* Establish connection */
      /* No auto-close: close() below closes it. After closing itself on the timeout, a
       * rabbitmq-client connection never settles a second close() */
      await this._connection.onConnect(10_000, true).catch(e => {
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
      throw err;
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
    const publisher = this._publisher;
    this._publisher = undefined;
    await publisher?.close().catch(noOp);
    this._declaredQueues.clear();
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
    const responder = this._createResponder(operation);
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
      /* An RPC message, one with replyTo, gets the response as its reply; every other message
       * gets it on the response channels */
      const send: ResponseSender | undefined = message.replyTo
        ? (body, envelope) => reply(body, envelope)
        : responder.queues.length
          ? (body, envelope) => this._publish(responder.queues, body, envelope)
          : undefined;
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
        if (send) await this._sendErrorResponse(send, e);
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
          if (send) await this._sendResponse(send, responder, result, context);
        });
      } catch (e: any) {
        this._emitError(e, context);
        if (send) await this._sendErrorResponse(send, e);
      } finally {
        await context.emitAsyncSafe('finish', context);
        await this.emitAsyncSafe('context-finish', context);
      }
    };
  }

  /**
   * Parses the content of a RabbitMQ message, decoding its `contentEncoding` first: `gzip`,
   * `deflate`, `br` (brotli) or `base64`.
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
          content = await inflateAsync(content);
          break;
        }
        case 'br': {
          content = await brotliDecompressAsync(content);
          break;
        }
        case 'base64': {
          content = Buffer.from(content.toString('latin1'), 'base64');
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
   * Prepares how an operation responds: the encoders of its response and the queues of its
   * response channels.
   *
   * @param operation - The operation.
   * @throws {@link TypeError} when the response channel is a pattern, which names no queue to
   * send to.
   */
  protected _createResponder(operation: MQOperation): Responder {
    const response = operation.response;
    const channels = response?.channel
      ? Array.isArray(response.channel)
        ? response.channel
        : [response.channel]
      : [];
    if (channels.some(c => c instanceof RegExp)) {
      throw new TypeError(
        `The response of "${operation.name}" goes to a pattern (${channels.join(', ')}); ` +
          'a response needs named queues to be sent to',
      );
    }
    const encodeHeaders = new Map<string, Validator>();
    for (const h of response?.headers || []) {
      if (typeof h.name !== 'string') continue;
      encodeHeaders.set(
        h.name,
        h.generateCodec('encode', {
          scope: this.scope,
          ignoreWriteonlyFields: true,
        }),
      );
    }
    return {
      operation,
      queues: channels.map(String),
      /* A response goes as the response type, without its write-only fields */
      encode: response?.type?.generateCodec('encode', {
        scope: this.scope,
        ignoreWriteonlyFields: true,
      }),
      encodeHeaders,
      requiredHeaders: (response?.headers || [])
        .filter(h => h.required && typeof h.name === 'string')
        .map(h => String(h.name)),
    };
  }

  /**
   * Sends the result of a handler as the response: the payload encoded as the response type,
   * an empty body for `undefined` or for an operation without a response, or an error response for an `OperationResult` with errors.
   * The handler gives the headers in `context.responseHeaders`. Does nothing for an RPC
   * message the handler has replied to itself.
   *
   * @param send - Sends the response: the reply of an RPC message, or a publish to the
   * response channels.
   * @param responder - The encoders of the response.
   * @param result - The value the handler returned.
   * @param context - The context of the message.
   */
  protected async _sendResponse(
    send: ResponseSender,
    responder: Responder,
    result: any,
    context: RabbitmqContext,
  ) {
    let payload = result;
    if (result instanceof OperationResult) {
      if (result.errors?.length)
        return this._sendErrorResponse(send, result.errors);
      payload = result.payload;
    }
    /* An operation without a response declares nothing to reply with */
    if (!responder.operation.response) payload = undefined;
    const headers: Record<string, any> = {};
    try {
      if (payload !== undefined && responder.encode)
        payload = responder.encode(payload);
      for (const [k, v] of Object.entries(context.responseHeaders)) {
        if (v == null) continue;
        const encode = responder.encodeHeaders.get(k);
        headers[k] = encode ? encode(v) : v;
      }
      const missing = responder.requiredHeaders.filter(h => !(h in headers));
      if (missing.length) {
        throw new TypeError(
          `The response of "${responder.operation.name}" needs the header` +
            `${missing.length > 1 ? 's' : ''} ${missing.map(h => `"${h}"`).join(', ')}`,
        );
      }
    } catch (e) {
      this._emitError(e, context);
      return this._sendErrorResponse(send, e);
    }
    const envelope = Object.keys(headers).length ? { headers } : {};
    if (payload === undefined) return send(Buffer.alloc(0), envelope);
    if (typeof payload === 'string')
      return send(Buffer.from(payload), {
        ...envelope,
        contentType: 'text/plain',
      });
    if (Buffer.isBuffer(payload))
      return send(payload, {
        ...envelope,
        contentType: 'application/octet-stream',
      });
    // rabbitmq-client sends a string as text/plain; JSON goes as a Buffer
    return send(Buffer.from(JSON.stringify(payload)), {
      ...envelope,
      contentType: 'application/json',
    });
  }

  /**
   * Sends errors as the response: the `opra-error` header and an `{ errors }` body. Stacks are
   * left out unless `NODE_ENV` is `dev` or `development`. Does nothing for an RPC message the
   * handler has replied to itself.
   *
   * @param send - Sends the response.
   * @param error - The error, or the errors, to send.
   */
  protected async _sendErrorResponse(send: ResponseSender, error: any) {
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
    await send(Buffer.from(JSON.stringify(body)), {
      contentType: 'application/json',
      headers: { [RabbitmqAdapter.ErrorHeader]: 'true' },
    }).catch(e => this._emitError(e));
  }

  /**
   * Publishes a response to the queues of the response channels, through the default
   * exchange. Each queue is declared (durable) before its first message, since the default
   * exchange drops a message to a queue that does not exist. A failure is reported as an
   * error event, not thrown: the message has been handled.
   */
  protected async _publish(queues: string[], body: Buffer, envelope: Envelope) {
    try {
      const connection = this._connection;
      if (!connection) throw new Error('The adapter is not connected');
      this._publisher =
        this._publisher || connection.createPublisher({ confirm: true });
      for (const queue of queues) {
        if (!this._declaredQueues.has(queue)) {
          await connection.queueDeclare({ queue, durable: true });
          this._declaredQueues.add(queue);
        }
        await this._publisher.send({ ...envelope, routingKey: queue }, body);
      }
    } catch (e) {
      this._emitError(e);
    }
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
    /**
     * The URLs of the brokers. The first one gives the credentials and the virtual host; the
     * others are tried in turn when a connection fails.
     */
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
