import { updateErrorMessage } from '@jsopen/objects';
import {
  ApiDocument,
  ApiDocumentFactory,
  OpraSchema,
  type URLSearchParamsInit,
} from '@opra/common';
import type { StrictOmit } from 'ts-gems';
import { kBackend } from './constants.js';
import { HttpBackend } from './http-backend.js';
import { HttpBundleObservable } from './http-bundle-observable.js';
import { HttpRequestObservable } from './http-request-observable.js';

const SPLIT_BACKSLASH_PATTERN = /^(\/*)(.+)/;

/**
 * Namespace for {@link OpraClientBase} related types and interfaces.
 *
 */
export namespace OpraClientBase {
  /** Configuration options for OpraClientBase */
  export interface Options {
    /** The API document associated with this client */
    document?: ApiDocument;
  }

  /** Generic request options for OPRA client */
  export type RequestOptions = Partial<
    StrictOmit<HttpBackend.RequestInit, 'url'>
  > & {
    /** URL parameters */
    params?: URLSearchParamsInit;
  };

  /** An API in the list a service publishes at `$apis`. */
  export interface ApiListItem {
    /** The name the API is published under. */
    name: string;
    /** `'http'`, `'mq'` or `'ws'`. */
    transport: string;
    /** The platform of an MQ or WS API, such as `'kafka'`. */
    platform?: string;
    title?: string;
    version?: string;
    description?: string;
    /** The URL of its schema, relative to `$apis`: `$schema/{name}`. */
    schema: string;
  }
}

/**
 * Base class for OPRA HTTP clients.
 *
 * @remarks
 * It builds requests and hands them to a pluggable {@link HttpBackend}, which
 * sends them. {@link OpraHttpClient} pairs it with {@link FetchBackend};
 * `OpraAngularClient` in `@opra/angular` pairs it with `AngularBackend`.
 * Extend it only to use another transport.
 *
 * @example
 * ```ts
 * class MyClient extends HttpClientBase {
 *   constructor(serviceUrl: string) {
 *     super(new MyBackend(serviceUrl));
 *   }
 * }
 * ```
 *
 * @typeParam TRequestOptions - Options accepted by `.options()` of the requests.
 * @typeParam TResponseExt - Extra members of the response objects.
 */
export abstract class HttpClientBase<TRequestOptions = {}, TResponseExt = {}> {
  declare protected [kBackend]: HttpBackend;

  /**
   * Creates a new instance of HttpClientBase.
   *
   * @param backend - The backend instance to use for requests.
   */
  protected constructor(backend: HttpBackend) {
    Object.defineProperty(this, kBackend, {
      enumerable: false,
      value: backend,
    });
  }

  /**
   * The base URL of the service, taken from the backend in normalized form
   * (no query or fragment, ending with a slash).
   */
  get serviceUrl(): string {
    return this[kBackend].serviceUrl;
  }

  /**
   * Fetches the API document from the `$schema` endpoint of the service.
   *
   * @remarks
   * Documents referenced by the fetched one are fetched too, recursively, and
   * the whole set is loaded into one {@link ApiDocument}. With `api`, the document of
   * that API is fetched from `$schema/{api}` instead, as a server publishes the
   * APIs of its catalog (`GET $apis` lists them); its references are fetched from
   * there too.
   *
   * @example
   * ```ts
   * const doc = await client.fetchDocument();
   * ```
   *
   * @param options - Fetch options.
   * @returns A promise that resolves to an ApiDocument.
   * @throws Error if a document cannot be fetched (the message names the
   * service URL), if references are circular, or if the document cannot be
   * loaded.
   */
  async fetchDocument(options?: {
    /** ID of the document to fetch, sent as the `id` query parameter. The root document when omitted. */
    documentId?: string;
    /**
     * Language to fetch the documentation texts in. It applies to every
     * referenced document as well, so the texts never mix languages.
     */
    lang?: string;
    /**
     * Name of an API the service publishes at `$schema/{api}`, such as the
     * Kafka or Socket.IO API of the same server. The service's own document
     * when omitted.
     */
    api?: string;
  }): Promise<ApiDocument> {
    const documentMap: Record<string, any> = {};
    const schemaPath = options?.api
      ? '$schema/' + encodeURIComponent(options.api)
      : '$schema';
    const getDocument = async (documentId?: string) => {
      const req = this.request(schemaPath, {
        headers: new Headers({ accept: 'application/json' }),
      });
      if (documentId) req.param('id', documentId);
      if (options?.lang) req.param('lang', options.lang);
      const body = await req.getBody().catch(e => {
        updateErrorMessage(
          e,
          'Error fetching api schema from url (' +
            this.serviceUrl +
            ').\n' +
            e.message,
        );
        throw e;
      });
      if (body.references) {
        const oldReferences = body.references;
        body.references = {};
        for (const [ns, obj] of Object.entries<OpraSchema.DocumentReference>(
          oldReferences,
        )) {
          if (documentMap[obj.id] === null)
            throw new Error('Circular reference detected');
          documentMap[obj.id] = null;
          const x = await getDocument(obj.id);
          body.references[ns] = documentMap[obj.id] = x;
        }
      }
      return body;
    };

    const body = await getDocument(options?.documentId);
    return await ApiDocumentFactory.createDocument(body).catch(e => {
      updateErrorMessage(e, 'Error loading api document.\n' + e.message);
      throw e;
    });
  }

  /**
   * Fetches the list of the APIs the service publishes, from its `$apis` endpoint:
   * the HTTP API of the service and the other APIs of the same server (Kafka,
   * RabbitMQ, Socket.IO) whose schemas it publishes. Fetch one of them with
   * `fetchDocument({ api: name })`.
   *
   * @param options - `lang`, the language of the titles and descriptions.
   * @returns The APIs.
   * @throws Error if the list cannot be fetched; the message names the service URL.
   */
  async fetchApiList(options?: {
    lang?: string;
  }): Promise<OpraClientBase.ApiListItem[]> {
    const req = this.request('$apis', {
      headers: new Headers({ accept: 'application/json' }),
    });
    if (options?.lang) req.param('lang', options.lang);
    const body = await req.getBody().catch(e => {
      updateErrorMessage(
        e,
        'Error fetching the api list from url (' +
          this.serviceUrl +
          ').\n' +
          e.message,
      );
      throw e;
    });
    return Array.isArray(body?.apis) ? body.apis : [];
  }

  /**
   * Creates a new {@link HttpRequestObservable} for a specific path.
   *
   * @remarks
   * The request is lazy: nothing is sent until the observable is subscribed
   * or `getBody()` / `getResponse()` is called. `options.method` selects the
   * HTTP method (default `GET`), so this method covers verbs that have no
   * shorthand. Leading slashes of `path` are removed and the path is resolved
   * against `serviceUrl`.
   *
   * @example
   * ```ts
   * const result = await client
   *   .request('reports/export', {
   *     method: 'POST',
   *     body: { format: 'csv', dateRange: '2024-Q4' },
   *   })
   *   .getBody();
   * ```
   *
   * @param path - The path of the request.
   * @param options - Request options.
   * @returns A new HttpRequestObservable instance.
   */
  request<TBody = any>(path: string, options?: OpraClientBase.RequestOptions) {
    /* Remove leading backslashes */
    path = SPLIT_BACKSLASH_PATTERN.exec(path)?.[2] || '';
    const observable = new HttpRequestObservable<
      TBody,
      TBody,
      TRequestOptions,
      TResponseExt
    >(this[kBackend], {
      ...options,
      method: options?.method || 'GET',
      url: new URL(path, this.serviceUrl),
    });
    if (options?.params) observable.param(options.params);
    return observable;
  }

  /**
   * Creates a DELETE request. Like every request, it is sent when subscribed.
   *
   * @example
   * ```ts
   * await client.delete('customers@1').getBody();
   * ```
   *
   * @param path - The path of the request.
   * @param options - Request options.
   * @returns A new HttpRequestObservable instance.
   */
  delete<TBody = any>(
    path: string,
    options?: StrictOmit<OpraClientBase.RequestOptions, 'method' | 'body'>,
  ) {
    return this.request<TBody>(path, {
      ...options,
      method: 'DELETE',
    });
  }

  /**
   * Creates a GET request. Like every request, it is sent when subscribed.
   *
   * @example
   * ```ts
   * const customers = await client
   *   .get<Customer[]>('customers')
   *   .param('filter', 'active = true')
   *   .param('limit', 10)
   *   .getBody();
   * ```
   *
   * @param path - The path of the request.
   * @param options - Request options.
   * @returns A new HttpRequestObservable instance.
   */
  get<TBody = any>(
    path: string,
    options?: StrictOmit<OpraClientBase.RequestOptions, 'method' | 'body'>,
  ) {
    return this.request<TBody>(path, {
      ...options,
      method: 'GET',
    });
  }

  /**
   * Creates a PATCH request. Like every request, it is sent when subscribed.
   *
   * @example
   * ```ts
   * const updated = await client
   *   .patch<Customer>('customers@1', { rate: 5 })
   *   .getBody();
   * ```
   *
   * @param path - The path of the request.
   * @param requestBody - The request body.
   * @param options - Request options.
   * @returns A new HttpRequestObservable instance.
   */
  patch<TBody = any>(
    path: string,
    requestBody: any,
    options?: StrictOmit<OpraClientBase.RequestOptions, 'method' | 'body'>,
  ) {
    return this.request<TBody>(path, {
      ...options,
      method: 'PATCH',
      body: requestBody,
    });
  }

  /**
   * Creates a POST request. Like every request, it is sent when subscribed.
   *
   * @example
   * ```ts
   * const created = await client
   *   .post<Customer>('customers', { givenName: 'John', familyName: 'Doe' })
   *   .getBody();
   * ```
   *
   * @param path - The path of the request.
   * @param requestBody - The request body.
   * @param options - Request options.
   * @returns A new HttpRequestObservable instance.
   */
  post<TBody = any>(
    path: string,
    requestBody: any,
    options?: StrictOmit<OpraClientBase.RequestOptions, 'method' | 'body'>,
  ) {
    return this.request<TBody>(path, {
      ...options,
      method: 'POST',
      body: requestBody,
    });
  }

  /**
   * Creates a PUT request. Like every request, it is sent when subscribed.
   *
   * @example
   * ```ts
   * await client.put('customers@1/address', { city: 'Izmir' }).getBody();
   * ```
   *
   * @param path - The path of the request.
   * @param requestBody - The request body.
   * @param options - Request options.
   * @returns A new HttpRequestObservable instance.
   */
  put<TBody = any>(
    path: string,
    requestBody: any,
    options?: StrictOmit<OpraClientBase.RequestOptions, 'method' | 'body'>,
  ) {
    return this.request<TBody>(path, {
      ...options,
      method: 'PUT',
      body: requestBody,
    });
  }

  /**
   * Bundles multiple requests into a single multipart HTTP request and
   * distributes the parsed sub-responses back to callers.
   *
   * @remarks
   * The bundle is sent as one `POST $bundle` request with a `multipart/mixed`
   * body when it is subscribed or `getResponses()` is called. The bundled
   * requests no longer send themselves: their `getBody()`, `getResponse()` and
   * subscriptions resolve from the bundle's response, whether they are made
   * before or after the bundle completes.
   *
   * @example
   * ```ts
   * const r1 = client.get<Customer>('customers@1');
   * const r2 = client.get<Order[]>('orders');
   *
   * const [res1, res2] = await client.bundle([r1, r2]).getResponses();
   *
   * // The single requests resolve from the bundle's response
   * const customer = await r1.getBody();
   * ```
   *
   * @param requests - The list of requests to bundle.
   * @returns A {@link HttpBundleObservable} that emits an ordered array of {@link HttpResponse}.
   */
  bundle(requests: HttpRequestObservable<any>[]): HttpBundleObservable {
    return new HttpBundleObservable(this[kBackend], requests);
  }

  /**
   * Executes a transaction composed of multiple HTTP requests.
   *
   * @remarks
   * The same as {@link HttpClientBase.bundle | bundle()} with the query
   * parameter `transaction=true`: the server runs all sub-requests in one
   * transaction and commits them together, or rolls all of them back if one
   * fails.
   *
   * @example
   * ```ts
   * const r1 = client.post('orders', { productId: 'p1', qty: 2 });
   * const r2 = client.patch('inventory@p1', { reserve: 2 });
   *
   * // Both commit together, or both roll back
   * await client.transaction([r1, r2]).getResponses();
   * ```
   *
   * @param requests - An array of HTTP request observables that are part of the transaction.
   * @returns A new observable that represents the bundled transaction.
   */
  transaction(requests: HttpRequestObservable<any>[]): HttpBundleObservable {
    return new HttpBundleObservable(this[kBackend], requests).param({
      transaction: true,
    });
  }
}
