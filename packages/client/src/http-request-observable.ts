import typeIs from '@browsery/type-is';
import { omit } from '@jsopen/objects';
import { MimeTypes, type URLSearchParamsInit } from '@opra/common';
import { lastValueFrom, Observable, ReplaySubject } from 'rxjs';
import { uid } from 'uid';
import { ClientError } from './client-error.js';
import { kBackend, kContext } from './constants.js';
import { HttpObserveType } from './enums/http-observable-type.enum.js';
import { HttpBackend } from './http-backend.js';
import { HttpInterceptorHandler } from './http-interceptor-handler.js';
import { HttpResponse } from './http-response.js';
import { type HttpEvent, HttpEventType } from './interfaces/http-event.js';

/**
 * A lazy, chainable HTTP request, returned by every request method of the
 * clients.
 *
 * @remarks
 * Set headers, query parameters, options and the observe mode with the
 * chainable methods. Nothing is sent until the observable is subscribed or
 * `getBody()` / `getResponse()` is called; each subscription sends the
 * request again. It is an RxJS `Observable` but not a promise: use
 * `getBody()` or `getResponse()` to await it.
 *
 * A request passed to `bundle()` or `transaction()` never sends itself; it
 * resolves from the bundle's response.
 *
 * @example
 * ```ts
 * const customers = await client
 *   .get<Customer[]>('customers')
 *   .header('Accept-Language', 'tr')
 *   .param('limit', 10)
 *   .getBody();
 *
 * client.get<Customer>('customers@1').subscribe(customer => console.log(customer));
 * ```
 *
 * @typeParam T - Type of the emitted values; depends on the observe mode.
 * @typeParam TBody - Type of the response body.
 * @typeParam TRequestOptions - Options accepted by `options()`; depend on the backend.
 * @typeParam TResponseExt - Extra members of the response objects.
 */
export class HttpRequestObservable<
  T,
  TBody = T,
  TRequestOptions = {},
  TResponseExt = {},
> extends Observable<T> {
  declare [kBackend]: HttpBackend;
  declare [kContext]: {
    requestId: string;
    observe: HttpObserveType;
    method: string;
    url: URL;
    headers: Headers;
    /**
     * Present once this request has been included in a bundle. Subscriptions
     * attach to this subject instead of issuing their own network call, so
     * they resolve whenever {@link _finalize} pushes the bundled response —
     * whether that happens before or after the subscription is made.
     */
    _bundleEvents?: ReplaySubject<HttpEvent>;
    [key: string]: any;
  };

  constructor(backend: HttpBackend, init?: HttpBackend.RequestInit) {
    super(subscriber => {
      const context = this[kContext];
      const observe = context.observe;

      const handleEvent = (event: HttpEvent) => {
        if (observe === HttpObserveType.Events) {
          subscriber.next(event as T);
          return;
        }

        if (
          observe === HttpObserveType.ResponseHeader &&
          event.type === HttpEventType.ResponseHeader
        ) {
          subscriber.next(event.response as T);
          subscriber.complete();
          return;
        }

        if (event.type === HttpEventType.Response) {
          const { response } = event;

          if (observe === HttpObserveType.Response) {
            subscriber.next(response as T);
            subscriber.complete();
            return;
          }

          const isOpraResponse = typeIs.is(event.response.contentType || '', [
            MimeTypes.opra_response_json,
          ]);

          if (response.status >= 400 && response.status < 600) {
            subscriber.error(
              new ClientError({
                message: response.status + ' ' + response.statusText,
                status: response.status,
                issues: isOpraResponse ? response.body.errors : undefined,
              }),
            );
            subscriber.complete();
            return;
          }

          subscriber.next(event.response.body);
          subscriber.complete();
        }
      };

      /* Bundled requests never talk to the network themselves — they wait
         for whatever HttpBundleObservable pushes into this subject */
      const source: Observable<HttpEvent> =
        context._bundleEvents ||
        new HttpInterceptorHandler(
          backend.interceptors || [],
          this[kBackend],
        ).handle(context);

      source.subscribe({
        next: handleEvent,
        error(error) {
          subscriber.error(error);
        },
        complete() {
          subscriber.complete();
        },
      });
    });
    Object.defineProperty(this, kBackend, {
      enumerable: false,
      value: backend,
    });
    Object.defineProperty(this, kContext, {
      enumerable: false,
      value: {
        ...init,
        requestId: uid(12),
        observe: HttpObserveType.Body,
        headers: new Headers(init?.headers),
      },
    });
  }

  /**
   * Random 12-character ID, set when the observable is created. In a bundle
   * it is sent as the `X-Request-Id` header of the request's part and used to
   * match the sub-response to the request.
   */
  get requestId(): string {
    return this[kContext].requestId;
  }

  /**
   * Marks this request as part of a bundle: it will no longer issue its own
   * network call when subscribed — instead, subscriptions wait on the internal
   * subject that {@link _finalize} pushes into. Idempotent.
   * @internal
   */
  _bindBundle(): void {
    this[kContext]._bundleEvents ??= new ReplaySubject<HttpEvent>();
  }

  /**
   * Resolves this request with a response parsed out-of-band, e.g. a matching
   * part of a bundled multipart response — pushed to any subscriber that's
   * already waiting as well as replayed to any future one, exactly as if the
   * response had come back over the network.
   * @internal
   */
  _finalize(response: HttpResponse<any>): void {
    const subject = this[kContext]._bundleEvents;
    if (!subject) return;
    const request = this[kContext];
    subject.next({
      type: HttpEventType.ResponseHeader,
      request,
      response,
    } as HttpEvent);
    subject.next({
      type: HttpEventType.Response,
      request,
      response,
    } as HttpEvent);
    subject.complete();
  }

  /**
   * Rejects this request, e.g. when the bundle it belongs to failed before
   * (or without) producing a matching response part.
   * @internal
   */
  _finalizeError(error: unknown): void {
    this[kContext]._bundleEvents?.error(error);
  }

  /**
   * Sets backend-specific options for this request, such as `cache`,
   * `credentials` or `reportProgress` for {@link FetchBackend}.
   *
   * @remarks
   * The options are merged into the request; `requestId`, `method`,
   * `observe`, `url` and `headers` are ignored.
   *
   * @example
   * ```ts
   * client
   *   .post('files', file)
   *   .options({ reportProgress: true })
   *   .observe(HttpObserveType.Events)
   *   .subscribe(event => {
   *     if (event.type === HttpEventType.UploadProgress)
   *       console.log(event.loaded, '/', event.total);
   *   });
   * ```
   *
   * @param options - The options to set.
   * @returns This observable.
   */
  options(
    options: TRequestOptions,
  ): HttpRequestObservable<T, TBody, TRequestOptions, TResponseExt> {
    Object.assign(
      this[kContext],
      omit(options as any, [
        'requestId',
        'method',
        'observe',
        'url',
        'headers',
      ]),
    );
    return this;
  }

  /**
   * Sets several request headers. Each header replaces the value of the
   * same name; `Set-Cookie` values are appended.
   *
   * @example
   * ```ts
   * client.get('customers').header({ 'Accept-Language': 'tr', 'X-Tenant': 'acme' });
   * ```
   *
   * @param headers - The headers to set.
   * @returns This observable.
   */
  header(headers: HeadersInit): this;
  /**
   * Adds a request header. The value is appended, so calling it again with
   * the same name adds a second value. `null`, `undefined` or an empty string
   * removes the header.
   *
   * @example
   * ```ts
   * client.get('customers').header('Accept-Language', 'tr');
   * ```
   *
   * @param name - Header name.
   * @param value - Header value.
   * @returns This observable.
   */
  header(name: string, value?: string | number | boolean | null): this;
  header(
    arg0: string | HeadersInit,
    value?: string | number | boolean | null,
  ): this {
    const target = this[kContext].headers;
    if (typeof arg0 === 'object') {
      const h = arg0 instanceof Headers ? arg0 : new Headers(arg0);
      h.forEach((v, k) => {
        if (k.toLowerCase() === 'set-cookie') {
          target.append(k, v);
        } else target.set(k, v);
      });
      return this;
    }
    if (value == null || value === '') target.delete(arg0);
    else target.append(arg0, String(value));
    return this;
  }

  /**
   * Sets several query parameters. Each value is converted with `String()`
   * and replaces the parameter of the same name.
   *
   * @example
   * ```ts
   * client.get('customers').param({ limit: 10, skip: 20 });
   * ```
   *
   * @param params - The parameters to set.
   * @returns This observable.
   */
  param(
    params:
      URLSearchParamsInit | Record<string, string | number | boolean | Date>,
  ): this;
  /**
   * Sets a query parameter, replacing the value of the same name. Object and
   * array values are serialized as JSON; `null` or `undefined` removes the
   * parameter.
   *
   * @example
   * ```ts
   * client.get('customers').param('filter', 'rate >= 3').param('limit', 10);
   * ```
   *
   * @param name - Parameter name.
   * @param value - Parameter value.
   * @returns This observable.
   */
  param(name: string, value: any): this;
  param(arg0: string | URLSearchParamsInit, value?: any): this {
    if (value && typeof value === 'object') {
      value = JSON.stringify(value);
    }
    const target = this[kContext].url.searchParams;
    if (typeof arg0 === 'object') {
      if (typeof arg0.forEach === 'function') {
        arg0.forEach((v: any, k: any) => target.set(String(k), String(v)));
      } else {
        Object.entries(arg0).forEach(entry =>
          target.set(String(entry[0]), String(entry[1])),
        );
      }
      return this;
    }
    if (value == null) target.delete(arg0);
    else target.set(arg0, String(value));
    return this;
  }

  /**
   * Emits the response body; the default mode. A 4xx or 5xx response errors
   * with a {@link ClientError}.
   *
   * @remarks
   * `observe()` returns this observable when the mode does not change, and
   * otherwise a copy in the new mode, with its own `requestId`.
   *
   * @param observe - The observe mode.
   * @returns An observable in the given mode.
   */
  observe(
    observe: HttpObserveType.Body,
  ): HttpRequestObservable<TBody, TBody, TRequestOptions, TResponseExt>;
  /**
   * Emits the {@link HttpResponse} as soon as status and headers arrive,
   * without the body, then completes.
   *
   * @param observe - The observe mode.
   * @returns An observable in the given mode.
   */
  observe(
    observe: HttpObserveType.ResponseHeader,
  ): HttpRequestObservable<
    HttpResponse<void> & TResponseExt,
    TBody,
    TRequestOptions,
    TResponseExt
  >;
  /**
   * Emits the full {@link HttpResponse} with status, headers and body. Error
   * statuses are emitted, not thrown.
   *
   * @param observe - The observe mode.
   * @returns An observable in the given mode.
   */
  observe(
    observe: HttpObserveType.Response,
  ): HttpRequestObservable<
    HttpResponse<TBody> & TResponseExt,
    TBody,
    TRequestOptions,
    TResponseExt
  >;
  /**
   * Emits every {@link HttpEvent} of the request, from `Sent` to `Response`.
   * Error statuses are emitted, not thrown.
   *
   * @example
   * ```ts
   * client
   *   .get('reports@1')
   *   .observe(HttpObserveType.Events)
   *   .subscribe(event => console.log(event.type));
   * ```
   *
   * @param observe - The observe mode.
   * @returns An observable in the given mode.
   */
  observe(
    observe: HttpObserveType.Events,
  ): HttpRequestObservable<
    HttpEvent<TBody, TResponseExt>,
    TBody,
    TRequestOptions,
    TResponseExt
  >;
  observe(observe: HttpObserveType): Observable<any> {
    if (observe === this[kContext].observe) return this;
    const cloned = new HttpRequestObservable<
      T,
      TBody,
      TRequestOptions,
      TResponseExt
    >(this[kBackend], this[kContext]);
    cloned[kContext].observe = observe || HttpObserveType.Body;
    return cloned;
  }

  /**
   * Sends the request and resolves with the response body.
   *
   * @example
   * ```ts
   * const customer = await client.get<Customer>('customers@1').getBody();
   * ```
   *
   * @returns The response body.
   * @throws {@link ClientError} (as a rejection) when the response status is 4xx or 5xx.
   */
  getBody(): Promise<TBody> {
    return lastValueFrom(this.observe(HttpObserveType.Body));
  }

  /**
   * Sends the request and resolves with the full response: status, headers
   * and body. An error status does not reject; check `response.ok`.
   *
   * @example
   * ```ts
   * const response = await client.get<Customer>('customers@1').getResponse();
   * if (response.ok) console.log(response.status, response.body);
   * ```
   *
   * @returns The response.
   */
  getResponse(): Promise<HttpResponse<TBody> & TResponseExt> {
    return lastValueFrom(this.observe(HttpObserveType.Response));
  }
}
