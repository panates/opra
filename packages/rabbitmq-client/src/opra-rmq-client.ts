import {
  ClientError,
  type ClientHandlerFn,
  type ClientInterceptor,
  type ClientInterceptorFn,
  runInterceptorChain,
} from '@opra/client';
import {
  Connection,
  type ConnectionOptions,
  type Envelope,
  type Publisher,
  type PublisherProps,
} from 'rabbitmq-client';

/**
 * A message as interceptors see it. An interceptor may change it before passing it on.
 */
export interface RMQPublishRequest extends OpraRMQClient.PublishOptions {
  /** The queue the operation consumes; the routing key unless `routingKey` is given. */
  channel: string;
  /** The payload. A string or `Buffer` is sent as it is, anything else as JSON. */
  payload: any;
}

/** Sends a message and resolves when the broker has it. */
export type RMQHandlerFn = ClientHandlerFn<RMQPublishRequest>;

/** An interceptor function of {@link OpraRMQClient}. */
export type RMQInterceptorFn = ClientInterceptorFn<RMQPublishRequest>;

/** An interceptor object of {@link OpraRMQClient}. */
export type RMQInterceptor = ClientInterceptor<RMQPublishRequest>;

/**
 * Client of an OPRA message queue API served with `@opra/rabbitmq`: it publishes messages to the
 * queues the API's operations consume.
 *
 * @remarks
 * The client creates its connection with `rabbitmq-client` and closes it in
 * {@link OpraRMQClient.close}. A message goes through the default exchange to the queue named by
 * the channel, unless `exchange` is given. With `confirm` (the default) `publish()` resolves when
 * the broker has the message.
 *
 * @example
 * ```ts
 * const client = new OpraRMQClient({ url: 'amqp://guest:guest@localhost:5672' });
 * await client.publish('email-channel', { to: 'a@b.c' }, { headers: { priority: 1 } });
 * await client.close();
 * ```
 */
export class OpraRMQClient {
  /** The connection the client publishes through. */
  readonly connection: Connection;
  /** The interceptors, the first one outermost. */
  readonly interceptors: (RMQInterceptorFn | RMQInterceptor)[];
  /** Whether the client created the connection, so close() closes it. */
  protected _ownsConnection: boolean;
  /** Options of the publisher, created on the first publish. */
  protected _publisherProps: PublisherProps;
  protected _publisher?: Publisher;

  /**
   * @param options - Options. With none, the client connects to `amqp://localhost`.
   */
  constructor(options?: OpraRMQClient.Options) {
    if (options?.instance) {
      this.connection = options.instance;
      this._ownsConnection = false;
    } else {
      this.connection = new Connection(
        options?.connection || options?.url || undefined,
      );
      this._ownsConnection = true;
    }
    this._publisherProps = {
      confirm: options?.confirm ?? true,
      ...options?.publisher,
    };
    this.interceptors = [...(options?.interceptors || [])];
  }

  /**
   * Publishes a message to the queue of a channel.
   *
   * @param channel - The queue the operation consumes.
   * @param payload - The payload. A string or `Buffer` is sent as it is, anything else as JSON.
   * @param options - The headers, exchange and other fields of the message.
   * @throws {@link ClientError} when publishing fails, with the error as `cause`.
   */
  async publish(
    channel: string,
    payload: any,
    options?: OpraRMQClient.PublishOptions,
  ): Promise<void> {
    const req: RMQPublishRequest = { ...options, channel, payload };
    await runInterceptorChain(this.interceptors, req, r => this._send(r));
  }

  /**
   * Closes the publisher, and the connection when the client created it. A connection given as
   * `instance` is left open: its owner closes it.
   */
  async close(): Promise<void> {
    const publisher = this._publisher;
    this._publisher = undefined;
    await publisher?.close();
    if (this._ownsConnection) await this.connection.close();
  }

  /** Sends a message with the publisher, created on first use. */
  protected async _send(req: RMQPublishRequest): Promise<void> {
    const { channel, payload, headers, routingKey, exchange, ...fields } = req;
    let outHeaders: Record<string, any> | undefined;
    if (headers) {
      outHeaders = {};
      for (const [k, v] of Object.entries(headers)) {
        if (v !== undefined)
          outHeaders[k] = v instanceof Date ? v.toISOString() : v;
      }
    }
    const isRaw = typeof payload === 'string' || Buffer.isBuffer(payload);
    const envelope: Envelope = {
      contentType: isRaw
        ? typeof payload === 'string'
          ? 'text/plain'
          : 'application/octet-stream'
        : 'application/json',
      ...fields,
      exchange: exchange ?? '',
      routingKey: routingKey ?? channel,
      headers: outHeaders,
    };
    try {
      this._publisher =
        this._publisher ||
        this.connection.createPublisher(this._publisherProps);
      await this._publisher.send(
        envelope,
        isRaw ? payload : JSON.stringify(payload ?? null),
      );
    } catch (e: any) {
      throw new ClientError(
        { message: `Could not publish to "${channel}": ${e?.message || e}` },
        e,
      );
    }
  }
}

/**
 * Types used by {@link OpraRMQClient}.
 */
export namespace OpraRMQClient {
  export interface Options {
    /** The address of the broker, such as `amqp://guest:guest@localhost:5672`. */
    url?: string;
    /** Connection options of `rabbitmq-client`, instead of `url`. */
    connection?: ConnectionOptions;
    /** A connection to publish through instead of creating one; `close()` leaves it open. */
    instance?: Connection;
    /**
     * Waits for the broker to confirm each message.
     *
     * @defaultValue true
     */
    confirm?: boolean;
    /** Other options of the `rabbitmq-client` publisher, such as `maxAttempts`. */
    publisher?: PublisherProps;
    /** Interceptors, the first one outermost. */
    interceptors?: (RMQInterceptorFn | RMQInterceptor)[];
  }

  export interface PublishOptions<
    THeaders extends Record<string, any> = Record<string, any>,
  > {
    /** The message headers; `undefined` values are left out, a `Date` is sent as ISO text. */
    headers?: THeaders;
    /**
     * The exchange to publish to.
     *
     * @defaultValue '' (the default exchange, which routes to the queue named by the key)
     */
    exchange?: string;
    /** The routing key, instead of the channel. */
    routingKey?: string;
    /** Whether the broker keeps the message on disk. */
    durable?: boolean;
    /** Milliseconds, as text, after which the broker drops the message. */
    expiration?: string;
    /** The message priority. */
    priority?: number;
    /** The message id. */
    messageId?: string;
    /** The correlation id. */
    correlationId?: string;
    /** The content type, instead of the one the payload gives. */
    contentType?: string;
  }
}
