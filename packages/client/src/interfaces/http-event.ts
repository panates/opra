import type { HttpResponse } from '../http-response.js';

/**
 * An event emitted by a backend while it handles a request.
 *
 * @remarks
 * Observing a request in `HttpObserveType.Events` mode emits these events in
 * this order:
 *
 * 1. `Sent`: the request was dispatched.
 * 2. `UploadProgress`: while the body is uploaded (only with `reportProgress: true`).
 * 3. `ResponseHeader`: status and headers arrived.
 * 4. `DownloadProgress`: while the body is read (only with `reportProgress: true`).
 * 5. `Response`: the full response; always the last event.
 *
 * A request that is part of a bundle emits only `ResponseHeader` and
 * `Response`. Interceptors and custom backends can add `User` events.
 *
 * @typeParam T - Type of the response body.
 * @typeParam TResponseExt - Extra members of the response object.
 */
export type HttpEvent<T = any, TResponseExt = {}> =
  | HttpSentEvent
  | HttpProgressEvent
  | HttpResponseHeaderEvent<TResponseExt>
  | HttpResponseEvent<T, TResponseExt>
  | HttpUserEvent;

/**
 * Type enumeration for the different kinds of `HttpEvent`.
 */
export enum HttpEventType {
  /**
   * The request was sent out over the wire.
   */
  Sent = 'Sent',

  /**
   * A download or upload progress event was received.
   */
  UploadProgress = 'UploadProgress',

  /**
   * The response status code and headers were received.
   */
  ResponseHeader = 'ResponseHeader',

  /**
   * A download or upload progress event was received.
   */
  DownloadProgress = 'DownloadProgress',

  /**
   * The full response including the body was received.
   */
  Response = 'Response',

  /**
   * A custom event from an interceptor or a backend.
   */
  User = 'User',
}

interface HttpEventBase {
  /** Kind of the event. */
  type: HttpEventType;
  /**
   * The request the event belongs to, in the form the backend uses: a DOM
   * `Request` for `FetchBackend`, an Angular `HttpRequest` for
   * `AngularBackend`, the request context for a bundled request.
   */
  request: any;
}

/**
 * Emitted right after the request is dispatched.
 */
export interface HttpSentEvent extends HttpEventBase {
  type: HttpEventType.Sent;
}

interface HttpProgressEvent extends HttpEventBase {
  type: HttpEventType.DownloadProgress | HttpEventType.UploadProgress;
  /**
   * Number of bytes transferred so far.
   */
  loaded: number;
  /**
   * Total number of bytes, taken from the `Content-Length` header.
   * Missing or 0 when it is not known.
   */
  total?: number;
}

/**
 * Emitted while the response body is read. Sent only when the request has
 * `reportProgress: true`.
 */
export interface HttpDownloadProgressEvent extends HttpProgressEvent {
  type: HttpEventType.DownloadProgress;
}

/**
 * Emitted while the request body is uploaded. Sent only when the request has
 * `reportProgress: true`.
 */
export interface HttpUploadProgressEvent extends HttpProgressEvent {
  type: HttpEventType.UploadProgress;
}

/**
 * Emitted when the status and headers arrive, before the body is read.
 *
 * @typeParam TResponseExt - Extra members of the response object.
 */
export interface HttpResponseHeaderEvent<
  TResponseExt = {},
> extends HttpEventBase {
  type: HttpEventType.ResponseHeader;
  /**
   * The response without a body.
   */
  response: HttpResponse<never> & TResponseExt;
}

/**
 * Emitted with the full response, headers and parsed body. Always the last
 * event of a request.
 *
 * @typeParam T - Type of the response body.
 * @typeParam TResponseExt - Extra members of the response object.
 */
export interface HttpResponseEvent<
  T = any,
  TResponseExt = {},
> extends HttpEventBase {
  type: HttpEventType.Response;
  /**
   * The full response.
   */
  response: HttpResponse<T> & TResponseExt;
}

/**
 * A custom event emitted by an interceptor or a custom backend. It can carry
 * any extra members.
 */
export interface HttpUserEvent extends HttpEventBase {
  type: HttpEventType.User;

  [key: string | number | symbol]: any;
}
