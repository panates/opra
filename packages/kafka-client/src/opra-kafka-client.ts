import { randomUUID } from 'node:crypto';
import {
  ClientError,
  type ClientHandlerFn,
  type ClientInterceptor,
  type ClientInterceptorFn,
  runInterceptorChain,
} from '@opra/client';
import {
  Consumer,
  type ConsumerOptions,
  type Message,
  type MessagesStream,
  Producer,
  type ProduceResult,
  type ProducerOptions,
  stringDeserializers,
  stringSerializers,
} from '@platformatic/kafka';

/** The request header that names the topic `@opra/kafka` writes the reply to. */
const REPLY_TO_HEADER = 'opra-reply-to';
/** The header that pairs a reply with its request. */
const CORRELATION_ID_HEADER = 'opra-correlation-id';
/** The header that marks a reply as an error reply. */
const ERROR_HEADER = 'opra-error';

/** The producer the client sends with: keys, values and headers are strings. */
export type KafkaStringProducer = Producer<string, string, string, string>;

/**
 * A message as interceptors see it. An interceptor may change it before passing it on.
 */
export interface KafkaPublishRequest {
  /** The topic. */
  channel: string;
  /** The payload. `undefined` sends a message with no value (a tombstone). */
  payload: any;
  /** The message key. */
  key?: any;
  /** The message headers; `undefined` values are left out. */
  headers?: Record<string, any>;
  /** The partition, instead of the one the partitioner picks. */
  partition?: number;
  /** The message timestamp. */
  timestamp?: bigint;
  /** Whether the message is a request that waits for a reply, sent by `request()`. */
  rpc?: boolean;
  /** For a request, how long to wait for the reply, in milliseconds. */
  timeout?: number;
}

/**
 * Sends a message and resolves with the producer's result, or, for a request, with the
 * reply's payload.
 */
export type KafkaHandlerFn = ClientHandlerFn<KafkaPublishRequest>;

/** An interceptor function of {@link OpraKafkaClient}. */
export type KafkaInterceptorFn = ClientInterceptorFn<KafkaPublishRequest>;

/** An interceptor object of {@link OpraKafkaClient}. */
export type KafkaInterceptor = ClientInterceptor<KafkaPublishRequest>;

/**
 * Client of an OPRA message queue API served with `@opra/kafka`: it publishes messages to the
 * topics the API's operations consume, and sends requests that wait for the operation's reply.
 *
 * @remarks
 * The client creates its producer with `@platformatic/kafka` and closes it in
 * {@link OpraKafkaClient.close}. Keys, values and headers are sent as strings, as the
 * `@opra/kafka` adapter reads them: a string as it is, a `Date` as ISO text, anything else as
 * JSON.
 *
 * Requests ask the adapter to write the reply to a reply topic, `<clientId>.replies` unless
 * `rpc.replyTopic` says otherwise. Every client reads that topic with a consumer group of its
 * own and takes the replies to its own requests, so the instances of an application can share
 * it.
 *
 * @example
 * ```ts
 * const client = new OpraKafkaClient({ brokers: ['localhost:9092'], clientId: 'mail-service' });
 * await client.publish('email-channel', { to: 'a@b.c' }, { key: 'm1' });
 * const result = await client.request('mail-lookup', { id: 1 });
 * await client.close();
 * ```
 */
export class OpraKafkaClient {
  /** The producer the client sends with. */
  readonly producer: KafkaStringProducer;
  /** The interceptors, the first one outermost. */
  readonly interceptors: (KafkaInterceptorFn | KafkaInterceptor)[];
  /** Whether the client created the producer, so close() closes it. */
  protected _ownsProducer: boolean;
  /** The client id, also the prefix of the default reply topic. */
  protected _clientId: string;
  /** The brokers the reply consumer connects to. */
  protected _brokers?: string[];
  /** Options of requests. */
  protected _rpcOptions: OpraKafkaClient.RpcOptions;
  /** The reply consumer, created on the first request. */
  protected _replyListener?: Promise<ReplyListener>;
  /** The requests waiting for a reply, by correlation id. */
  protected _pending = new Map<string, PendingRequest>();

  /**
   * @param options - Options.
   */
  constructor(options: OpraKafkaClient.Options) {
    this._clientId = options.clientId || 'opra-client';
    this._brokers = options.brokers;
    this._rpcOptions = { ...options.rpc };
    if (options.instance) {
      this.producer = options.instance;
      this._ownsProducer = false;
    } else {
      if (!options.brokers?.length)
        throw new TypeError('OpraKafkaClient needs "brokers" or "instance"');
      this.producer = new Producer({
        autocreateTopics: true,
        ...options.producer,
        clientId: this._clientId,
        bootstrapBrokers: options.brokers,
        serializers: stringSerializers,
      } as ProducerOptions<string, string, string, string>);
      this._ownsProducer = true;
    }
    this.interceptors = [...(options.interceptors || [])];
  }

  /**
   * Publishes a message to a topic.
   *
   * @param channel - The topic.
   * @param payload - The payload. `undefined` sends a message with no value (a tombstone).
   * @param options - The key, headers and other fields of the message.
   * @returns The producer's result, with the offsets the message was written at.
   * @throws {@link ClientError} when the producer fails, with its error as `cause`.
   */
  async publish(
    channel: string,
    payload: any,
    options?: OpraKafkaClient.PublishOptions,
  ): Promise<OpraKafkaClient.PublishResult> {
    const req: KafkaPublishRequest = { ...options, channel, payload };
    return runInterceptorChain(this.interceptors, req, r => this._send(r));
  }

  /**
   * Sends a request to a topic and resolves with the reply of the operation, as the
   * `@opra/kafka` adapter writes it: the operation's result, or `undefined` for an empty
   * reply. The first request creates the reply consumer and waits until it reads.
   *
   * @param channel - The topic.
   * @param payload - The payload.
   * @param options - The key, headers and other fields of the message, and the timeout.
   * @returns The payload of the reply.
   * @throws {@link ClientError} when the operation replies with errors, with them as `issues`;
   * when sending fails; or when no reply comes in time.
   */
  async request<T = any>(
    channel: string,
    payload: any,
    options?: OpraKafkaClient.RequestOptions,
  ): Promise<T> {
    const req: KafkaPublishRequest = {
      ...options,
      channel,
      payload,
      rpc: true,
    };
    return runInterceptorChain(this.interceptors, req, r => this._send(r));
  }

  /**
   * Closes the producer the client created and the reply consumer. A producer given as
   * `instance` is left open: its owner closes it. Requests still waiting are rejected.
   */
  async close(): Promise<void> {
    for (const pending of this._pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new ClientError({ message: 'The client was closed' }));
    }
    this._pending.clear();
    const listener = this._replyListener;
    this._replyListener = undefined;
    if (listener) {
      await listener.then(l => l.consumer.close(true)).catch(() => undefined);
    }
    if (this._ownsProducer) await this.producer.close();
  }

  /** Sends a message with the producer, or a request that waits for its reply. */
  protected async _send(req: KafkaPublishRequest): Promise<any> {
    if (req.rpc) return this._request(req);
    return this._produce(req);
  }

  /** Sends a request and waits for the reply with its correlation id. */
  protected async _request(req: KafkaPublishRequest): Promise<any> {
    const timeout = req.timeout ?? this._rpcOptions.timeout ?? 30000;
    const deadline = Date.now() + timeout;
    const noReply = () =>
      new ClientError({
        message: `No reply from "${req.channel}" in ${timeout} ms`,
      });
    /* The wait for the reply consumer counts against the timeout too */
    let listener: ReplyListener;
    let readyTimer: NodeJS.Timeout | undefined;
    try {
      listener = await Promise.race([
        this._getReplyListener(),
        new Promise<never>((_, reject) => {
          readyTimer = setTimeout(() => reject(noReply()), timeout);
        }),
      ]);
    } catch (e: any) {
      if (e instanceof ClientError) throw e;
      throw new ClientError(
        {
          message: `Could not read replies for "${req.channel}": ${e?.message || e}`,
        },
        e,
      );
    } finally {
      clearTimeout(readyTimer);
    }
    const correlationId = randomUUID();
    const reply = new Promise<Message<string, string, string, string>>(
      (resolve, reject) => {
        const timer = setTimeout(
          () => {
            this._pending.delete(correlationId);
            reject(noReply());
          },
          Math.max(deadline - Date.now(), 0),
        );
        this._pending.set(correlationId, { resolve, reject, timer });
      },
    );
    /* The timeout may fire while the request is still being sent, before `reply` is awaited:
     * an unhandled rejection would reach every handler of the process */
    reply.catch(() => undefined);
    try {
      await this._produce({
        ...req,
        headers: {
          ...req.headers,
          [REPLY_TO_HEADER]: listener.topic,
          [CORRELATION_ID_HEADER]: correlationId,
        },
      });
    } catch (e) {
      const pending = this._pending.get(correlationId);
      this._pending.delete(correlationId);
      if (pending) clearTimeout(pending.timer);
      throw e;
    }
    const message = await reply;
    let body: any;
    if (message.value != null && message.value !== '') {
      try {
        body = JSON.parse(message.value);
      } catch (e: any) {
        throw new ClientError(
          { message: `Invalid reply from "${req.channel}": ${e.message}` },
          e,
        );
      }
    }
    if (message.headers?.get(ERROR_HEADER) === 'true') {
      const errors: any[] = Array.isArray(body?.errors) ? body.errors : [];
      const status = errors[0]?.status;
      throw new ClientError({
        message: errors[0]?.message || `Request to "${req.channel}" failed`,
        issues: errors,
        status: typeof status === 'number' ? status : undefined,
      });
    }
    return body;
  }

  /**
   * Creates the reply consumer on first use. It joins a consumer group of its own, reads the
   * reply topic from its end, and is ready once it knows the end offsets: a reply written
   * after that is not missed.
   */
  protected _getReplyListener(): Promise<ReplyListener> {
    if (this._replyListener) return this._replyListener;
    const promise = (async (): Promise<ReplyListener> => {
      const brokers =
        this._rpcOptions.consumer?.bootstrapBrokers || this._brokers;
      if (!brokers?.length)
        throw new TypeError('Requests need "brokers" to read replies from');
      const topic = this._rpcOptions.replyTopic || this._clientId + '.replies';
      const consumer = new Consumer({
        autocreateTopics: true,
        ...this._rpcOptions.consumer,
        clientId: this._clientId,
        bootstrapBrokers: brokers,
        groupId: 'opra-reply-' + randomUUID(),
        deserializers: stringDeserializers,
      } as ConsumerOptions<string, string, string, string>);
      try {
        const stream: MessagesStream<string, string, string, string> =
          await consumer.consume({
            topics: [topic],
            mode: 'latest',
            autocommit: false,
          });
        await new Promise<void>((resolve, reject) => {
          stream.once('offsets', () => {
            stream.off('error', reject);
            resolve();
          });
          stream.once('error', reject);
        });
        stream.on('data', message => this._onReply(message));
        stream.on('error', () => undefined);
      } catch (e) {
        await consumer.close(true).catch(() => undefined);
        throw e;
      }
      return { consumer, topic };
    })();
    this._replyListener = promise;
    promise.catch(() => {
      if (this._replyListener === promise) this._replyListener = undefined;
    });
    return promise;
  }

  /** Settles the request a reply belongs to; replies to other clients are skipped. */
  protected _onReply(message: Message<string, string, string, string>) {
    const id = message.headers?.get(CORRELATION_ID_HEADER);
    const pending = id ? this._pending.get(id) : undefined;
    if (!pending) return;
    this._pending.delete(id!);
    clearTimeout(pending.timer);
    pending.resolve(message);
  }

  /** Sends a message with the producer. */
  protected async _produce(req: KafkaPublishRequest): Promise<ProduceResult> {
    let headers: Record<string, string> | undefined;
    if (req.headers) {
      headers = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers[k] = toText(v)!;
      }
    }
    try {
      return await this.producer.send({
        messages: [
          {
            topic: req.channel,
            key: toText(req.key),
            value: toText(req.payload),
            headers,
            partition: req.partition,
            timestamp: req.timestamp,
          },
        ],
      });
    } catch (e: any) {
      throw new ClientError(
        {
          message: `Could not publish to "${req.channel}": ${e?.message || e}`,
        },
        e,
      );
    }
  }
}

/**
 * Types used by {@link OpraKafkaClient}.
 */
export namespace OpraKafkaClient {
  /** The result of a publish: the offsets the message was written at. */
  export type PublishResult = ProduceResult;

  export interface Options {
    /** Addresses of the brokers to connect to, such as `localhost:9092`. */
    brokers?: string[];
    /**
     * The client id the producer and the reply consumer connect with. The reply topic is
     * `<clientId>.replies` unless `rpc.replyTopic` is given.
     *
     * @defaultValue 'opra-client'
     */
    clientId?: string;
    /**
     * Other options of the `@platformatic/kafka` producer, such as `acks`, `compression` and
     * `sasl`. Topics are created on first use unless `autocreateTopics` is `false`.
     */
    producer?: Partial<
      Omit<
        ProducerOptions<string, string, string, string>,
        'clientId' | 'bootstrapBrokers' | 'serializers'
      >
    >;
    /**
     * A producer to send with instead of creating one. It must use `stringSerializers`;
     * {@link OpraKafkaClient.close} leaves it open.
     */
    instance?: KafkaStringProducer;
    /** Interceptors, the first one outermost. */
    interceptors?: (KafkaInterceptorFn | KafkaInterceptor)[];
    /** Options of requests sent with `request()`. */
    rpc?: RpcOptions;
  }

  export interface RpcOptions {
    /**
     * The topic replies are written to. The instances of an application can share it: each
     * reads it with a consumer group of its own.
     *
     * @defaultValue `<clientId>.replies`
     */
    replyTopic?: string;
    /**
     * How long a request waits for its reply, in milliseconds, unless the request sets
     * `timeout`.
     *
     * @defaultValue 30000
     */
    timeout?: number;
    /**
     * Other options of the `@platformatic/kafka` consumer that reads replies, such as `sasl`.
     * Its brokers default to `brokers`.
     */
    consumer?: Partial<
      Omit<
        ConsumerOptions<string, string, string, string>,
        'clientId' | 'groupId' | 'deserializers'
      >
    >;
  }

  export interface RequestOptions<
    TKey = any,
    THeaders extends Record<string, any> = Record<string, any>,
  > extends PublishOptions<TKey, THeaders> {
    /** How long to wait for the reply, in milliseconds. */
    timeout?: number;
  }

  export interface PublishOptions<
    TKey = any,
    THeaders extends Record<string, any> = Record<string, any>,
  > {
    /** The message key. */
    key?: TKey;
    /** The message headers; `undefined` values are left out. */
    headers?: THeaders;
    /** The partition, instead of the one the partitioner picks. */
    partition?: number;
    /** The message timestamp. */
    timestamp?: bigint;
  }
}

/** The reply consumer and the topic it reads. */
interface ReplyListener {
  consumer: Consumer<string, string, string, string>;
  topic: string;
}

/** A request waiting for its reply. */
interface PendingRequest {
  resolve: (message: Message<string, string, string, string>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/** Writes a value as the string the `@opra/kafka` adapter decodes. */
function toText(value: any): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return String(value);
  return JSON.stringify(value);
}
