import {
  ClientError,
  type ClientHandlerFn,
  type ClientInterceptor,
  type ClientInterceptorFn,
  runInterceptorChain,
} from '@opra/client';
import type { ErrorIssue, OperationResult } from '@opra/common';
import { Observable } from 'rxjs';
import { io, type ManagerOptions, type SocketOptions } from 'socket.io-client';

/**
 * The part of a Socket.IO client socket that {@link OpraSocketClient} uses. A `Socket` of
 * `socket.io-client` 4.6 or later has it, so a socket given to the constructor may come from
 * another copy of that package.
 */
export interface SocketLike {
  /** Whether the socket is connected. */
  readonly connected: boolean;

  /** Sends an event with no acknowledgement. */
  emit(event: string, ...args: any[]): any;

  /** Sends an event and resolves with its acknowledgement. */
  emitWithAck(event: string, ...args: any[]): Promise<any>;

  /** Returns the socket with a timeout for the next acknowledgement. */
  timeout(ms: number): {
    emitWithAck(event: string, ...args: any[]): Promise<any>;
  };

  /** Adds an event listener. */
  on(event: string, listener: (...args: any[]) => void): any;

  /** Removes an event listener. */
  off(event: string, listener?: (...args: any[]) => void): any;

  /** Closes the socket. */
  close?(): any;
}

/**
 * A request as interceptors see it. An interceptor may change it before passing it on.
 */
export interface SocketRequest {
  /** The event name. */
  event: string;
  /** The event arguments. */
  args: any[];
  /** Milliseconds to wait for the acknowledgement; `0` waits with no limit. */
  timeout: number;
}

/**
 * Sends a request and resolves with the acknowledgement as the server sent it: an
 * `OperationResult` object, errors included.
 */
export type SocketHandlerFn = ClientHandlerFn<SocketRequest>;

/**
 * An interceptor function. It calls `next` to send the request, and can change the request, the
 * acknowledgement or an error, or send the request again.
 */
export type SocketInterceptorFn = ClientInterceptorFn<SocketRequest>;

/**
 * An interceptor object, the alternative to {@link SocketInterceptorFn}.
 */
export type SocketInterceptor = ClientInterceptor<SocketRequest>;

/**
 * Client of an OPRA WebSocket API served with `@opra/socketio`.
 *
 * @remarks
 * Each request asks for an acknowledgement, which the server sends as an `OperationResult`. An
 * error in it rejects the request with a {@link ClientError}, as an HTTP error does with
 * `OpraHttpClient`.
 *
 * The client connects to a URL with `socket.io-client` itself, or sends through a socket it is
 * given.
 *
 * @example
 * ```ts
 * const client = new OpraSocketClient('https://api.example.com', {
 *   socket: { auth: { token } },
 * });
 * const mail = await client.request<MailResult>('send-mail', [{ to: 'a@b.c' }]);
 * client.close();
 * ```
 */
export class OpraSocketClient {
  /** The socket the client sends through. */
  readonly socket: SocketLike;
  /** Milliseconds a request waits for its acknowledgement by default; `0` waits with no limit. */
  timeout: number;
  /** Whether a request made while the socket is not connected is rejected at once. */
  failFast: boolean;
  /** The interceptors, the first one outermost. */
  readonly interceptors: (SocketInterceptorFn | SocketInterceptor)[];
  /** Whether the client created the socket, so close() closes it. */
  protected _ownsSocket: boolean;

  /**
   * @param urlOrSocket - The URL of the service, to connect to with `socket.io-client`, or a
   *   socket to send through, such as `io(url)`, which the client does not close.
   * @param options - Options.
   */
  constructor(
    urlOrSocket: string | SocketLike,
    options?: OpraSocketClient.Options,
  ) {
    if (typeof urlOrSocket === 'string') {
      this.socket = io(urlOrSocket, options?.socket);
      this._ownsSocket = true;
    } else {
      this.socket = urlOrSocket;
      this._ownsSocket = false;
    }
    this.timeout = options?.timeout ?? 30000;
    this.failFast = !!options?.failFast;
    this.interceptors = [...(options?.interceptors || [])];
  }

  /**
   * Sends a request and resolves with the payload of its result.
   *
   * @param event - The event name.
   * @param args - The event arguments.
   * @param options - Options of this request.
   * @returns The payload, `undefined` for an operation that returns none.
   * @throws {@link ClientError} when the server sends an error, the acknowledgement does not come
   *   in time, or `failFast` is on and the socket is not connected.
   */
  async request<T = any>(
    event: string,
    args?: any[],
    options?: OpraSocketClient.RequestOptions,
  ): Promise<T> {
    const result = await this.requestResult<T>(event, args, options);
    return result.payload as T;
  }

  /**
   * Sends a request and resolves with its whole result, for its other fields such as `message`
   * or `affected`.
   *
   * @param event - The event name.
   * @param args - The event arguments.
   * @param options - Options of this request.
   * @returns The result.
   * @throws {@link ClientError} as {@link OpraSocketClient.request} does.
   */
  async requestResult<T = any>(
    event: string,
    args?: any[],
    options?: OpraSocketClient.RequestOptions,
  ): Promise<OperationResult<T>> {
    if ((options?.failFast ?? this.failFast) && !this.socket.connected) {
      throw new ClientError({
        message: `The socket is not connected; request "${event}" is not sent`,
      });
    }
    const req: SocketRequest = {
      event,
      args: [...(args || [])],
      timeout: options?.timeout ?? this.timeout,
    };
    const ack = await runInterceptorChain(this.interceptors, req, r =>
      this._send(r),
    );
    return toResult(event, ack);
  }

  /**
   * Sends an event with no acknowledgement. Nothing tells whether the server took it, and its
   * errors are lost; use {@link OpraSocketClient.request} unless that is meant.
   *
   * @param event - The event name.
   * @param args - The event arguments.
   */
  emit(event: string, ...args: any[]): void {
    this.socket.emit(event, ...args);
  }

  /**
   * Listens to an event the server sends.
   *
   * @param event - The event name.
   * @param listener - Called with the event arguments.
   * @returns A function that removes the listener.
   */
  on<A extends any[] = any[]>(
    event: string,
    listener: (...args: A) => void,
  ): () => void {
    const fn = (...args: any[]) => listener(...(args as A));
    this.socket.on(event, fn);
    return () => this.socket.off(event, fn);
  }

  /**
   * Returns an observable of an event the server sends. It listens while subscribed, and gives
   * the arguments of each event as an array.
   *
   * @param event - The event name.
   */
  events<A extends any[] = any[]>(event: string): Observable<A> {
    return new Observable<A>(subscriber =>
      this.on<A>(event, (...args) => subscriber.next(args)),
    );
  }

  /** Whether the socket is connected. */
  get connected(): boolean {
    return this.socket.connected;
  }

  /**
   * Closes the socket the client created from a URL. A socket given to the client is left open:
   * its owner closes it.
   */
  close(): void {
    if (this._ownsSocket) this.socket.close?.();
  }

  /** Sends a request and resolves with its acknowledgement. */
  protected async _send(req: SocketRequest): Promise<any> {
    if (!(req.timeout > 0))
      return this.socket.emitWithAck(req.event, ...req.args);
    try {
      return await this.socket
        .timeout(req.timeout)
        .emitWithAck(req.event, ...req.args);
    } catch (e: any) {
      throw new ClientError(
        {
          message: `Request "${req.event}" timed out after ${req.timeout} ms`,
        },
        e,
      );
    }
  }
}

/**
 * Types used by {@link OpraSocketClient}.
 */
export namespace OpraSocketClient {
  export interface Options {
    /**
     * Options of `io()` of `socket.io-client`, such as `auth` and `transports`, used when the
     * client connects to a URL.
     */
    socket?: Partial<ManagerOptions & SocketOptions>;
    /**
     * Milliseconds a request waits for its acknowledgement; `0` waits with no limit.
     *
     * @defaultValue 30000
     */
    timeout?: number;
    /**
     * Rejects a request at once when the socket is not connected. Otherwise Socket.IO keeps it
     * and sends it after connecting, within the timeout.
     *
     * @defaultValue false
     */
    failFast?: boolean;
    /** Interceptors, the first one outermost. */
    interceptors?: (SocketInterceptorFn | SocketInterceptor)[];
  }

  export interface RequestOptions {
    /** Milliseconds to wait for the acknowledgement, instead of the client's `timeout`. */
    timeout?: number;
    /** Overrides the client's `failFast` for this request. */
    failFast?: boolean;
  }
}

/**
 * Reads an acknowledgement as an `OperationResult`. One that has errors throws; a value of
 * another shape, from a server that is not OPRA, is taken as the payload.
 */
function toResult(event: string, ack: any): OperationResult {
  if (
    !ack ||
    typeof ack !== 'object' ||
    Array.isArray(ack) ||
    // An operation that returns nothing is acknowledged with an empty OperationResult
    !(
      Object.keys(ack).length === 0 ||
      'payload' in ack ||
      'errors' in ack ||
      'message' in ack
    )
  ) {
    return { payload: ack } as OperationResult;
  }
  const errors: ErrorIssue[] | undefined = ack.errors;
  if (Array.isArray(errors) && errors.length) {
    const status = errors[0].status;
    throw new ClientError({
      message: errors[0].message || `Request "${event}" failed`,
      issues: errors,
      status: typeof status === 'number' ? status : undefined,
    });
  }
  return ack;
}
