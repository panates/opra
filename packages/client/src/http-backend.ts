import type { ApiDocument } from '@opra/common';
import { Observable } from 'rxjs';
import type { HttpEvent } from './interfaces/http-event.js';
import type { HttpHandler } from './interfaces/http-handler.js';
import type {
  HttpInterceptor,
  HttpInterceptorFn,
} from './interfaces/http-interceptor.js';

/**
 * Base class for HTTP backends, the transport layer of a client.
 *
 * @remarks
 * A backend takes a prepared request and returns an `Observable` of
 * {@link HttpEvent}. Clients build requests the same way whatever the backend,
 * so swapping the backend changes only how requests are sent. The shipped
 * implementations are {@link FetchBackend} (used by {@link OpraHttpClient}) and
 * `AngularBackend` in `@opra/angular`.
 *
 * @example
 * A backend that answers from fixtures, for tests:
 * ```ts
 * import {
 *   HttpBackend,
 *   HttpClientBase,
 *   type HttpEvent,
 *   HttpEventType,
 *   HttpResponse,
 * } from '@opra/client';
 * import { Observable } from 'rxjs';
 *
 * class MockBackend extends HttpBackend {
 *   private fixtures = new Map<string, any>();
 *
 *   constructor(serviceUrl: string) {
 *     super(serviceUrl);
 *   }
 *
 *   fixture(path: string, body: any) {
 *     this.fixtures.set(path, body);
 *     return this;
 *   }
 *
 *   handle(init: HttpBackend.RequestInit): Observable<HttpEvent> {
 *     return new Observable<HttpEvent>(subscriber => {
 *       const url = new URL(init.url, this.serviceUrl);
 *       const body = this.fixtures.get(url.pathname) ?? null;
 *       subscriber.next({
 *         type: HttpEventType.Response,
 *         request: init,
 *         response: new HttpResponse({ status: body ? 200 : 404, body }),
 *       });
 *       subscriber.complete();
 *     });
 *   }
 * }
 *
 * class MockClient extends HttpClientBase {
 *   readonly backend: MockBackend;
 *
 *   constructor(serviceUrl = 'http://localhost') {
 *     const backend = new MockBackend(serviceUrl);
 *     super(backend);
 *     this.backend = backend;
 *   }
 * }
 * ```
 */
export abstract class HttpBackend implements HttpHandler {
  /** The API document associated with this backend */
  document?: ApiDocument;
  /**
   * The base URL of the service in normalized form: query and fragment
   * removed, ending with a slash.
   */
  readonly serviceUrl: string;
  /**
   * Interceptors that every request passes through, in order, before it
   * reaches the transport. An interceptor is an object with an `intercept()`
   * method or a function of the same form.
   */
  interceptors?: (HttpInterceptor<any> | HttpInterceptorFn<any>)[];

  /**
   * Creates a new instance of HttpBackend.
   *
   * @param serviceUrl - The base URL of the service. It is normalized: query
   * and fragment are removed and a trailing slash is added.
   * @param options - Configuration options.
   */
  protected constructor(serviceUrl: string, options?: HttpBackend.Options) {
    this.document = options?.document;
    const u = new URL(serviceUrl);
    this.serviceUrl = u.toString().split('?')[0].split('#')[0];
    if (!this.serviceUrl.endsWith('/')) this.serviceUrl += '/';
  }

  /**
   * Handles the request and returns an observable of {@link HttpEvent}.
   *
   * @remarks
   * Implementations send the request when the observable is subscribed, emit
   * events as the request progresses (see {@link HttpEvent} for the order),
   * end with a `Response` event and then complete. A transport failure is
   * reported with `error`.
   *
   * @param init - The request initialization parameters.
   * @returns An observable of HttpEvent.
   */
  abstract handle(init: HttpBackend.RequestInit): Observable<HttpEvent>;
}

export namespace HttpBackend {
  /** Configuration options for HttpBackend */
  export interface Options {
    /** The API document associated with this backend */
    document?: ApiDocument;
  }

  /** Request initialization parameters for HttpBackend */
  export interface RequestInit {
    /** HTTP method (GET, POST, etc.) */
    method: string;
    /** The target URL */
    url: string | URL;
    /** HTTP headers */
    headers?: Headers;
    /** Request body */
    body?: any;
  }
}
