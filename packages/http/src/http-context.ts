import typeIs from '@browsery/type-is';
import {
  BadRequestError,
  HttpController,
  HttpMediaType,
  HttpOperation,
  InternalServerError,
  MimeTypes,
  NotAcceptableError,
} from '@opra/common';
import { ExecutionContext, kAssetCache } from '@opra/core';
import toml from 'toml';
import { type Validator } from 'valgen';
import yaml from 'yaml';
import type { HttpAdapter } from './http-adapter.js';
import type { HttpBundle } from './http-bundle.js';
import { MultipartReader } from './impl/multipart-reader.js';
import type { HttpRequest } from './interfaces/http-request.interface.js';
import type { HttpResponse } from './interfaces/http-response.interface.js';

/**
 * The execution context of one HTTP request.
 *
 * @remarks
 * The adapter creates a context for each request and passes it to the operation handler. It
 * holds the request and the response, the decoded parameters and, for a part of a batch request,
 * the bundle.
 *
 * Events, emitted on the context (see {@link HttpContext.Events}): `'before-execute'`,
 * `'after-execute'`, `'error'` and `'finish'`. The adapter emits the same lifecycle for every
 * context as `context-*` events, which is usually the simpler place to listen.
 *
 * @example
 * ```ts
 * adapter.on('create-context', ctx => {
 *   ctx.on('finish', () => {
 *     console.log(`${ctx.response.statusCode} success=${ctx.success}`);
 *   });
 * });
 * ```
 */
export class HttpContext extends ExecutionContext {
  protected _body?: any;
  protected _multipartReader?: MultipartReader;
  declare readonly __contDef: HttpController;
  declare readonly __oprDef: HttpOperation;
  declare readonly __controller: any;
  declare readonly __handler?: Function;
  declare readonly __adapter: HttpAdapter;
  /** The incoming request. */
  readonly request: HttpRequest;
  /** The outgoing response. */
  readonly response: HttpResponse;
  /**
   * The bundle this context belongs to. Set only for a part of a `multipart/mixed` batch
   * request, otherwise `undefined`.
   */
  declare readonly bundle?: HttpBundle;
  /**
   * The `.RequestContent()` declaration of the operation that matches the request
   * `Content-Type`. `undefined` when the operation declares no request content.
   */
  readonly mediaType?: HttpMediaType;
  /**
   * The decoded cookie parameters, keyed by parameter name. Holds only the parameters declared on
   * the operation or its controller; read others from `request`.
   */
  readonly cookies: Record<string, any>;
  /**
   * The decoded header parameters, keyed by parameter name. Holds only the parameters declared on
   * the operation or its controller; read others from `request`.
   */
  readonly headers: Record<string, any>;
  /**
   * The decoded path parameters, keyed by the `.PathParam()` name. Holds only the parameters
   * declared on the operation or its controller; read others from `request`.
   */
  readonly pathParams: Record<string, any>;
  /**
   * The decoded query parameters, keyed by parameter name, with declared defaults applied. Holds
   * only the parameters declared on the operation or its controller; read others from `request`.
   */
  readonly queryParams: Record<string, any>;
  /**
   * A collection of errors encountered during execution. The adapter checks it after the
   * operation handler returns: when it is not empty, the errors are sent instead of the returned
   * value.
   */
  errors: Error[] = [];

  /**
   * Creates a new instance. Adapters create contexts with `HttpAdapter.createContext()`.
   *
   * @param init - The initialization parameters for the context.
   */
  constructor(init: HttpContext.Initiator) {
    super({
      ...init,
      __docNode:
        init.__oprDef?.node ||
        init.__contDef?.node ||
        init.__adapter.document.node,
      transport: 'http',
    });
    if (init.__controller) this.__controller = init.__controller;
    if (init.__contDef) this.__contDef = Object.create(init.__contDef);
    if (init.__oprDef) this.__oprDef = Object.create(init.__oprDef);
    if (init.__handler) this.__handler = init.__handler;
    if (init.bundle) this.bundle = init.bundle;
    this.request = init.request;
    this.response = init.response;
    this.mediaType = init.mediaType;
    this.cookies = init.cookies || {};
    this.headers = init.headers || {};
    this.pathParams = init.pathParams || {};
    this.queryParams = init.queryParams || {};
    this._body = init.body;
    this.on('finish', () => {
      if (this._multipartReader)
        this._multipartReader.purge().catch(() => undefined);
    });
  }

  /**
   * Checks if the request is a multipart request.
   */
  get isMultipart(): boolean {
    return !!this.request.is('multipart');
  }

  /**
   * Retrieves the multipart reader for the current context.
   *
   * @remarks
   * Repeated calls return the same instance. The reader validates the parts against the
   * `.MultipartContent()` declaration and applies its `maxParts`, `maxPartSize`, `maxFieldSize`
   * and `maxTotalSize` limits. Its temporary files are deleted when the context finishes.
   *
   * @example
   * ```ts
   * if (ctx.isMultipart) {
   *   const reader = await ctx.getMultipartReader();
   *   const parts = await reader.getAll();
   * }
   * ```
   *
   * @returns A promise that resolves to the multipart reader.
   * @throws {@link InternalServerError} If the request content is not multipart.
   * @throws {@link NotAcceptableError} If the endpoint does not accept multipart requests.
   */
  async getMultipartReader(): Promise<MultipartReader> {
    if (!this.isMultipart)
      throw new InternalServerError(
        'Request content is not a multipart content',
      );
    if (this._multipartReader) return this._multipartReader;
    const { mediaType } = this;
    if (mediaType?.contentType) {
      const arr = Array.isArray(mediaType.contentType)
        ? mediaType.contentType
        : [mediaType.contentType];
      const contentType = arr.find(ct => typeIs.is(ct, ['multipart']));
      if (!contentType)
        throw new NotAcceptableError(
          'This endpoint does not accept multipart requests',
        );
    }
    const reader = new MultipartReader(
      this.request,
      {
        maxParts: mediaType?.maxParts,
        maxPartSize: mediaType?.maxPartSize,
        maxFieldSize: mediaType?.maxFieldSize,
        maxTotalSize: mediaType?.maxTotalSize,
        // Field values are decoded in the adapter's scope, as the body is
        scope: this.__adapter.scope,
      },
      mediaType,
    );
    this._multipartReader = reader;
    return reader;
  }

  /**
   * Retrieves and parses the request body.
   *
   * @remarks
   * The decoded body is cached, so repeated calls return the same value. JSON, YAML and TOML
   * bodies are parsed into objects, text bodies are returned as strings and other bodies as a
   * `Buffer`. The value is then decoded and validated against the type of the matching
   * `.RequestContent()` declaration. A multipart body is returned as the array of all its parts
   * (see {@link MultipartReader.getAll}).
   *
   * @param args - Optional arguments. `toFile: true` writes the raw body to a temporary file
   *   instead of memory and returns it as a {@link LocalFile}; a string gives the file path, or the
   *   file name in the temporary directory when it is relative.
   * @returns A promise that resolves to the parsed body.
   * @throws {@link BadRequestError} If the body cannot be parsed or validated.
   *
   * @example
   * ```ts
   * // JSON body, decoded against the declared request content type
   * const body = await ctx.getBody<Customer>();
   *
   * // Write a large binary upload to a temporary file
   * const file = await ctx.getBody<LocalFile>({ toFile: true });
   * ```
   */
  async getBody<T>(args?: { toFile: boolean | string }): Promise<T> {
    if (this._body !== undefined) return this._body;
    try {
      const { request, __oprDef, mediaType } = this;

      if (this.isMultipart) {
        const reader = await this.getMultipartReader();
        /* Retrieve all fields */
        const parts = await reader.getAll();
        /* Filter fields according to configuration */
        this._body = [...parts];
        return this._body;
      }

      this._body = await this.request.readBody({
        limit: __oprDef?.requestBody?.maxContentSize,
        toFile: args?.toFile,
      });
      if (this._body != null) {
        const encoding = request.characterEncoding();
        if (encoding) this._body = this._body.toString(encoding);
        if (
          Buffer.isBuffer(this._body) &&
          request.is([
            'json',
            'xml',
            'txt',
            'text',
            'yaml',
            'toml',
            MimeTypes.yaml2,
            MimeTypes.toml2,
          ])
        ) {
          this._body = this._body.toString('utf-8');
        }

        // Transform text to Object if media is JSON
        if (typeof this._body === 'string' && request.is(['json']))
          this._body = JSON.parse(this._body);
        // Transform text to Object if media is YAML
        if (
          typeof this._body === 'string' &&
          request.is(['yaml', MimeTypes.yaml2])
        )
          this._body = yaml.parse(this._body);
        // Transform text to Object if media is YAML
        if (
          typeof this._body === 'string' &&
          request.is(['toml', MimeTypes.toml2])
        )
          this._body = toml.parse(this._body);
      }

      if (mediaType) {
        // Decode/Validate the data object according to data model
        if (this._body && mediaType.type) {
          let decode = this.__adapter[kAssetCache].get<Validator>(
            mediaType,
            'decode',
          )!;
          if (!decode) {
            decode = mediaType.generateCodec('decode', {
              scope: this.__adapter.scope,
              partial: __oprDef?.requestBody?.partial,
              projection: '*',
              ignoreReadonlyFields: true,
              allowPatchOperators: __oprDef?.requestBody?.allowPatchOperators,
              allowNullOptionals: __oprDef?.requestBody?.allowNullOptionals,
              keepKeyFields: __oprDef?.requestBody?.keepKeyFields,
            });
            this.__adapter[kAssetCache].set(mediaType, 'decode', decode);
          }
          this._body = decode(this._body);
        }
      }
      return this._body;
    } catch (error: any) {
      throw new BadRequestError(error);
    }
  }
}

/**
 * Types of {@link HttpContext}.
 */
export namespace HttpContext {
  /**
   * Initialization parameters for creating an {@link HttpContext}.
   */
  export interface Initiator extends Omit<
    ExecutionContext.Initiator,
    '__adapter' | '__docNode' | 'transport'
  > {
    __adapter: HttpAdapter;
    __contDef?: HttpController;
    __oprDef?: HttpOperation;
    __controller?: any;
    __handler?: Function;
    bundle?: HttpBundle;
    request: HttpRequest;
    response: HttpResponse;
    cookies?: Record<string, any>;
    headers?: Record<string, any>;
    pathParams?: Record<string, any>;
    queryParams?: Record<string, any>;
    mediaType?: HttpMediaType;
    body?: any;
  }

  /**
   * The events an {@link HttpContext} emits, with their arguments.
   */
  export interface Events {
    /** Emitted just before the operation handler runs. */
    'before-execute': [_this: HttpContext];
    /** Emitted after the operation handler returns, with the value it returned. */
    'after-execute': [responseValue: any, _this: HttpContext];
    /** Emitted when handling the request fails. */
    error: [Error, _this: HttpContext];
    /** Emitted once when the handling of the context ends, whether it succeeded or failed. */
    finish: [_this: HttpContext];
  }
}
