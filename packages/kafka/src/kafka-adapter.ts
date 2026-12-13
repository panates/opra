import {
  ApiDocument,
  MQ_CONTROLLER_METADATA,
  MQApi,
  MQController,
  MQOperation,
  OperationResult,
  OpraException,
  OpraSchema,
} from '@opra/common';
import { kAssetCache, PlatformAdapter, runInterceptors } from '@opra/core';
import {
  Admin,
  type BaseOptions,
  type ConsumeOptions,
  Consumer,
  type ConsumerOptions as _ConsumerOptions,
  type Message as _Message,
  type MessagesStream,
  Producer,
  stringDeserializers,
  stringSerializers,
} from '@platformatic/kafka';
import type { StrictOmit } from 'ts-gems';
import { type Validator, vg } from 'valgen';
import {
  KAFKA_DEFAULT_GROUP,
  KAFKA_OPERATION_METADATA,
  KAFKA_OPERATION_METADATA_RESOLVER,
} from './constants.js';
import { KafkaContext } from './kafka-context.js';
import { parseRegExp } from './parse-regexp.js';

const globalErrorTypes = ['unhandledRejection', 'uncaughtException'];
const noOp = () => undefined;

export type OperationArguments = {
  consumer: KafkaAdapter.ConsumerOptions;
  selfConsumer?: boolean;
} & Required<{
  subscribe: ConsumeOptions<any, any, any, any>;
}>;

/** Where a response goes. */
interface ResponseTarget {
  /** The reply topic of a request, or the response channels. */
  topics: string[];
  /** Whether it replies to a request, which reads the value as JSON. */
  rpc: boolean;
  /** The correlation id of the request. */
  correlationId?: string;
  /** The key, for a response channel the key of the message. */
  key?: string;
}

/** How an operation responds. */
interface Responder {
  operation: MQOperation;
  encode?: Validator;
  encodeKey?: Validator;
  encodeHeaders: Map<string, Validator>;
  requiredHeaders: string[];
  targetOf(message: KafkaAdapter.Message): ResponseTarget | undefined;
}

/** Writes a value as the string `@opra/kafka-client` writes and the adapter decodes. */
function toText(value: any): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return String(value);
  return JSON.stringify(value);
}

interface HandlerArguments {
  consumer: Consumer;
  controller: MQController;
  instance: any;
  operation: MQOperation;
  operationConfig: OperationArguments;
  handler: KafkaAdapter.MessageHandler;
  stream?: MessagesStream<any, any, any, any>;
  topics: (string | RegExp)[];
}

/**
 * Adapter for integrating Kafka into the Opra platform.
 * It manages Kafka consumers, handles message routing to controllers,
 * and provides integration with the Opra execution context.
 */
export class KafkaAdapter extends PlatformAdapter<KafkaAdapter.Events> {
  static readonly PlatformName = 'kafka';
  /**
   * The request header that names the topic to write the reply to. Only an operation that
   * declares a response replies.
   */
  static readonly ReplyToHeader = 'opra-reply-to';
  /** The header that pairs a reply with its request; the reply carries the request's value. */
  static readonly CorrelationIdHeader = 'opra-correlation-id';
  /** The header that marks a reply as an error reply, its value `{ errors: [...] }`. */
  static readonly ErrorHeader = 'opra-error';
  protected _config: KafkaAdapter.Config;
  protected _controllerInstances = new Map<MQController, any>();
  protected _consumers = new Map<string, Consumer<any, any, any, any>>();
  protected _handlerArgs: HandlerArguments[] = [];
  /** The producer that writes replies, created on the first reply. */
  protected _producer?: Producer<string, string, string, string>;
  // declare protected _kafka: Kafka;
  protected _status: KafkaAdapter.Status = 'idle';
  readonly transform: OpraSchema.Transport = 'mq';
  readonly platform = KafkaAdapter.PlatformName;
  readonly interceptors: (
    KafkaAdapter.InterceptorFunction | KafkaAdapter.IKafkaInterceptor
  )[];

  /**
   * Initializes a new instance of the KafkaAdapter.
   *
   * @param document - The API document that defines the Kafka services and controllers.
   * @param config - The configuration options for the Kafka adapter.
   * @throws {@link TypeError} Throws if the document does not expose a Kafka API.
   */
  constructor(document: ApiDocument, config: KafkaAdapter.Config) {
    super(config);
    this._document = document;
    this._config = config;
    if (!(
      this.document.api instanceof MQApi &&
      this.document.api.platform === KafkaAdapter.PlatformName
    )) {
      throw new TypeError(`The document doesn't expose a Kafka Api`);
    }
    // this._config = config;
    this.interceptors = [...(config.interceptors || [])];
    globalErrorTypes.forEach(type => {
      process.on(type, e => {
        this._emitError(e);
        return this.close();
      });
    });
  }

  /**
   * Gets the MQ API defined in the document.
   */
  get api(): MQApi {
    return this.document.getMqApi();
  }

  /**
   * Gets the configuration scope for the adapter.
   */
  get scope(): string | undefined {
    return this._config.scope;
  }

  /**
   * Gets the current status of the adapter.
   */
  get status(): KafkaAdapter.Status {
    return this._status;
  }

  /**
   * Initializes the Kafka client and all defined consumers.
   * This method is called automatically by {@link start} if not already initialized.
   *
   * @throws {@link TypeError} when the response of an operation goes to a channel pattern,
   * before the broker is contacted.
   */
  async initialize() {
    if (this._consumers.size) return;
    await this._createAllConsumers();
  }

  /**
   * Starts the Kafka adapter, connecting all consumers and subscribing to topics.
   *
   * @throws {@link Error} Throws if a consumer fails to connect or subscribe.
   */
  async start() {
    if (this.status !== 'idle') return;
    await this.initialize();
    this._status = 'starting';

    try {
      /* Subscribe to channels */
      for (const args of this._handlerArgs) {
        const { consumer, operationConfig } = args;
        if (!operationConfig.subscribe?.topics?.length) continue;
        args.stream = await consumer.consume(operationConfig.subscribe!);
        const topicMap = new Map<string, HandlerArguments[]>();
        args.stream.on('data', message => {
          /* A closing adapter takes no new message */
          if (this._status === 'closing' || this._status === 'idle') return;
          this.emitSafe('message', message);
          Promise.resolve()
            .then(async () => {
              const { topic } = message;
              const topicCacheKey = consumer.groupId + ':' + topic;
              let handlerArgsArray = topicMap.get(topicCacheKey);
              if (!handlerArgsArray) {
                handlerArgsArray = this._handlerArgs.filter(
                  hargs =>
                    hargs.consumer === consumer &&
                    hargs.operationConfig.subscribe?.topics.includes(topic),
                );
                /* istanbul ignore next */
                if (!handlerArgsArray) {
                  throw new Error(`Unhandled topic (${topic})`);
                }
                topicMap.set(topicCacheKey, handlerArgsArray);
              }
              /* Iterate and call all matching handlers */
              for (const hargs of handlerArgsArray) {
                await hargs.handler(message);
              }
            })
            .catch(e => this._emitError(e));
        });

        this.logger?.info?.(
          `Subscribed to topic${args.topics.length > 1 ? 's' : ''} "${args.topics}"`,
        );
      }
      this._status = 'started';
    } catch (e) {
      await this.close();
      throw e;
    }
  }

  /**
   * Closes all active Kafka consumers and clears internal caches.
   * This effectively stops the service and returns it to the idle state.
   * A consumer that fails to close is reported as an `error` event.
   */
  async close(force?: boolean) {
    this._status = 'closing';
    /* Close the streams first: a consumer leaves its group only once its streams are closed,
     * and one that fails to leave stays open and keeps delivering messages */
    await Promise.allSettled(
      this._handlerArgs.map(args => args.stream?.close()),
    );
    const results = await Promise.allSettled(
      Array.from(this._consumers.values()).map(c => c.close(force)),
    );
    for (const r of results)
      if (r.status === 'rejected') this._emitError(r.reason);
    this._consumers.clear();
    /* start() builds them again */
    this._handlerArgs = [];
    const producer = this._producer;
    this._producer = undefined;
    await producer?.close(force).catch(noOp);
    this._controllerInstances.clear();
    this._status = 'idle';
  }

  /**
   * Retrieves a controller instance by its path.
   *
   * @param controllerPath - The unique path of the controller.
   * @returns The controller instance or undefined if not found.
   */
  getControllerInstance<T>(controllerPath: string): T | undefined {
    const controller = this.api.findController(controllerPath);
    return controller && this._controllerInstances.get(controller);
  }

  /**
   * Resolves the configuration for a specific MQ operation.
   *
   * @param controller - The MQ controller containing the operation.
   * @param instance - The actual instance of the controller class.
   * @param operation - The MQ operation being configured.
   * @param availableTopics - List of available topics (Retrieved from Kafka admin client).
   * @returns A promise that resolves to the operation configuration or undefined if not applicable.
   */
  protected async _getOperationArguments(
    controller: MQController,
    instance: any,
    operation: MQOperation,
    availableTopics: string[],
  ): Promise<OperationArguments | undefined> {
    if (typeof instance[operation.name] !== 'function') return;
    const proto = controller.ctor?.prototype || Object.getPrototypeOf(instance);
    if (Reflect.hasMetadata(MQ_CONTROLLER_METADATA, proto, operation.name))
      return;
    const operationConfig: OperationArguments = {
      consumer: {
        clientId: '',
        groupId: KAFKA_DEFAULT_GROUP,
        bootstrapBrokers: [],
      },
      subscribe: { topics: [] },
    };
    if (this._config.defaults) {
      if (this._config.defaults.subscribe) {
        Object.assign(
          operationConfig.subscribe!,
          this._config.defaults.subscribe,
        );
      }
      if (this._config.defaults.consumer) {
        Object.assign(operationConfig.consumer, this._config.defaults.consumer);
      }
    }

    let kafkaMetadata = Reflect.getMetadata(
      KAFKA_OPERATION_METADATA,
      proto,
      operation.name,
    ) as KafkaAdapter.OperationOptions;
    if (!kafkaMetadata) {
      const configResolver = Reflect.getMetadata(
        KAFKA_OPERATION_METADATA_RESOLVER,
        proto,
        operation.name,
      );
      if (configResolver) {
        kafkaMetadata = await configResolver();
      }
    }
    if (kafkaMetadata) {
      if (kafkaMetadata.subscribe) {
        Object.assign(operationConfig.subscribe!, kafkaMetadata.subscribe);
      }
      if (kafkaMetadata.consumer) {
        if (typeof kafkaMetadata.consumer === 'object') {
          Object.assign(operationConfig.consumer, kafkaMetadata.consumer);
          operationConfig.selfConsumer = true;
        } else {
          const x = this._config.consumers?.[kafkaMetadata.consumer];
          if (x) {
            operationConfig.consumer.groupId = kafkaMetadata.consumer;
            Object.assign(operationConfig.consumer, x);
          }
        }
      }
    }
    Object.assign(operationConfig.consumer, this._config.client);
    const selectedTopics: string[] = [];
    const topics = Array.isArray(operation.channel)
      ? operation.channel
      : [operation.channel];
    for (let topic of topics) {
      if (!topic) continue;
      if (typeof topic === 'string' && topic.startsWith('/'))
        topic = parseRegExp(topic);
      else if (typeof topic === 'string' && topic.startsWith('^'))
        topic = parseRegExp('/' + topic + '/');
      if (topic instanceof RegExp) {
        const matchedTopics = availableTopics
          .filter(t => (topic.test(t) ? t : undefined))
          .filter(t => !!t);
        selectedTopics.push(...matchedTopics);
      } else {
        selectedTopics.push(String(topic));
      }
    }
    operationConfig.subscribe!.topics = selectedTopics;
    return operationConfig;
  }

  /**
   * Creates and prepares all consumers defined in the API document.
   */
  protected async _createAllConsumers() {
    /* A response that can not be sent fails before the broker is contacted */
    for (const controller of this.document.getMqApi().controllers.values()) {
      for (const operation of controller.operations.values())
        this._createResponder(operation);
    }
    const admin = new Admin({
      ...this._config.client,
    });
    const availableTopics = await admin.listTopics({
      includeInternals: false,
    });
    await admin.close();

    for (const controller of this.document.getMqApi().controllers.values()) {
      let instance = controller.instance;
      if (!instance && controller.ctor) instance = new controller.ctor();
      if (!instance) continue;
      this._controllerInstances.set(controller, instance);

      /* Build HandlerData array */
      for (const operation of controller.operations.values()) {
        const operationConfig = await this._getOperationArguments(
          controller,
          instance,
          operation,
          availableTopics,
        );
        if (!operationConfig) continue;
        const args: HandlerArguments = {
          consumer: null as any,
          controller,
          instance,
          operation,
          operationConfig,
          handler: null as any,
          topics: null as any,
        };
        this._createHandler(args);
        this._handlerArgs.push(args);
      }
    }

    /* Initialize consumers */
    for (const args of this._handlerArgs) {
      await this._createConsumer(args);
    }
  }

  /**
   * Creates a Rabbitmq consumer for the given handler arguments if it doesn't already exist.
   *
   * @param args - The handler arguments containing configuration and state.
   * @throws {@link Error} Throws if a self-consumer for the group ID already exists.
   */
  protected async _createConsumer(args: HandlerArguments) {
    const { operationConfig } = args;
    let consumer = this._consumers.get(operationConfig.consumer.groupId);
    if (consumer && operationConfig.selfConsumer) {
      throw new Error(
        `Operation consumer for groupId (${operationConfig.consumer.groupId}) already exists`,
      );
    }
    /* Create consumers */
    if (!consumer) {
      consumer = new Consumer({
        ...operationConfig.consumer,
        deserializers: stringDeserializers,
      });
      // consumer[kGroupId] = operationConfig.consumer.groupId;
      this._consumers.set(operationConfig.consumer.groupId, consumer);
    }
    args.consumer = consumer;
  }

  /**
   * Creates a message handler for a specific MQ operation.
   * This handler processes incoming Kafka messages, decodes them, and executes the operation.
   *
   * @param args - The handler arguments for the operation.
   */
  protected _createHandler(args: HandlerArguments) {
    const { controller, instance, operation } = args;
    /* Prepare parsers */
    /* Prepare decoders */
    const decodeKey = operation.generateKeyCodec('decode', {
      scope: this.scope,
      ignoreReadonlyFields: true,
    });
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

    args.handler = async (message: KafkaAdapter.Message) => {
      const operationHandler = instance[operation.name] as Function;
      let key: any;
      let payload: any;
      const headers: any = {};
      const target = responder?.targetOf(message);
      try {
        /* Parse and decode `key` */
        if (message.key) {
          key = decodeKey(message.key);
        }
        /* Parse and decode `payload` */
        if (message.value != null) {
          payload = decodePayload(message.value);
        }
        /* Parse and decode `headers` */
        if (message.headers) {
          for (const [k, v] of message.headers.entries()) {
            /* The reply headers stay on rawMessage: a handler that forwards its headers must
             * not make another consumer reply to this request */
            if (
              k === KafkaAdapter.ReplyToHeader ||
              k === KafkaAdapter.CorrelationIdHeader
            )
              continue;
            const header = operation.findHeader(k);
            const decode =
              this[kAssetCache].get<Validator>(header, 'decode') || vg.isAny();
            headers[k] = decode(v);
          }
        }
      } catch (e) {
        this._emitError(e);
        if (target) await this._sendErrorResponse(target, e);
        return;
      }
      /* Create context */
      const context = new KafkaContext({
        __adapter: this,
        __contDef: controller,
        __controller: instance,
        __oprDef: operation,
        __handler: operationHandler,
        topic: message.topic,
        partition: message.partition,
        payload,
        key,
        headers,
        rawMessage: message,
        commit: () => message.commit(),
      });
      await this.emitAsync('create-context', context);

      try {
        /* The interceptors wrap the execution; they used to be stored but never run */
        await runInterceptors(this.interceptors, context, async () => {
          await context.emitAsync('before-execute', context);
          await this.emitAsync('context-before-execute', context);
          /* Call operation handler */
          const result = await operationHandler.call(instance, context);
          await context.emitAsyncSafe('after-execute', context);
          await this.emitAsyncSafe('context-after-execute', context);
          if (target)
            await this._sendResponse(target, responder, result, context);
        });
      } catch (e: any) {
        this._emitError(e, context);
        if (target) await this._sendErrorResponse(target, e);
      } finally {
        await context.emitAsyncSafe('finish', context);
        await this.emitAsyncSafe('context-finish', context);
      }
    };
  }

  /**
   * Prepares how an operation responds: the encoders of its response and the topics it sends
   * to. An operation without a response answers only a request (RPC), with an empty reply.
   *
   * @param operation - The operation.
   * @throws {@link TypeError} when the response channel is a pattern, which names no topic to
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
          'a response needs named topics to be sent to',
      );
    }
    const topics = channels.map(String);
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
      /* A response goes as the response type, without its write-only fields */
      encode: response?.type?.generateCodec('encode', {
        scope: this.scope,
        ignoreWriteonlyFields: true,
      }),
      encodeKey: response?.keyType?.generateCodec('encode', {
        scope: this.scope,
        ignoreWriteonlyFields: true,
      }),
      encodeHeaders,
      requiredHeaders: (response?.headers || [])
        .filter(h => h.required && typeof h.name === 'string')
        .map(h => String(h.name)),
      targetOf: (message: KafkaAdapter.Message) => {
        /* A request that names its reply topic (RPC) gets the response there; every other
         * message gets it on the response channels */
        const replyTo = message.headers?.get(KafkaAdapter.ReplyToHeader);
        if (replyTo) {
          return {
            topics: [replyTo],
            rpc: true,
            correlationId: message.headers?.get(
              KafkaAdapter.CorrelationIdHeader,
            ),
          };
        }
        if (topics.length)
          return { topics, rpc: false, key: message.key ?? undefined };
      },
    };
  }

  /**
   * Sends the result of a handler as the response: the payload encoded as the response type,
   * a message without a value for `undefined` or for an operation without a response, or an
   * error response for an `OperationResult` with errors. The handler gives the key and headers in `context.responseKey` and
   * `context.responseHeaders`.
   *
   * A reply to a request (RPC) is always JSON, since Kafka messages carry no content type. A
   * message to a response channel is written as `publish()` of `@opra/kafka-client` writes
   * one: a string as it is, anything else as JSON.
   *
   * @param target - Where the response goes.
   * @param responder - The encoders of the response.
   * @param result - The value the handler returned.
   * @param context - The context of the message.
   */
  protected async _sendResponse(
    target: ResponseTarget,
    responder: Responder,
    result: any,
    context: KafkaContext,
  ) {
    let payload = result;
    if (result instanceof OperationResult) {
      if (result.errors?.length)
        return this._sendErrorResponse(target, result.errors);
      payload = result.payload;
    }
    /* An operation without a response declares nothing to reply with */
    if (!responder.operation.response) payload = undefined;
    let key: string | undefined;
    const headers: Record<string, string> = {};
    try {
      if (payload !== undefined && responder.encode)
        payload = responder.encode(payload);
      if (context.responseKey !== undefined) {
        key = toText(
          responder.encodeKey
            ? responder.encodeKey(context.responseKey)
            : context.responseKey,
        );
      }
      for (const [k, v] of Object.entries(context.responseHeaders)) {
        if (v == null) continue;
        const encode = responder.encodeHeaders.get(k);
        headers[k] = toText(encode ? encode(v) : v)!;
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
      return this._sendErrorResponse(target, e);
    }
    const value =
      payload === undefined
        ? undefined
        : target.rpc
          ? JSON.stringify(payload)
          : toText(payload);
    await this._sendMessages(target, value, headers, key ?? target.key);
  }

  /**
   * Sends errors as the response: the `opra-error` header and an `{ errors }` value. Stacks
   * are left out unless `NODE_ENV` is `dev` or `development`.
   *
   * @param target - Where the response goes.
   * @param error - The error, or the errors, to send.
   */
  protected async _sendErrorResponse(target: ResponseTarget, error: any) {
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
    await this._sendMessages(
      target,
      JSON.stringify(body),
      { [KafkaAdapter.ErrorHeader]: 'true' },
      target.key,
    );
  }

  /**
   * Writes a response message to every topic of the target with the response producer. A
   * failure is reported as an error event, not thrown: the message has been handled.
   */
  protected async _sendMessages(
    target: ResponseTarget,
    value: string | undefined,
    headers: Record<string, string>,
    key?: string,
  ) {
    try {
      if (!this._producer) {
        /* A producer created now would outlive the adapter */
        if (this._status === 'closing' || this._status === 'idle')
          throw new Error('The adapter is closed');
        this._producer = new Producer({
          autocreateTopics: true,
          ...this._config.client,
          serializers: stringSerializers,
        });
      }
      const allHeaders = {
        ...headers,
        ...(target.correlationId !== undefined && {
          [KafkaAdapter.CorrelationIdHeader]: target.correlationId,
        }),
      };
      await this._producer.send({
        messages: target.topics.map(topic => ({
          topic,
          key,
          value,
          headers: allHeaders,
        })),
      });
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
   * @param error - The error that occurred.
   * @param context - The optional Kafka execution context.
   */
  protected _emitError(error: any, context?: KafkaContext) {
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
   * Wraps multiple exceptions into an array of {@link OpraException}.
   *
   * @param exceptions - The array of exceptions to wrap.
   * @returns An array of wrapped exceptions.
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

/**
 * Namespace for KafkaAdapter related types and interfaces.
 */
export namespace KafkaAdapter {
  /**
   * Callback function for the next middleware in the interceptor chain.
   */
  export type NextCallback = () => Promise<any>;

  /**
   * Represents the operational status of the Kafka adapter.
   */
  export type Status = 'idle' | 'starting' | 'started' | 'closing';

  export type ClientOptions = BaseOptions;

  export type ConsumerOptions = _ConsumerOptions<any, any, any, any>;

  export type SubscribeOptions = StrictOmit<
    ConsumeOptions<any, any, any, any>,
    'topics'
  >;

  export type Message = _Message<any, any, any, any>;

  export type MessageHandler = (message: Message) => Promise<void>;

  /**
   * Configuration options for the Kafka adapter.
   */
  export interface Config extends PlatformAdapter.Options {
    /**
     * Kafka client options of `@platformatic/kafka`, such as `clientId` and
     * `bootstrapBrokers`. They are used by the admin client and by every
     * consumer, and override the same keys in `defaults.consumer` and
     * `consumers`.
     */
    client: ClientOptions;
    /**
     * Consumer configurations, keyed by consumer group ID. An operation
     * selects one with `.Kafka({ consumer: '<groupId>' })`. The group ID is
     * the key, so an entry has no `groupId` and no client options of its own.
     *
     * An operation that names a group missing from this map, or names none,
     * uses the group ID of `defaults.consumer`, or `'default'` when that has
     * none.
     */
    consumers?: Record<
      string,
      StrictOmit<ConsumerOptions, 'groupId' | keyof ClientOptions>
    >;
    /**
     * Defaults applied to every operation before its own settings.
     * Settings are merged in this order: `defaults`, then the operation's
     * `consumers` entry or inline options, then `client`.
     */
    defaults?: {
      /** Default consumer options. */
      consumer?: ConsumerOptions;
      /** Default subscription options. */
      subscribe?: SubscribeOptions;
    };
    /** Validation scope used to decode and encode messages. No scope is
     *  applied when not set. */
    scope?: string;
    /** Interceptors to wrap the execution of operations, in array order. Each
     *  calls `next()` to continue; the operation handler runs after the last
     *  one, and does not run when an interceptor skips `next()`. */
    interceptors?: (InterceptorFunction | IKafkaInterceptor)[];
    /**
     * Not used: setting it has no effect.
     *
     * @deprecated Will be removed in the next major version.
     */
    logExtra?: boolean;
  }

  /**
   * Options for a specific Kafka operation.
   */
  export interface OperationOptions {
    /**
     * Group ID or consumer configuration.
     */
    consumer?: string | ConsumerOptions;
    /**
     * Subscription options for the topic.
     */
    subscribe?: SubscribeOptions;
  }

  /**
   * Type definition for a Kafka interceptor function.
   */
  export type InterceptorFunction = IKafkaInterceptor['intercept'];

  /**
   * Interface for a Kafka interceptor class.
   */
  export interface IKafkaInterceptor {
    /**
     * Intercepts the execution of a Kafka operation.
     *
     * @param context - The Kafka execution context.
     * @param next - The next function in the chain.
     * @returns A promise that resolves to the result of the operation.
     */
    intercept(context: KafkaContext, next: NextCallback): Promise<any>;
  }

  /**
   * Event definitions for the Kafka adapter.
   */
  export interface Events {
    /** Emitted for errors, after they are logged and emitted on the
     *  `KafkaContext`. */
    error: [error: Error, context: KafkaContext | undefined];
    /** Emitted for every message received from Kafka, before it is handled. */
    message: [message: Message];
    /** Emitted when a new `KafkaContext` is created, before interceptors run. */
    'create-context': [context: KafkaContext];
    /** Emitted after the context's `before-execute` event, before the
     *  operation handler is called. */
    'context-before-execute': [context: KafkaContext];
    /** Emitted after the operation handler returns without an error. */
    'context-after-execute': [context: KafkaContext];
    /** Emitted when the operation ends, whether it succeeded or failed. */
    'context-finish': [context: KafkaContext];
  }
}
