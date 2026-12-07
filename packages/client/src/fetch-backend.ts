// /// <reference lib="dom" />
import typeIs from '@browsery/type-is';
import { omit } from '@jsopen/objects';
import { isBlob, isFormData } from '@opra/common';
import { Buffer } from 'buffer';
import { Observable } from 'rxjs';
import { isReadableStreamLike } from 'rxjs/internal/util/isReadableStreamLike';
import type { Combine, StrictOmit } from 'ts-gems';
import { HttpBackend } from './http-backend.js';
import { HttpResponse } from './http-response.js';
import {
  type HttpDownloadProgressEvent,
  type HttpEvent,
  HttpEventType,
  type HttpResponseEvent,
  type HttpResponseHeaderEvent,
  type HttpSentEvent,
  type HttpUploadProgressEvent,
} from './interfaces/http-event.js';
import type {
  HttpInterceptor,
  HttpInterceptorFn,
} from './interfaces/http-interceptor.js';

/**
 * HTTP backend that sends requests with the `fetch` API of the browser or
 * Node.js.
 *
 * @remarks
 * {@link OpraHttpClient} creates one for you. Create it yourself only to pass
 * it to a custom client, or subclass it to override the protected methods,
 * for example `send()` to use another `fetch` or a test double.
 */
export class FetchBackend extends HttpBackend {
  /**
   * Interceptors that every request passes through, in registration order,
   * before it is sent. Duplicates are removed.
   */
  interceptors: FetchBackend.Interceptor[];
  /**
   * Default values applied to every request: headers, query parameters and
   * the `RequestOptions` fields. See `prepareRequest()` for how they merge.
   */
  defaults: FetchBackend.RequestDefaults;

  /**
   * Creates a new instance of FetchBackend.
   *
   * @param serviceUrl - The base URL of the service. It is normalized: query
   * and fragment are removed and a trailing slash is added.
   * @param options - Interceptors and request defaults. Duplicate interceptors
   * are removed; `defaults.headers` and `defaults.params` are converted to
   * `Headers` and `URLSearchParams`.
   */
  constructor(serviceUrl: string, options?: FetchBackend.Options) {
    super(serviceUrl, options);
    // Create deduped interceptor array
    this.interceptors = Array.from(new Set([...(options?.interceptors || [])]));
    this.defaults = {
      ...options?.defaults,
      headers:
        options?.defaults?.headers instanceof Headers
          ? options?.defaults?.headers
          : new Headers(options?.defaults?.headers),
      params:
        options?.defaults?.params instanceof URLSearchParams
          ? options?.defaults?.params
          : new URLSearchParams(options?.defaults?.params),
    };
  }

  /**
   * Sends the request and emits its events: `Sent`, `ResponseHeader`,
   * `Response`, plus `UploadProgress` and `DownloadProgress` when
   * `reportProgress` is set on the request or, failing that, in the defaults.
   *
   * @param init - The request.
   * @returns An observable of {@link HttpEvent}.
   */
  handle(init: FetchBackend.RequestInit): Observable<HttpEvent> {
    return new Observable<HttpEvent>(subscriber => {
      (async () => {
        const reportProgress =
          init.reportProgress ?? this.defaults.reportProgress;
        let request = this.prepareRequest(init);

        if (request.body && reportProgress) {
          const stream = request.body;
          const contentLength = request.headers.get('content-length') || '0';
          const total = parseInt(contentLength, 10) || 0;
          let loaded = 0;
          const progressTrackingStream = new TransformStream({
            transform(chunk, controller) {
              controller.enqueue(chunk);
              loaded += chunk.byteLength;
              // Emit 'UploadProgress' event
              subscriber.next({
                type: HttpEventType.UploadProgress,
                request,
                total,
                loaded,
              } satisfies HttpUploadProgressEvent);
            },
          });
          request = new Request(request.url, {
            cache: request.cache,
            credentials: request.credentials,
            headers: request.headers,
            integrity: request.integrity,
            keepalive: request.keepalive,
            method: request.method,
            mode: request.mode,
            redirect: request.redirect,
            referrer: request.referrer,
            referrerPolicy: request.referrerPolicy,
            signal: request.signal,
            body: stream.pipeThrough(progressTrackingStream),
            window: init.window,
            ...{
              // undici library requires
              duplex: 'half',
            },
          });
        }

        // Send request
        const fetchPromise = this.send(request);

        // Emit 'Sent' event
        subscriber.next({
          request,
          type: HttpEventType.Sent,
        } satisfies HttpSentEvent);

        const fetchResponse = await fetchPromise;

        // Emit 'ResponseHeader' event
        const headersResponse = this.createResponse({
          url: fetchResponse.url,
          headers: fetchResponse.headers,
          status: fetchResponse.status,
          statusText: fetchResponse.statusText,
          hasBody: !!fetchResponse.body,
        }) as HttpResponse<never>;
        subscriber.next({
          request,
          type: HttpEventType.ResponseHeader,
          response: headersResponse,
        } satisfies HttpResponseHeaderEvent);

        // Parse body
        let body: unknown;
        if (fetchResponse.body) {
          if (reportProgress) {
            const fetchBody = fetchResponse.body;
            const contentLength =
              fetchResponse.headers.get('content-length') || '0';
            const total = parseInt(contentLength, 10) || 0;
            let loaded = 0;
            const res = new Response(
              new ReadableStream({
                async start(controller) {
                  const reader = fetchBody.getReader();
                  for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    loaded += value.byteLength;
                    controller.enqueue(value);
                    // Emit 'DownloadProgress' event
                    subscriber.next({
                      type: HttpEventType.DownloadProgress,
                      request,
                      total,
                      loaded,
                    } satisfies HttpDownloadProgressEvent);
                  }
                  controller.close();
                },
              }),
            );
            body = await this.parseBody(res);
          } else {
            body = await this.parseBody(fetchResponse);
          }
        }

        const response = this.createResponse({
          url: fetchResponse.url,
          headers: fetchResponse.headers,
          status: fetchResponse.status,
          statusText: fetchResponse.statusText,
          body,
        });

        // Emit 'Response' event
        subscriber.next({
          request,
          type: HttpEventType.Response,
          response,
        } satisfies HttpResponseEvent);

        subscriber.complete();
      })().catch(error => subscriber.error(error));
    });
  }

  /**
   * Sends the prepared request with `fetch(request)`. Override it to use
   * another `fetch` implementation or a test double.
   *
   * @param request - The prepared request.
   * @returns The `fetch` response.
   */
  protected send(request: Request): Promise<Response> {
    return fetch(request);
  }

  /**
   * Builds the DOM `Request` to send.
   *
   * @remarks
   * - Default headers and query parameters are added when the request does
   *   not set them already.
   * - The other `defaults` fields (`cache`, `credentials`, `mode` and so on)
   *   override the values given for the request.
   * - The URL is resolved against `serviceUrl`.
   * - The body is encoded and `Content-Type` is set unless the request has
   *   one:
   *
   * | Body | Sent as | `Content-Type` |
   * | --- | --- | --- |
   * | `string`, `number`, `boolean` | text | `text/plain; charset="UTF-8"` |
   * | readable stream | stream (`duplex: 'half'`) | `application/octet-stream` |
   * | `Buffer` | as is | `application/octet-stream` |
   * | `Blob` | as is | the blob's type, else `application/octet-stream` |
   * | `FormData` | as is | set by `fetch` (multipart boundary) |
   * | any other value | JSON | `application/json;charset="UTF-8"` |
   *
   * `Content-Length` is set for every body except streams and `FormData`.
   *
   * @param init - The request.
   * @returns The request to pass to `send()`.
   */
  protected prepareRequest(init: FetchBackend.RequestInit) {
    const headers = init.headers || new Headers();
    const requestInit: FetchBackend.RequestInit = { ...init, headers };
    // A value set on the request wins over the default
    const defaults = omit(this.defaults, ['headers', 'params']);
    for (const [k, v] of Object.entries(defaults)) {
      if ((requestInit as any)[k] === undefined) (requestInit as any)[k] = v;
    }
    this.defaults.headers.forEach((val, key) => {
      if (!headers.has(key)) headers.set(key, val);
    });
    const url = new URL(requestInit.url, this.serviceUrl);
    if (this.defaults.params.size) {
      this.defaults.params.forEach((val, key) => {
        if (!url.searchParams.has(key)) url.searchParams.set(key, val);
      });
      requestInit.url = url.toString();
    }
    const body = requestInit.body;
    if (body) {
      let contentType = '';
      if (
        typeof body === 'string' ||
        typeof body === 'number' ||
        typeof body === 'boolean'
      ) {
        contentType = 'text/plain; charset="UTF-8"';
        requestInit.body = new Blob([String(body)], { type: contentType });
        headers.set('Content-Length', String(requestInit.body.size));
        delete requestInit.duplex;
      } else if (isReadableStreamLike(body)) {
        contentType = 'application/octet-stream';
        requestInit.duplex = 'half'; // undici library requires "duplex" option to be set for streams
      } else if (Buffer.isBuffer(body)) {
        contentType = 'application/octet-stream';
        headers.set('Content-Length', String(body.length));
        delete requestInit.duplex;
      } else if (isBlob(body)) {
        contentType = body.type || 'application/octet-stream';
        headers.set('Content-Length', String(body.size));
        delete requestInit.duplex;
      } else if (isFormData(body)) {
        delete requestInit.duplex;
      } else {
        contentType = 'application/json;charset="UTF-8"';
        requestInit.body = new Blob([JSON.stringify(body)], {
          type: contentType,
        });
        headers.set('Content-Length', String(requestInit.body.size));
        delete requestInit.duplex;
      }
      if (contentType && !headers.has('Content-Type'))
        headers.set('Content-Type', contentType);
    }
    return new Request(url.toString(), requestInit);
  }

  /**
   * Creates the {@link HttpResponse} for the `ResponseHeader` and `Response`
   * events. Override it to return a subclass.
   *
   * @param init - Values for the response.
   * @returns A new HttpResponse.
   */
  protected createResponse(init: HttpResponse.Initiator): HttpResponse {
    return new HttpResponse(init);
  }

  /**
   * Parses the response body by its `Content-Type`: JSON types as JSON, text
   * types as a string, `multipart/form-data` as `FormData`, anything else as
   * an `ArrayBuffer` (`undefined` when empty).
   *
   * @param fetchResponse - The `fetch` response.
   * @returns The parsed body.
   */
  protected async parseBody(fetchResponse: Response): Promise<any> {
    let body: any;
    const contentType = fetchResponse.headers.get('Content-Type') || '';
    if (typeIs.is(contentType, ['json', 'application/*+json'])) {
      body = await fetchResponse.json();
      if (typeof body === 'string') body = JSON.parse(body);
    } else if (typeIs.is(contentType, ['text']))
      body = await fetchResponse.text();
    else if (typeIs.is(contentType, ['multipart/form-data']))
      body = await fetchResponse.formData();
    else {
      const buf = await fetchResponse.arrayBuffer();
      if (buf.byteLength) body = buf;
    }
    return body;
  }
}

type DomRequestInit = RequestInit;
export namespace FetchBackend {
  /**
   * An interceptor for requests sent by {@link FetchBackend}: an object with
   * an `intercept()` method or a function of the same form.
   */
  export type Interceptor =
    HttpInterceptor<RequestInit> | HttpInterceptorFn<RequestInit>;

  /** Configuration options for {@link FetchBackend}. */
  export interface Options extends HttpBackend.Options {
    /**
     * Interceptors that every request passes through, in registration order.
     * Duplicates are removed.
     */
    interceptors?: Interceptor[];
    /** Default values applied to every request. */
    defaults?: RequestDefaults;
  }

  /**
   * A request for {@link FetchBackend}: the OPRA request fields combined with
   * the DOM `RequestInit` fields.
   */
  export interface RequestInit extends Combine<
    StrictOmit<HttpBackend.RequestInit, 'body'>,
    DomRequestInit
  > {
    /**
     * Request duplex mode. Set to `'half'` for stream bodies, as Node.js
     * `fetch` (undici) requires.
     */
    duplex?: string;
    /**
     * Emit `UploadProgress` and `DownloadProgress` events. When not set,
     * `defaults.reportProgress` applies.
     */
    reportProgress?: boolean;
  }

  /**
   * Options that can be set per request with `.options()` of
   * {@link HttpRequestObservable}, and as defaults.
   */
  export interface RequestOptions extends Partial<
    Pick<
      RequestInit,
      | 'cache'
      | 'credentials'
      | 'integrity'
      | 'keepalive'
      | 'mode'
      | 'redirect'
      | 'referrer'
      | 'referrerPolicy'
      | 'reportProgress'
    >
  > {}

  /**
   * Values applied to every request: the {@link FetchBackend.RequestOptions}
   * fields plus default headers and query parameters.
   */
  export type RequestDefaults = RequestOptions & {
    headers: Headers;
    params: URLSearchParams;
  };
}
