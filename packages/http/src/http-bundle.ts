import { ExecutionBundle, ExecutionContext } from '@opra/core';
import type { HttpAdapter } from './http-adapter.js';
import { HttpContext } from './http-context.js';
import { MultipartReader } from './impl/multipart-reader.js';
import type { HttpRequest } from './interfaces/http-request.interface.js';
import type { HttpResponse } from './interfaces/http-response.interface.js';

/**
 * The execution bundle of an HTTP batch request.
 *
 * @remarks
 * Created for a `POST {basePath}/$bundle` request with a `multipart/mixed` body. Each part of the
 * body is a sub-request that gets its own {@link HttpContext}, and the sub-responses are sent
 * back as one multipart response. See `HttpAdapter.handleBundle()`.
 *
 * `transaction` is `true` when the request has the `?transaction=true` query parameter. Data
 * services (MongoDB, SQB) then run all sub-requests in one transaction, committed after the
 * batch when every sub-request succeeded and rolled back otherwise.
 *
 * Events, emitted on the bundle and on the adapter with a `bundle-` prefix: `'before-execute'`
 * before the first sub-request; `'after-execute'` once after the last one, also when the batch
 * fails; `'error'` on a batch-level error; `'finish'` once after the response is sent.
 */
export class HttpBundle extends ExecutionBundle {
  declare readonly __adapter: HttpAdapter;
  protected _multipartReader?: MultipartReader;
  /** The incoming batch request. */
  readonly request: HttpRequest;
  /** The outgoing batch response. */
  readonly response: HttpResponse;
  /** The cookie parameters of the batch request. */
  readonly cookies: Record<string, any>;
  /** The header parameters of the batch request. */
  readonly headers: Record<string, any>;
  /** The path parameters of the batch request. */
  readonly pathParams: Record<string, any>;
  /** The query parameters of the batch request, such as `transaction`. */
  readonly queryParams: Record<string, any>;
  /** The contexts created during execution, one {@link HttpContext} per sub-request. */
  readonly contexts: HttpContext[] = [];

  /**
   * Creates a new instance.
   *
   * @param init - The initialization parameters for the bundle.
   */
  constructor(init: HttpBundle.Initiator) {
    super({
      ...init,
      transport: 'http',
    });
    this.request = init.request;
    this.response = init.response;
    this.cookies = init.cookies || {};
    this.headers = init.headers || {};
    this.pathParams = init.pathParams || {};
    this.queryParams = init.queryParams || {};
    this.on('finish', () => {
      if (this._multipartReader)
        this._multipartReader.purge().catch(() => undefined);
    });
    // @ts-ignore
    this.transaction = this.queryParams.transaction === 'true';
  }

  /**
   * The number of sub-requests processed so far.
   */
  get size(): number {
    return this.contexts.length;
  }
}

/**
 * Types of {@link HttpBundle}.
 */
export namespace HttpBundle {
  /**
   * Initialization parameters for creating an {@link HttpBundle}.
   */
  export interface Initiator extends Omit<
    ExecutionContext.Initiator,
    '__adapter' | '__docNode' | 'transport'
  > {
    /** The adapter that handles the batch. */
    __adapter: HttpAdapter;
    /** The incoming batch request. */
    request: HttpRequest;
    /** The outgoing batch response. */
    response: HttpResponse;
    /** The cookie parameters. */
    cookies?: Record<string, any>;
    /** The header parameters. */
    headers?: Record<string, any>;
    /** The path parameters. */
    pathParams?: Record<string, any>;
    /** The query parameters. `transaction: 'true'` turns on the bundle transaction. */
    queryParams?: Record<string, any>;
  }
}
