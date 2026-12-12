import {
  ClientError,
  type ClientHandlerFn,
  type ClientInterceptor,
  type ClientInterceptorFn,
  runInterceptorChain,
} from '@opra/client';
import {
  Producer,
  type ProduceResult,
  type ProducerOptions,
  stringSerializers,
} from '@platformatic/kafka';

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
}

/** Sends a message and resolves with the producer's result. */
export type KafkaHandlerFn = ClientHandlerFn<KafkaPublishRequest>;

/** An interceptor function of {@link OpraKafkaClient}. */
export type KafkaInterceptorFn = ClientInterceptorFn<KafkaPublishRequest>;

/** An interceptor object of {@link OpraKafkaClient}. */
export type KafkaInterceptor = ClientInterceptor<KafkaPublishRequest>;

/**
 * Client of an OPRA message queue API served with `@opra/kafka`: it publishes messages to the
 * topics the API's operations consume.
 *
 * @remarks
 * The client creates its producer with `@platformatic/kafka` and closes it in
 * {@link OpraKafkaClient.close}. Keys, values and headers are sent as strings, as the
 * `@opra/kafka` adapter reads them: a string as it is, a `Date` as ISO text, anything else as
 * JSON.
 *
 * @example
 * ```ts
 * const client = new OpraKafkaClient({ brokers: ['localhost:9092'], clientId: 'mail-service' });
 * await client.publish('email-channel', { to: 'a@b.c' }, { key: 'm1' });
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

  /**
   * @param options - Options.
   */
  constructor(options: OpraKafkaClient.Options) {
    if (options.instance) {
      this.producer = options.instance;
      this._ownsProducer = false;
    } else {
      if (!options.brokers?.length)
        throw new TypeError('OpraKafkaClient needs "brokers" or "instance"');
      this.producer = new Producer({
        autocreateTopics: true,
        ...options.producer,
        clientId: options.clientId || 'opra-client',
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
   * Closes the producer the client created. A producer given as `instance` is left open: its
   * owner closes it.
   */
  async close(): Promise<void> {
    if (this._ownsProducer) await this.producer.close();
  }

  /** Sends a message with the producer. */
  protected async _send(req: KafkaPublishRequest): Promise<ProduceResult> {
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
     * The client id the producer connects with.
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

/** Writes a value as the string the `@opra/kafka` adapter decodes. */
function toText(value: any): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return String(value);
  return JSON.stringify(value);
}
