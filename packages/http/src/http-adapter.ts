import * as process from 'node:process';
import type { Readable } from 'node:stream';
import typeIs from '@browsery/type-is';
import type { ApiUiOptions } from '@opra/api-ui';
import {
  ArrayType,
  BadRequestError,
  HttpApi,
  HttpController,
  HttpHeaderCodes,
  HttpMediaType,
  HttpOperation,
  HttpOperationResponse,
  HttpParameter,
  HttpStatusCode,
  InternalServerError,
  isBlob,
  isReadable,
  isReadableStream,
  IssueSeverity,
  MethodNotAllowedError,
  MimeTypes,
  NotFoundError,
  OperationResult,
  OpraException,
  OpraHttpError,
  OpraSchema,
  safeJsonStringify,
} from '@opra/common';
import {
  ApiCatalog,
  kAssetCache,
  PlatformAdapter,
  runInterceptors,
} from '@opra/core';
import type { OpenApiDocumentFactory } from '@opra/openapi';
import { parse as parseContentType } from 'content-type';
import { splitString } from 'fast-tokenizer';
import http from 'http';
import MultipartStream from 'multipart-stream';
import type { EventMap } from 'node-events-async';
import { md5 } from 'super-fast-md5';
import { asMutable } from 'ts-gems';
import {
  type ErrorIssue,
  toArray,
  ValidationError,
  type Validator,
  vg,
} from 'valgen';
import { kBundle } from './constants.js';
import type { HttpBundle } from './http-bundle.js';
import { HttpContext } from './http-context.js';
import { IncomingMessageHost } from './impl/incoming-message-host.js';
import { MultipartReader } from './impl/multipart-reader.js';
import { ServerResponseHost } from './impl/server-response-host.js';
import { HttpRequest } from './interfaces/http-request.interface.js';
import { HttpResponse } from './interfaces/http-response.interface.js';
import { toReadable } from './utils/to-readeble.js';
import { wrapException } from './utils/wrap-exception.js';

/**
 * Base class for the HTTP platform adapters.
 *
 * @remarks
 * An adapter runs the whole request pipeline: it creates an `HttpContext` for each request
 * (`createContext()`), decodes the declared parameters and checks the content type
 * (`parseRequest()`), runs the interceptors and the operation handler (`handleRequest()`), and
 * encodes and sends the returned value (`sendResponse()`). It also runs `multipart/mixed` batch
 * requests (`handleBundle()`) and serves the document schema (`sendDocumentSchema()`).
 *
 * Do not extend this class to serve an application; use a concrete adapter such as
 * {@link ExpressAdapter}. A new transport implements `handleRawRequest()`.
 *
 * @typeParam T - The event map of the adapter.
 */
export abstract class HttpAdapter<
  T extends HttpAdapter.Events & EventMap<T> = HttpAdapter.Events,
> extends PlatformAdapter<T> {
  // readonly handler: HttpHandler;
  readonly transform: OpraSchema.Transport = 'http';
  /**
   * The URL prefix of every route of this adapter. Always starts with `/`.
   *
   * @defaultValue `'/'`
   */
  readonly basePath: string;
  /**
   * The document scope used to encode and decode requests, responses and the schema.
   *
   * @defaultValue `'api'`
   */
  scope: string;
  /**
   * The interceptor chain. Interceptors run on every request, in array order, before the
   * operation handler. The array can be changed at run time.
   */
  interceptors: (
    HttpAdapter.InterceptorFunction | HttpAdapter.IHttpInterceptor
  )[];
  /**
   * Whether `$schema` (native Opra schema) is published. See `HttpAdapter.Options.schema`.
   */
  schema: boolean;
  /**
   * Whether `$openapi` is published, and with which options, if any. See
   * `HttpAdapter.Options.openapi`.
   */
  openapi: boolean | OpenApiDocumentFactory.Options;
  /**
   * Whether the `@opra/api-ui` reference page is published, and with which options, if any.
   * See `HttpAdapter.Options.apiUi`. Concrete adapters (e.g. `ExpressAdapter`) mount it; this
   * base class only carries the option, because how a page is mounted depends on the transport.
   */
  apiUi: boolean | (ApiUiOptions & { path?: string });
  /**
   * Whether the reference page also publishes the documentation studio. See
   * `HttpAdapter.Options.enableStudio`.
   */
  enableStudio: boolean;
  /**
   * The APIs this adapter publishes the schemas of at `GET $apis` and `GET $schema/{name}`,
   * while `schema` is on. See `HttpAdapter.Options.catalog`.
   */
  readonly catalog: ApiCatalog;

  /**
   * Constructs a new instance.
   *
   * @param options - Options for the adapter.
   * @throws `TypeError` if `enableStudio` is set without `apiUi`.
   */
  protected constructor(options?: HttpAdapter.Options) {
    super(options);
    this.interceptors = [...(options?.interceptors || [])];
    this.basePath = options?.basePath || '/';
    if (!this.basePath.startsWith('/')) this.basePath = '/' + this.basePath;
    this.scope = options?.scope ?? 'api';
    this.schema = options?.schema ?? true;
    this.openapi = options?.openapi ?? false;
    this.apiUi = options?.apiUi ?? false;
    this.enableStudio = options?.enableStudio ?? false;
    this.catalog = options?.catalog ?? new ApiCatalog();
    if (this.enableStudio) {
      if (!this.apiUi) {
        /* The studio *is* the reference page in another mode, served from
         * the same route. Enabling one without the other asks for an editor
         * with nowhere to live, and silently publishing a docs page nobody
         * asked for would be the worse of the two answers. */
        throw new TypeError(
          '`enableStudio` requires `apiUi` to be enabled: the documentation ' +
            'studio is the reference page itself, served from the same route.',
        );
      }
      /* Said once, at startup, where somebody is looking. This route accepts
       * writes and saves them wherever the document's translation store
       * writes to; that it is on should never be something discovered from a
       * diff. */
      console.warn(
        '[opra] The documentation studio is enabled: this adapter publishes ' +
          "a route that writes documentation texts to this process's own " +
          'translation store. Do not leave it on in production.',
      );
    }
  }

  /**
   * The HTTP API of the document. Shorthand for `document.getHttpApi()`.
   */
  get api(): HttpApi {
    return this.document.getHttpApi();
  }

  /**
   * Creates the `HttpContext` of a request.
   *
   * @remarks
   * Upgrades `_req` and `_res` to {@link HttpRequest} and {@link HttpResponse}, links the context
   * to its bundle when the request is part of a batch, and emits `'create-context'`.
   *
   * @param _req - The incoming Node.js request.
   * @param _res - The outgoing Node.js response.
   * @param args - The matched route: `controller` and `controllerInstance`, `operation`, and
   *   `operationHandler`, the controller method that handles the operation. Omit for requests that
   *   match no operation.
   * @returns The new context.
   */
  async createContext(
    _req: http.IncomingMessage,
    _res: http.OutgoingMessage,
    args?: {
      controller?: HttpController;
      controllerInstance?: any;
      operation?: HttpOperation;
      operationHandler: Function;
    },
  ): Promise<HttpContext> {
    const request = HttpRequest.create(_req);
    const response = HttpResponse.create(_res);
    const ctx = new HttpContext({
      __adapter: this,
      // handleBundle() marks the sub-request it dispatches
      bundle: _req[kBundle] ?? _res[kBundle],
      __contDef: args?.controller,
      __controller: args?.controllerInstance,
      __oprDef: args?.operation,
      __handler: args?.operationHandler,
      platform: this.platform,
      request,
      response,
    });
    /* The bundle's success, and so the commit or rollback of a bundle
       transaction, is decided from the contexts it holds */
    ctx.bundle?.contexts.push(ctx);
    await this.emitAsync('create-context', ctx);
    return ctx;
  }

  /**
   * Handles a raw Node.js request.
   *
   * @remarks
   * Subclasses implement this as the entry point of the transport: find the controller and the
   * operation of the request, create the context with `createContext()` and call
   * `handleRequest()`. `handleBundle()` also calls it for each part of a batch.
   *
   * @param req - The incoming request.
   * @param res - The response to write to.
   * @returns A promise that resolves when the response is finished.
   */
  abstract handleRawRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void>;

  /**
   * Handles a request whose context is created.
   *
   * @remarks
   * The steps, in order:
   *
   * 1. Sets the `X-Opra-Version` header, and exposes the `X-Opra-*` headers when CORS is on.
   * 2. Calls `parseRequest()`. A failure is answered `400 Bad Request`.
   * 3. Emits `'request'`. A context with no operation handler is answered
   *    `405 Method Not Allowed`.
   * 4. Runs the interceptors, then the operation handler between the `'before-execute'` and
   *    `'after-execute'` events of the context and the matching `context-*` events of the adapter.
   *    `context.success` is set from `context.errors` and the response status.
   * 5. Calls `sendResponse()` with the returned value, unless the handler ended the response.
   *
   * A thrown error is wrapped with {@link wrapException} (a response validation error becomes
   * `500 RESPONSE_VALIDATION`), emitted as `'error'`, added to `context.errors` and sent as an
   * error response. In every case the context ends with `'finish'` on the context and
   * `'context-finish'` on the adapter.
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when the request is handled.
   */
  async handleRequest(context: HttpContext): Promise<void> {
    const { response } = context;
    try {
      response.setHeader(
        HttpHeaderCodes.X_Opra_Version,
        OpraSchema.SpecVersion,
      );
      // Expose headers if cors enabled
      if (response.getHeader(HttpHeaderCodes.Access_Control_Allow_Origin)) {
        // Expose X-Opra-* headers
        response.appendHeader(
          HttpHeaderCodes.Access_Control_Expose_Headers,
          Object.values(HttpHeaderCodes).filter(k =>
            k.toLowerCase().startsWith('x-opra-'),
          ),
        );
      }

      // Parse request
      try {
        await this.parseRequest(context);
      } catch (e: any) {
        if (e instanceof OpraException) throw e;
        if (e instanceof ValidationError) {
          throw new BadRequestError(
            {
              message: 'Request validation failed',
              code: 'REQUEST_VALIDATION',
              details: e.issues,
            },
            e,
          );
        }
        throw new BadRequestError(e);
      }
      await this.emitAsync('request', context);
      if (!context.__handler) throw new MethodNotAllowedError();

      const execute = async () => {
        await context.emitAsync('before-execute', context);
        await this.emitAsync('context-before-execute', context);
        /* Call operation handler */
        const responseValue = await context.__handler!.call(
          context.__controller,
          context,
        );
        context.success =
          !context.errors.length && context.response.statusCode < 400;
        await context.emitAsyncSafe('after-execute', responseValue, context);
        await this.emitAsyncSafe(
          'context-after-execute',
          responseValue,
          context,
        );
        // context
        /* Send response if not ended yet */
        if (!response.writableEnded) {
          await this.sendResponse(context, responseValue).finally(() => {
            if (!response.writableEnded) response.end();
          });
        }
      };

      // Only the end of the interceptor chain runs the handler: an
      // interceptor that does not call next() stops the request
      await runInterceptors(this.interceptors, context, execute);
    } catch (error: any) {
      context.success = false;
      let e = error;
      if (e instanceof ValidationError) {
        e = new InternalServerError(
          {
            message: 'Response validation failed',
            code: 'RESPONSE_VALIDATION',
            details: e.issues,
          },
          e,
        );
      } else e = wrapException(e);
      await this.emitAsyncSafe('error', e, context);
      context.errors.push(e);
      await this.sendResponse(context);
    } finally {
      context.finished = true;
      await context.emitAsyncSafe('finish', context);
      await this.emitAsyncSafe('context-finish', context);
    }
  }

  /**
   * Handles a batch request.
   *
   * @remarks
   * The request body is `multipart/mixed`; each part is a complete raw HTTP request. The parts run
   * one by one through `handleRawRequest()`, and their responses are sent back as one
   * `multipart/mixed` response with one `application/http` part per request, in the same order.
   * The `X-Request-Id` header of each request part is copied to its response part.
   *
   * Events, on the bundle and on the adapter with a `bundle-` prefix: `'before-execute'` before
   * the first part; `'after-execute'` once after the last part, also when the batch fails, so that
   * a transaction can commit or roll back; `'finish'` once after the response is sent. On a
   * batch-level error the bundle gets `error` and `success: false`, emits `'error'`, and the
   * error is sent as the response.
   *
   * @param bundle - The bundle of the batch request.
   * @returns A promise that resolves when the response is sent.
   * @throws `BadRequestError` if the request is not `multipart/mixed`. No event is emitted then.
   *
   * @example
   * The body of a batch request:
   * ```ts
   * // POST /api/$bundle?transaction=true HTTP/1.1
   * // Content-Type: multipart/mixed; boundary=batch
   * //
   * // --batch
   * // Content-Type: application/http
   * // X-Request-Id: req-1
   * //
   * // GET /api/Customers HTTP/1.1
   * //
   * // --batch--
   * ```
   */
  async handleBundle(bundle: HttpBundle) {
    const { request, response } = bundle;
    if (!request.is(MimeTypes.multipart_mixed))
      throw new BadRequestError(
        `Content-Type must be ${MimeTypes.multipart_mixed}`,
      );

    const reader = new MultipartReader(request, { isFile: () => true });
    let item: MultipartReader.Item | undefined;
    const subResponses: {
      response: ServerResponseHost;
      requestId: string;
    }[] = [];
    /* Services commit or roll back a bundle transaction on 'after-execute',
       so it is emitted exactly once, before any response is written */
    let afterExecuted = false;
    const emitAfterExecute = async () => {
      if (afterExecuted) return;
      afterExecuted = true;
      await bundle.emitAsync('after-execute', bundle);
      await this.emitAsync('bundle-after-execute', bundle);
    };

    try {
      try {
        await bundle.emitAsync('before-execute', bundle);
        await this.emitAsync('bundle-before-execute', bundle);
        // Process all sub-requests and buffer their responses
        while ((item = await reader.getNext())) {
          if (item.kind !== 'file') continue;
          // getNext() pauses the incoming stream as soon as a part starts;
          // resume it now so this file part's remaining bytes can still be
          // written to disk while we await its buffer below.
          reader.resume();
          const buffer = await item.buffer();
          const req = await IncomingMessageHost.from(buffer);
          const res = ServerResponseHost.create(req);
          req[kBundle] = bundle;
          await this.handleRawRequest(req, res);
          // Wait for request to be fully processed
          if (!res.writableEnded)
            await new Promise<void>(resolve => res.once('finish', resolve));
          subResponses.push({
            response: res,
            requestId: String(item.headers['x-request-id'] || ''),
          });
        }
        bundle.finished = true;
        bundle.success = !bundle.contexts.find(c => !c.success);
        // Not "safe": a failed commit has to fail the bundle
        await emitAfterExecute();
      } catch (e) {
        const error = wrapException(e);
        bundle.error = error;
        bundle.success = false;
        bundle.finished = true;
        // Lets a transaction roll back and release its connection
        await emitAfterExecute().catch(() => undefined);
        await bundle.emitAsyncSafe('error', error, bundle);
        await this._sendErrorResponse(response, [error], bundle);
        return;
      }

      // Add all parts synchronously before piping so SandwichStream
      // sees a fully populated queue and ends cleanly after the last part
      const stream = new MultipartStream();
      response.setHeader(
        'Content-Type',
        `multipart/mixed; boundary=${stream.boundary}`,
      );
      for (const subItem of subResponses) {
        stream.addPart({
          headers: {
            'Content-Type': 'application/http',
            'Content-Transfer-Encoding': 'binary',
            'X-Request-Id': subItem.requestId,
          },
          body: subItem.response.capacitor.createReadStream(),
        });
      }
      await new Promise<void>((resolve, reject) => {
        response.once('error', reject);
        stream.once('error', reject);
        stream.once('end', () => {
          response.end();
          resolve();
        });
        stream.on('data', (chunk: Buffer | string) => {
          response.write(chunk);
        });
        stream.resume();
      });
    } finally {
      // Once, after the response is written or the error response is sent
      await bundle.emitAsyncSafe('finish', bundle);
      await this.emitAsyncSafe('bundle-finish', bundle);
    }
  }

  /**
   * Parses the HTTP request.
   *
   * @remarks
   * Decodes the declared cookie, header, path and query parameters into the context, checks the
   * request `Content-Type` against the `.RequestContent()` declarations of the operation, and
   * reads the body at once when the request body is declared with `immediateFetch`. Then sets
   * the response status to the first 2xx status code of the declared responses.
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when the request is parsed.
   */
  async parseRequest(context: HttpContext): Promise<void> {
    await this._parseParameters(context);
    await this._parseContentType(context);
    if (context.__oprDef?.requestBody?.immediateFetch) await context.getBody();
    /* Set default status code as the first status code between 200 and 299 */
    if (context.__oprDef) {
      for (const r of context.__oprDef.responses) {
        const st = r.statusCode.find(sc => sc.start <= 299 && sc.end >= 200);
        if (st) {
          context.response.status(st.start);
          break;
        }
      }
    }
  }

  /**
   * Parses various HTTP parameters (cookies, headers, path, query).
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when parameters are parsed.
   * @throws {@link BadRequestError} If parameter validation fails.
   */
  protected async _parseParameters(context: HttpContext) {
    const { __oprDef, request } = context;
    if (!__oprDef) return;

    let key: string = '';
    try {
      const onFail = (issue: ErrorIssue) => {
        issue.location = key;
        return issue;
      };
      /* prepare decoders */

      const getDecoder = (prm: HttpParameter): Validator => {
        let decode = this[kAssetCache].get<Validator>(prm, 'decode');
        if (!decode) {
          decode = prm.generateCodec('decode', {
            scope: this.scope,
            ignoreReadonlyFields: true,
          });
          this[kAssetCache].set(prm, 'decode', decode);
        }
        return decode;
      };

      const paramsLeft = new Set([
        ...__oprDef.parameters,
        ...__oprDef.owner.parameters,
      ]);

      /* parse cookie parameters */
      if (request.cookies) {
        for (key of Object.keys(request.cookies)) {
          const oprPrm = __oprDef.findParameter(key, 'cookie');
          const cntPrm = __oprDef.owner.findParameter(key, 'cookie');
          const prm = oprPrm || cntPrm;
          if (!prm) continue;
          if (oprPrm) paramsLeft.delete(oprPrm);
          if (cntPrm) paramsLeft.delete(cntPrm);
          const decode = getDecoder(prm);
          const v: any = decode(request.cookies[key], {
            coerce: true,
            label: key,
            onFail,
          });
          const prmName = typeof prm.name === 'string' ? prm.name : key;
          if (v !== undefined) context.cookies[prmName] = v;
        }
      }

      /* parse headers */
      if (request.headers) {
        for (key of Object.keys(request.headers)) {
          const oprPrm = __oprDef.findParameter(key, 'header');
          const cntPrm = __oprDef.owner.findParameter(key, 'header');
          const prm = oprPrm || cntPrm;
          if (!prm) continue;
          if (oprPrm) paramsLeft.delete(oprPrm);
          if (cntPrm) paramsLeft.delete(cntPrm);
          const decode = getDecoder(prm);
          const v: any = decode(request.headers[key], {
            coerce: true,
            label: key,
            onFail,
          });
          const prmName = typeof prm.name === 'string' ? prm.name : key;
          if (v !== undefined) context.headers[prmName] = v;
        }
      }

      /* parse path parameters */
      if (request.params) {
        for (key of Object.keys(request.params)) {
          const oprPrm = __oprDef.findParameter(key, 'path');
          const cntPrm = __oprDef.owner.findParameter(key, 'path');
          const prm = oprPrm || cntPrm;
          if (!prm) continue;
          if (oprPrm) paramsLeft.delete(oprPrm);
          if (cntPrm) paramsLeft.delete(cntPrm);
          const decode = getDecoder(prm);
          const v: any = decode(request.params[key], {
            coerce: true,
            label: key,
            onFail,
          });
          if (v !== undefined) context.pathParams[key] = v;
        }
      }

      /* parse query parameters */
      const url = new URL(
        request.originalUrl || request.url || '/',
        'http://tempuri.org',
      );
      const { searchParams } = url;
      for (key of searchParams.keys()) {
        const oprPrm = __oprDef.findParameter(key, 'query');
        const cntPrm = __oprDef.owner.findParameter(key, 'query');
        const prm = oprPrm || cntPrm;
        if (!prm) continue;
        if (oprPrm) paramsLeft.delete(oprPrm);
        if (cntPrm) paramsLeft.delete(cntPrm);
        const decode = getDecoder(prm);
        let values: any[] = searchParams?.getAll(key);
        const prmName = typeof prm.name === 'string' ? prm.name : key;
        if (values?.length && (prm.type instanceof ArrayType || prm.isArray)) {
          values = values
            .map(v =>
              splitString(v, {
                delimiters: prm.arraySeparator || ',',
                quotes: true,
              }),
            )
            .flat();
          if (prm.type instanceof ArrayType)
            values = decode(values, { coerce: true, label: key, onFail });
          else
            values = values.map(v =>
              decode(v, { coerce: true, label: key, onFail }),
            );
          if (prm.parser) values = prm.parser(values);
          if (values.length) context.queryParams[prmName] = values;
        } else {
          let v = decode(values[0], { coerce: true, label: key, onFail });
          if (prm.parser) v = prm.parser(v);
          if (values.length) context.queryParams[prmName] = v;
        }
      }

      for (const prm of paramsLeft) {
        key = String(prm.name);
        // Throw error for required parameters
        if (prm.default !== undefined && typeof prm.name === 'string') {
          context.queryParams[prm.name] = prm.default;
        } else if (prm.required) {
          const decode = getDecoder(prm);
          decode(undefined, { coerce: true, label: String(prm.name), onFail });
        }
      }
    } catch (e: any) {
      if (e instanceof ValidationError) {
        throw new BadRequestError(
          {
            message: `Invalid parameter (${key}) value. ` + e.message,
            code: 'REQUEST_VALIDATION',
            details: e.issues,
          },
          e,
        );
      }
      throw e;
    }
  }

  /**
   * Parses and validates the request content type.
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when content type is parsed.
   * @throws {@link BadRequestError} If the content type is invalid or missing.
   */
  protected async _parseContentType(context: HttpContext) {
    const { request, __oprDef } = context;
    if (!__oprDef) return;
    if (__oprDef.requestBody?.content.length) {
      let mediaType: HttpMediaType | undefined;
      let contentType = request.header('content-type');
      if (contentType) {
        const ct = parseContentType(contentType);
        contentType = ct.type;
        mediaType = __oprDef.requestBody.content.find(
          mc =>
            mc.contentType &&
            typeIs.is(
              contentType!,
              Array.isArray(mc.contentType) ? mc.contentType : [mc.contentType],
            ),
        );
        if (mediaType) mediaType = Object.create(mediaType);
        if (ct && mediaType) {
          mediaType.contentType = contentType;
          mediaType.contentEncoding =
            ct.parameters?.['charset'] || mediaType.contentEncoding;
        }
      }
      if (!mediaType) {
        const contentTypes = __oprDef.requestBody.content
          .map(mc => mc.contentType)
          .flat();
        throw new BadRequestError(
          `Request body should be one of required content types (${contentTypes.join(', ')})`,
        );
      }
      asMutable(context).mediaType = mediaType;
    }
  }

  /**
   * Sends an HTTP response back to the client.
   *
   * @remarks
   * When `context.errors` is not empty, sends them as an `OperationResult` error response.
   * Otherwise picks the declared `HttpOperationResponse` that matches the status code and the
   * content type, shapes the value for the operation composition (for example, an
   * `Entity.FindMany` result is wrapped in an `OperationResult`), encodes and validates it against
   * the response type, and writes it. Streams, web streams and blobs are piped; objects are sent as
   * JSON. A value with no declared response type is sent as `OperationResult`, binary, JSON or
   * text, by its kind. An error raised here is sent as an error response.
   *
   * @param context - The HTTP execution context.
   * @param responseValue - The value to be sent in the response body.
   * @returns A promise that resolves when the response is sent.
   */
  async sendResponse(context: HttpContext, responseValue?: any): Promise<void> {
    if (context.errors.length) {
      context.errors = this._wrapExceptions(context.errors);
      return this._sendErrorResponse(context.response, context.errors, context);
    }
    const { response } = context;
    const { document } = this;
    try {
      const responseArgs = this._determineResponseArgs(context, responseValue);

      const { operationResponse, statusCode } = responseArgs;
      let { contentType, body } = responseArgs;

      const operationResultType = document.node.getDataType(OperationResult);
      let operationResultEncoder = this[kAssetCache].get<Validator>(
        operationResultType,
        'encode',
      );
      if (!operationResultEncoder) {
        operationResultEncoder = operationResultType.generateCodec('encode', {
          scope: this.scope,
          ignoreWriteonlyFields: true,
        });
        this[kAssetCache].set(
          operationResultType,
          'encode',
          operationResultEncoder,
        );
      }

      /* Validate response */
      if (operationResponse?.type) {
        if (!(
          body == null &&
          (statusCode as HttpStatusCode) === HttpStatusCode.NO_CONTENT
        )) {
          /* Generate encoder */
          const projection = responseArgs.projection || '*';
          const assetKey = md5(String(projection));
          let encode = this[kAssetCache].get<Validator>(
            operationResponse,
            'encode:' + assetKey,
          )!;
          if (!encode) {
            encode = operationResponse.type.generateCodec('encode', {
              scope: this.scope,
              partial: operationResponse.partial,
              allowNullOptionals: operationResponse.allowNullOptionals,
              projection,
              ignoreWriteonlyFields: true,
              onFail: issue =>
                `Response body validation failed: ` + issue.message,
            });
            if (operationResponse) {
              if (operationResponse.isArray) encode = vg.isArray(encode);
              this[kAssetCache].set(
                operationResponse,
                'encode:' + assetKey,
                encode,
              );
            }
          }
          /* Encode body */
          if (operationResponse.type.extendsFrom(operationResultType)) {
            if (body instanceof OperationResult) body = encode(body);
            else {
              body.payload = encode(body.payload);
              body = operationResultEncoder(body);
            }
          } else {
            if (
              body instanceof OperationResult &&
              contentType &&
              typeIs.is(contentType, [MimeTypes.opra_response_json])
            ) {
              body.payload = encode(body.payload);
              body = operationResultEncoder(body);
            } else {
              body = encode(body);
            }
          }

          if (
            body instanceof OperationResult &&
            operationResponse.type &&
            operationResponse.type !==
              document.node.getDataType(OperationResult)
          ) {
            body.type = operationResponse.type.name
              ? operationResponse.type.name
              : '#embedded';
          }
        }
      } else if (body != null) {
        if (body instanceof OperationResult) {
          body = operationResultEncoder(body);
          contentType = MimeTypes.opra_response_json;
        } else if (Buffer.isBuffer(body)) contentType = MimeTypes.binary;
        else if (typeof body === 'object') {
          contentType = contentType || MimeTypes.json;
          if (typeof body.toJSON === 'function') body = body.toJSON();
        } else {
          contentType = contentType || MimeTypes.text;
          body = String(body);
        }
      }
      /* Set content-type header value if not set */
      if (contentType && contentType !== responseArgs.contentType)
        response.setHeader('content-type', contentType);

      response.status(statusCode);
      if (body == null) {
        response.end();
        return;
      }
      let source: Readable | undefined;
      if (isReadable(body)) source = body;
      else if (isReadableStream(body)) source = toReadable(body);
      else if (isBlob(body)) source = toReadable(body);
      if (source) {
        await new Promise<void>((resolve, reject) => {
          source.once('error', reject);
          response.once('error', reject);
          response.once('finish', resolve);
          source.pipe(response);
        });
        return;
      }
      if (typeof body === 'object') body = JSON.stringify(body);
      if (!Buffer.isBuffer(body)) body = Buffer.from(String(body));
      response.end(body);
    } catch (error: any) {
      context.errors.push(error);
      context.errors = this._wrapExceptions(context.errors);
      return this._sendErrorResponse(context.response, context.errors, context);
    }
  }

  /**
   * Sends `errors` as an `OperationResult` error response.
   *
   * @remarks
   * Emits `'error'` on `context` with the first error and logs 5xx errors. The status code is
   * kept when it is already 400 or above, otherwise taken from the first error. Stack traces are
   * removed unless `NODE_ENV` is `dev` or `development`.
   *
   * @param response - The response to write to.
   * @param errors - The errors to send.
   * @param context - The context or bundle the errors belong to.
   */
  protected async _sendErrorResponse(
    response: HttpResponse,
    errors: any[],
    context: HttpContext | HttpBundle,
  ): Promise<void> {
    context.emitSafe('error', errors[0], context);
    if (this.logger?.error) {
      const logger = this.logger;
      errors.forEach(e => {
        if (e.status >= 500 && e.status < 600) logger.error(e);
      });
    }

    if (response.headersSent) {
      response.end();
      return;
    }

    let status = response.statusCode || 0;
    if (!status || status < Number(HttpStatusCode.BAD_REQUEST)) {
      status = errors[0].status;
      if (status < Number(HttpStatusCode.BAD_REQUEST))
        status = HttpStatusCode.INTERNAL_SERVER_ERROR;
    }
    response.statusCode = status;

    const { document } = this;
    const dt = document.node.getComplexType('OperationResult');
    let encode = this[kAssetCache].get<Validator>(dt, 'encode');
    if (!encode) {
      encode = dt.generateCodec('encode', {
        scope: this.scope,
        ignoreWriteonlyFields: true,
      });
      this[kAssetCache].set(dt, 'encode', encode);
    }
    // const { i18n } = this.adapter;
    const bodyObject = new OperationResult({
      errors: errors.map(x => {
        const o = x.toJSON();
        if (!(
          process.env.NODE_ENV === 'dev' ||
          process.env.NODE_ENV === 'development'
        ))
          delete o.stack;
        return o; // i18n.deep(o);
      }),
    });
    const body = encode(bodyObject);

    response.setHeader(
      HttpHeaderCodes.Content_Type,
      MimeTypes.opra_response_json + '; charset=utf-8',
    );
    response.setHeader(HttpHeaderCodes.Cache_Control, 'no-cache');
    response.setHeader(HttpHeaderCodes.Pragma, 'no-cache');
    response.setHeader(HttpHeaderCodes.Expires, '-1');
    response.setHeader(HttpHeaderCodes.X_Opra_Version, OpraSchema.SpecVersion);
    response.send(safeJsonStringify(body));
    response.end();
  }

  /**
   * Sends the document schema as a JSON response.
   *
   * @remarks
   * Serves `GET {basePath}/$schema`. The `?id=` query parameter selects a referenced
   * sub-document (an unknown id is answered `400 Bad Request`), and `?lang=` the language of the
   * documentation texts; without it the document's own default language is used.
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when the schema is sent.
   */
  async sendDocumentSchema(context: HttpContext): Promise<void> {
    const { request, response } = context;
    const { document } = this;
    response.setHeader('content-type', MimeTypes.json);
    const url = new URL(
      request.originalUrl || request.url || '/',
      'http://tempuri.org',
    );
    const { searchParams } = url;
    const documentId = searchParams.get('id');
    const doc = documentId ? document.findDocument(documentId) : document;
    if (!doc) {
      context.errors.push(
        new BadRequestError({
          message: `Document with given id [${documentId}] does not exists`,
        }),
      );
      return this.sendResponse(context);
    }
    /* Documentation language comes from `?lang=` alone — deliberately not
     * from `Accept-Language`. Sniffing the header would make one URL return
     * different bodies, which any shared cache in front of this service
     * would then serve to the wrong client (and `Vary: Accept-Language`,
     * the alternative, all but disables caching since real header values
     * are near-unique per browser). Without the parameter the document's
     * own default language answers — which resolves to nothing at all for
     * a document that ships no translations, leaving the texts written in
     * the source exactly as they are. */
    const lang = doc.resolveLanguage(searchParams.get('lang') || undefined);
    /* Check if response cache exists. The language is part of the key: the
     * same document serializes differently per language. */
    const cacheKey = `$schema${lang ? ':' + lang : ''}`;
    let responseBody = this[kAssetCache].get(doc, cacheKey);
    /* Create response if response cache does not exists */
    if (!responseBody) {
      const schema = doc.export({
        scope: this.scope,
        lang,
      });
      responseBody = JSON.stringify(schema);
      this[kAssetCache].set(doc, cacheKey, responseBody);
    }
    response.end(responseBody);
  }

  /**
   * Sends the list of the APIs in {@link catalog} as JSON.
   *
   * @remarks
   * Serves `GET {basePath}/$apis`: `{ apis: [...] }`, each item with the name, transport,
   * platform, title, version and description of an API, and `schema`, the URL of its schema
   * relative to this route (`$schema/{name}`). `?lang=` sets the language of the texts.
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when the list is sent.
   */
  async sendApiList(context: HttpContext): Promise<void> {
    const { request, response } = context;
    const { searchParams } = new URL(
      request.originalUrl || request.url || '/',
      'http://tempuri.org',
    );
    const apis = this.catalog
      .list(searchParams.get('lang') || undefined)
      .map(api => ({
        ...api,
        schema: '$schema/' + encodeURIComponent(api.name),
      }));
    response.setHeader('content-type', MimeTypes.json);
    response.end(JSON.stringify({ apis }));
  }

  /**
   * Sends the schema of an API in {@link catalog} as JSON.
   *
   * @remarks
   * Serves `GET {basePath}/$schema/{name}`, with `?id=` and `?lang=` as `$schema` takes them. The
   * schema is exported in the scope the API was registered with. An unknown name is answered
   * `404 Not Found`, and an unknown `id` `400 Bad Request`.
   *
   * @param context - The HTTP execution context.
   * @param name - The name the API is published under.
   * @returns A promise that resolves when the schema is sent.
   */
  async sendApiSchema(context: HttpContext, name: string): Promise<void> {
    const { request, response } = context;
    const { searchParams } = new URL(
      request.originalUrl || request.url || '/',
      'http://tempuri.org',
    );
    let text: string | undefined;
    try {
      text = this.catalog.exportSchema(name, {
        id: searchParams.get('id') || undefined,
        lang: searchParams.get('lang') || undefined,
      });
    } catch (e: any) {
      context.errors.push(new BadRequestError({ message: e.message }));
      return this.sendResponse(context);
    }
    if (text === undefined) {
      context.errors.push(
        new NotFoundError({ message: `No API named "${name}" is published` }),
      );
      return this.sendResponse(context);
    }
    response.setHeader('content-type', MimeTypes.json);
    response.end(text);
  }

  /**
   * Sends the document mapped to an OpenAPI 3.0/3.1 document as JSON.
   *
   * @remarks
   * Serves `GET {basePath}/$openapi`, with the same `?id=` sub-document lookup as
   * `sendDocumentSchema()`. Requires the optional `@opra/openapi` package, which is loaded on the
   * first call; without it the request is answered `500 Internal Server Error`.
   *
   * @param context - The HTTP execution context.
   * @returns A promise that resolves when the document is sent.
   */
  async sendOpenApiDocument(context: HttpContext): Promise<void> {
    const { request, response } = context;
    const { document } = this;
    const url = new URL(
      request.originalUrl || request.url || '/',
      'http://tempuri.org',
    );
    const { searchParams } = url;
    const documentId = searchParams.get('id');
    const doc = documentId ? document.findDocument(documentId) : document;
    if (!doc) {
      context.errors.push(
        new BadRequestError({
          message: `Document with given id [${documentId}] does not exists`,
        }),
      );
      return this.sendResponse(context);
    }
    if (!(doc.api instanceof HttpApi)) {
      context.errors.push(
        new BadRequestError({
          message: `Document${documentId ? ` [${documentId}]` : ''} has no HTTP api to convert to OpenAPI`,
        }),
      );
      return this.sendResponse(context);
    }
    let responseBody = this[kAssetCache].get(doc, `$openapi`);
    if (!responseBody) {
      let generate: typeof import('@opra/openapi').OpenApiDocumentFactory.generate;
      try {
        ({
          OpenApiDocumentFactory: { generate },
        } = await import('@opra/openapi'));
      } catch {
        context.errors.push(
          new InternalServerError({
            message:
              'OpenAPI export requires the "@opra/openapi" package to be installed',
          }),
        );
        return this.sendResponse(context);
      }
      const openApiOptions =
        typeof this.openapi === 'object' ? this.openapi : undefined;
      const openApiDoc = generate(doc, {
        scope: this.scope,
        ...openApiOptions,
      });
      responseBody = JSON.stringify(openApiDoc);
      this[kAssetCache].set(doc, `$openapi`, responseBody);
    }
    response.setHeader('content-type', MimeTypes.json);
    response.end(responseBody);
  }

  /**
   * Determines the response arguments (status code, content type, etc.) for a given response value.
   *
   * @param context - The HTTP execution context.
   * @param body - The response body.
   * @returns The determined response arguments.
   * @throws {@link InternalServerError} If response configuration is missing or invalid.
   */
  protected _determineResponseArgs(
    context: HttpContext,
    body: any,
  ): HttpAdapter.ResponseArgs {
    const { response, __oprDef } = context;

    const hasBody = body != null;
    const statusCode =
      !hasBody && (response.statusCode as any) === HttpStatusCode.OK
        ? HttpStatusCode.NO_CONTENT
        : response.statusCode;
    /* Parse content-type header */
    const parsedContentType =
      hasBody && response.hasHeader('content-type')
        ? parseContentType(String(response.getHeader('content-type')))
        : undefined;
    let contentType = parsedContentType?.type;
    /* Estimate content type if not defined */
    if (hasBody && !contentType) {
      if (body instanceof OperationResult)
        contentType = MimeTypes.opra_response_json;
      else if (Buffer.isBuffer(body)) contentType = MimeTypes.binary;
    }
    let operationResponse: HttpOperationResponse | undefined;

    const cacheKey = `HttpOperationResponse:${statusCode}${contentType ? ':' + contentType : ''}`;
    let responseArgs = this[kAssetCache].get<HttpAdapter.ResponseArgs>(
      response,
      cacheKey,
    );
    if (!responseArgs) {
      responseArgs = { statusCode, contentType } as HttpAdapter.ResponseArgs;

      if (__oprDef?.responses.length) {
        /* Filter available HttpOperationResponse instances according to status code. */
        const filteredResponses = __oprDef.responses.filter(r =>
          r.statusCode.find(
            sc => sc.start <= statusCode && sc.end >= statusCode,
          ),
        );

        /* Throw InternalServerError if controller returns non-configured status code */
        if (!filteredResponses.length && statusCode < 400) {
          throw new InternalServerError(
            `No responses defined for status code ${statusCode} in operation "${__oprDef.name}"`,
          );
        }

        /* We search for content-type in filtered HttpOperationResponse array */
        if (filteredResponses.length) {
          /* If no response returned, and content-type has not been set (No response wants to be returned by operation) */
          if (!hasBody) {
            /* Find HttpOperationResponse with no content-type */
            operationResponse = filteredResponses.find(r => !r.contentType);
          }

          if (!operationResponse) {
            /* Find HttpOperationResponse according to content-type */
            if (contentType) {
              // Find HttpEndpointResponse instance according to content-type header
              operationResponse = filteredResponses.find(r =>
                typeIs.is(contentType!, toArray(r.contentType)),
              );
              /* A response that declares no content type at all constrains
               * nothing, so it answers for whatever the operation actually
               * returned - the same reading the `!hasBody` branch above
               * already gives it. Without this, declaring
               * `.Response(200, { type: OperationResult })` and returning an
               * `OperationResult` is unsatisfiable: the body's type decides
               * the content type is `opra.response+json` a few lines up,
               * and nothing declared could ever match it. */
              operationResponse ??= filteredResponses.find(r => !r.contentType);
              if (!operationResponse) {
                throw new InternalServerError(
                  `Operation didn't configured to return "${contentType}" content`,
                );
              }
            } else {
              /* Select first HttpOperationResponse if content-type header has not been set */
              operationResponse = filteredResponses[0];
              if (operationResponse.contentType) {
                const ct = typeIs.normalize(
                  Array.isArray(operationResponse.contentType)
                    ? operationResponse.contentType[0]
                    : operationResponse.contentType,
                );
                if (typeof ct === 'string')
                  responseArgs.contentType = contentType = ct;
                else if (operationResponse.type)
                  responseArgs.contentType = MimeTypes.opra_response_json;
              }
            }
          }
          responseArgs.operationResponse = operationResponse;
          if (
            !operationResponse.statusCode.find(
              sc => sc.start <= statusCode && sc.end >= statusCode,
            )
          ) {
            responseArgs.statusCode = operationResponse.statusCode[0].start;
          }
        }
      }
      if (!hasBody) delete responseArgs.contentType;
      if (__oprDef?.composition?.startsWith('Entity.')) {
        if (context.queryParams.projection)
          responseArgs.projection = context.queryParams.projection;
      }
      this[kAssetCache].set(response, cacheKey, { ...responseArgs });
    }

    /* Fix response value according to composition */
    const composition = operationResponse?.owner.composition;
    if (composition && body != null) {
      switch (composition) {
        case 'Entity.Create':
        case 'Entity.Get':
        case 'Entity.FindMany':
        case 'Entity.Update': {
          if (!(body instanceof OperationResult)) {
            body = new OperationResult({
              payload: body,
            });
          }
          if (
            (composition === 'Entity.Create' ||
              composition === 'Entity.Update') &&
            composition &&
            body.affected == null
          ) {
            body.affected = 1;
          }
          break;
        }
        case 'Entity.Delete':
        case 'Entity.DeleteMany':
        case 'Entity.UpdateMany': {
          if (!(body instanceof OperationResult)) {
            body = new OperationResult({
              affected: body,
            });
          }
          body.affected =
            typeof body.affected === 'number'
              ? body.affected
              : typeof body.affected === 'boolean'
                ? body.affected
                  ? 1
                  : 0
                : undefined;
          break;
        }
        default:
          break;
      }
    }

    if (
      responseArgs.contentType &&
      responseArgs.contentType !== parsedContentType?.type
    ) {
      response.setHeader('content-type', responseArgs.contentType);
    }
    if (
      responseArgs.contentType &&
      body != null &&
      !(body instanceof OperationResult) &&
      typeIs.is(responseArgs.contentType!, [MimeTypes.opra_response_json])
    ) {
      body = new OperationResult({ payload: body });
    }

    if (hasBody) responseArgs.body = body;
    return responseArgs;
  }

  /**
   * Finds the path the API is served under from the path its reference page
   * is served under. The mount path of a request is the only place that knows
   * every prefix: `basePath` lacks a global prefix of NestJS and the path of
   * an application mounted in another one.
   *
   * @param mountPath - The full path the page is mounted at, `/v1/api/$docs`.
   * @param apiUiPath - The path of the page below the API, `/$docs`.
   */
  protected _getApiBasePath(mountPath: string, apiUiPath: string): string {
    const segments = (v: string) => v.split('/').filter(Boolean);
    const mount = segments(mountPath);
    const length = mount.length - segments(apiUiPath).length;
    return '/' + mount.slice(0, Math.max(length, 0)).join('/');
  }

  /**
   * Wraps each error with {@link wrapException} and sorts them from the most severe.
   *
   * @param exceptions - The errors to wrap.
   * @returns The wrapped errors; an `InternalServerError` when `exceptions` is empty.
   */
  protected _wrapExceptions(exceptions: any[]): OpraHttpError[] {
    const wrappedErrors = exceptions.map(wrapException);
    if (!wrappedErrors.length) wrappedErrors.push(new InternalServerError());
    // Sort errors from fatal to info
    wrappedErrors.sort((a, b) => {
      const i =
        IssueSeverity.Keys.indexOf(a.severity) -
        IssueSeverity.Keys.indexOf(b.severity);
      if (i === 0) return b.status - a.status;
      return i;
    });
    return wrappedErrors;
  }
}

/**
 * Types of {@link HttpAdapter}.
 */
export namespace HttpAdapter {
  /**
   * The callback an interceptor calls to continue the chain. Call `await next()` to run the
   * next interceptor, or the operation handler after the last one.
   */
  export type NextCallback = () => Promise<void>;

  /**
   * An interceptor in function form. It runs before the operation handler with the context and
   * the `next` callback, and can work before and after `await next()`.
   *
   * @example
   * ```ts
   * const adapter = new ExpressAdapter(app, document, {
   *   interceptors: [
   *     async (ctx: HttpContext, next) => {
   *       const start = Date.now();
   *       await next();
   *       console.log(`${ctx.request.method} ${ctx.request.url} ${Date.now() - start}ms`);
   *     },
   *   ],
   * });
   * ```
   */
  export type InterceptorFunction = IHttpInterceptor['intercept'];

  /**
   * An interceptor in object form. Implement `intercept` to wrap the processing of a request;
   * it receives the same arguments as an {@link HttpAdapter.InterceptorFunction}.
   *
   * @example
   * ```ts
   * class AuthInterceptor implements HttpAdapter.IHttpInterceptor {
   *   async intercept(ctx: HttpContext, next: HttpAdapter.NextCallback) {
   *     if (!ctx.request.header('authorization')) throw new UnauthorizedError();
   *     await next();
   *   }
   * }
   *
   * const adapter = new ExpressAdapter(app, document, {
   *   interceptors: [new AuthInterceptor()],
   * });
   * ```
   */
  export type IHttpInterceptor = {
    intercept(context: HttpContext, next: NextCallback): Promise<void>;
  };

  /**
   * Options of an {@link HttpAdapter}.
   */
  export interface Options extends PlatformAdapter.Options {
    /**
     * The URL prefix of every route of the adapter. A leading `/` is added when missing.
     *
     * @defaultValue `'/'`
     */
    basePath?: string;
    /**
     * The interceptors that run on every request, in array order, before the operation handler.
     *
     * @defaultValue `[]`
     */
    interceptors?: (InterceptorFunction | IHttpInterceptor)[];
    /**
     * The document scope used to encode and decode requests, responses and the schema. `'*'`
     * matches every scope.
     *
     * @defaultValue `'api'`
     */
    scope?: string;
    /**
     * Whether to publish the document's own native Opra schema at `GET $schema`. Set to `false`
     * to omit it, for example to keep the schema private in production.
     * @defaultValue true
     */
    schema?: boolean;
    /**
     * The APIs to publish the schemas of, at `GET $apis` (the list) and `GET $schema/{name}`
     * (a schema), while `schema` is on. The adapter adds its own API to it. Give one catalog to
     * every adapter of a server and register the documents of its other APIs (Kafka, RabbitMQ,
     * Socket.IO) in it, so that their schemas are published too. `GET $schema` still serves the
     * adapter's own document.
     * @defaultValue a catalog of the adapter's own API
     */
    catalog?: ApiCatalog;
    /**
     * Whether to publish an OpenAPI 3.0/3.1 mapping of the document at
     * `GET $openapi`. Requires the optional `@opra/openapi` package to be
     * installed — lazily imported on first request, so an adapter that
     * leaves this disabled (the default) never loads it. Pass an options
     * object instead of `true` to customize the generated document (see
     * `OpenApiDocumentFactory.Options`).
     * @defaultValue false
     */
    openapi?: boolean | OpenApiDocumentFactory.Options;
    /**
     * Whether to publish the interactive API reference UI (`@opra/api-ui`)
     * alongside this adapter's own routes. Requires the optional
     * `@opra/api-ui` package to be installed — lazily imported on first
     * request, so an adapter that leaves this disabled (the default)
     * never loads it. Pass an options object instead of `true` to
     * customize the rendered page (see `ApiUiOptions`); `path` (default
     * `"$docs"`) picks where it's mounted, relative to this adapter's own
     * `basePath`. *How* this actually gets mounted is entirely
     * transport-specific — see each concrete adapter (e.g.
     * `ExpressAdapter`) for what it does with this option.
     * @defaultValue false
     */
    apiUi?: boolean | (ApiUiOptions & { path?: string });
    /**
     * Whether the reference page above also publishes the documentation
     * studio — the same page in a writing mode, reached by a button in its
     * header and by `?edit=1` on its own url. Requires `apiUi`, and throws
     * when it is off: the studio is that page, not a second one.
     *
     * **A write endpoint with no authentication of its own.** It saves
     * through the document's `TranslationStore`, so a document whose store
     * cannot `save` has no studio at all and enabling this for one throws at
     * startup rather than failing at the first click. Everything else is an
     * application's own decision, which is why this is off by default and
     * says so in the log when it is on.
     *
     * Equivalent to `apiUi: { studio: true }`; this is the same switch
     * spelled at the adapter's own level, and an explicit `apiUi.studio`
     * wins over it.
     *
     * @defaultValue false
     */
    enableStudio?: boolean;
  }

  /**
   * The response chosen by `sendResponse()` for a returned value.
   */
  export interface ResponseArgs {
    /** The status code to send. */
    statusCode: number;
    /** The content type to send. Not set when there is no body. */
    contentType?: string;
    /** The declared response that matches the status code and the content type. */
    operationResponse?: HttpOperationResponse;
    /** The value to send, shaped for the operation composition. */
    body?: any;
    /** The fields to send, from the `projection` query parameter of an `Entity` operation. */
    projection?: string[] | '*';
  }

  /**
   * The events an `HttpAdapter` emits, with their arguments.
   *
   * @example
   * ```ts
   * // Tracing across all requests
   * adapter.on('context-before-execute', ctx => {
   *   ctx['traceStart'] = Date.now();
   * });
   * adapter.on('context-finish', ctx => {
   *   const ms = Date.now() - ctx['traceStart'];
   *   console.log(`${ctx.request.method} ${ctx.request.url} ${ms}ms`);
   * });
   *
   * // Batch logging
   * adapter.on('bundle-finish', bundle => {
   *   console.log(`Batch ${bundle.success ? 'succeeded' : 'failed'} (${bundle.size} requests)`);
   * });
   * ```
   */
  export interface Events {
    /** Emitted by `createContext()` when a new `HttpContext` is created, before interceptors run. */
    'create-context': [context: HttpContext];
    /**
     * Emitted by the NestJS middleware of `@opra/nestjs-http` after it creates a context, in
     * addition to `'create-context'`.
     */
    createContext: [context: HttpContext];
    /** Emitted when handling a request fails. */
    error: [error: Error, context?: HttpContext];
    /** Emitted after the request is parsed, before the operation runs. */
    request: [context: HttpContext];
    /** Emitted before an operation handler runs. */
    'context-before-execute': [context: HttpContext];
    /** Emitted after an operation handler returns, with the value it returned. */
    'context-after-execute': [responseValue: any, context: HttpContext];
    /** Emitted when the handling of a context ends, whether it succeeded or failed. */
    'context-finish': [context: HttpContext];
    /** Emitted by the Express and NestJS adapters when a batch (`$bundle`) request arrives. */
    'create-bundle': [bundle: HttpBundle];
    /** Emitted before the first request of a batch (`$bundle`) is processed. */
    'bundle-before-execute': [bundle: HttpBundle];
    /**
     * Emitted once after the requests of a batch are processed, also when the batch fails, so a
     * transaction can commit or roll back. Check `bundle.success`.
     */
    'bundle-after-execute': [bundle: HttpBundle];
    /** Emitted once when the handling of a batch ends, whether it succeeded or failed. */
    'bundle-finish': [bundle: HttpBundle];
  }
}
