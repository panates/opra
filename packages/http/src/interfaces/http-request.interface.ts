import { isPlainObject } from '@jsopen/objects';
import { mergePrototype } from '@opra/common';
import type http from 'http';
import { HttpRequestHost } from '../impl/http-request.host.js';
import { IncomingMessageHost } from '../impl/incoming-message-host.js';
import { isHttpIncomingMessage, isHttpRequest } from '../type-guards.js';
import { BodyReader } from '../utils/body-reader.js';
import type {
  ParseRangeOptions,
  ParseRangeResult,
  Ranges,
} from '../utils/parse-range.js';
import type { HttpResponse } from './http-response.interface.js';

/**
 * HttpRequest represents an incoming HTTP request.
 * It extends NodeIncomingMessage with additional functionality for handling HTTP requests.
 *
 * @remarks
 * The helpers are compatible with the Express request. `ctx.request` of an `HttpContext` is an
 * `HttpRequest`. {@link HttpRequest.create} turns a Node.js `IncomingMessage` into one by mixing
 * the helper methods into it.
 */
export interface HttpRequest extends http.IncomingMessage {
  /** The response of this request. */
  res: HttpResponse;

  /** The URL path the router is mounted on. Empty when there is none. */
  baseUrl: string;

  /** The request URL as received, before any router changed `url`. */
  originalUrl: string;

  /**
   * Return the protocol string "http" or "https"
   * When the "X-Forwarded-Proto" header field will be trusted
   * and used if present.
   */
  protocol: string;

  /**
   * Return the remote address from the trusted proxy.
   *
   * This is the remote address on the socket unless "trust proxy" is set.
   */
  ip: string;

  /**
   * When "trust proxy" is set, trusted proxy addresses + client.
   *
   * For example if the value were "client, proxy1, proxy2"
   * you would receive the array `["client", "proxy1", "proxy2"]`
   * where "proxy2" is the furthest down-stream and "proxy1" and
   * "proxy2" were trusted.
   */
  ips: string[];

  /**
   * Short-hand for:
   * ```ts
   * req.protocol === 'https'
   * ```
   */
  secure: boolean;

  /**
   * Used for signed cookies
   */
  secret?: string;

  /**
   * Parse the "Host" header field to a hostname.
   *
   * When the "trust proxy" setting trusts the socket
   * address, the "X-Forwarded-Host" header field will
   * be trusted.
   */
  hostname?: string;

  /**
   * Check if the request is fresh, aka
   * Last-Modified and/or the ETag still match.
   */
  fresh: boolean;

  /**
   * Path parameter values
   */
  params: Record<string, any>;

  /**
   * Cookie parameter values
   */
  cookies?: Record<string, any>;

  /**
   * Return request header.
   *
   * The `Referrer` header field is special-cased,
   * both `Referrer` and `Referer` are interchangeable.
   *
   * @example
   * ```ts
   * req.get('Content-Type');
   * // => "text/plain"
   *
   * req.get('content-type');
   * // => "text/plain"
   *
   * req.get('Something');
   * // => undefined
   * ```
   *
   */
  header(name: 'set-cookie'): string[] | undefined;

  header(name: string): string | undefined;

  /**
   * Return request header. Alias of `header()`: the name is case-insensitive, and `Referrer` and
   * `Referer` are interchangeable.
   */
  get(name: 'set-cookie'): string[] | undefined;

  get(name: string): string | undefined;

  /**
   * Check if the given `type(s)` is acceptable, returning
   * the best match when true, otherwise `false`, in which
   * case you should respond with 406 "Not Acceptable".
   * Called with no argument, returns the accepted types in order of preference.
   *
   * The `type` value may be a single mime type string
   * such as "application/json", the extension name
   * such as "json", a comma-delimited list such as "json, html, text/plain",
   * or an array `["json", "html", "text/plain"]`. When a list
   * or array is given the _best_ match, if any is returned.
   *
   * @example
   * ```ts
   * // Accept: text/html
   * req.accepts('html');
   * // => "html"
   *
   * // Accept: text/*, application/json
   * req.accepts('html');
   * // => "html"
   * req.accepts('text/html');
   * // => "text/html"
   * req.accepts('json, text');
   * // => "json"
   * req.accepts('application/json');
   * // => "application/json"
   *
   * // Accept: text/*, application/json
   * req.accepts('image/png');
   * req.accepts('png');
   * // => false
   *
   * // Accept: text/*;q=.5, application/json
   * req.accepts(['html', 'json']);
   * req.accepts('html, json');
   * // => "json"
   * ```
   */
  accepts(): string[];

  accepts(type: string): string | false;

  accepts(type: string[]): string | false;

  accepts(...type: string[]): string | false;

  /**
   * Returns the first accepted charset of the specified character sets,
   * based on the request's Accept-Charset HTTP header field.
   * If none of the specified charsets is accepted, returns false.
   *
   * For more information, or if you have issues or concerns, see accepts.
   */
  acceptsCharsets(): string[];

  acceptsCharsets(charsets: string[]): string | false;

  acceptsCharsets(...charset: string[]): string | false;

  /**
   * Returns the first accepted encoding of the specified encodings,
   * based on the request's Accept-Encoding HTTP header field.
   * If none of the specified encodings is accepted, returns false.
   *
   * For more information, or if you have issues or concerns, see accepts.
   */
  acceptsEncodings(): string[];

  acceptsEncodings(encodings: string[]): string | false;

  acceptsEncodings(...encoding: string[]): string | false;

  /**
   * Returns the first accepted language of the specified languages,
   * based on the request's Accept-Language HTTP header field.
   * If none of the specified languages is accepted, returns false.
   *
   * For more information, or if you have issues or concerns, see accepts.
   */
  acceptsLanguages(): string[];

  acceptsLanguages(lang: string): string | false;

  acceptsLanguages(lang: string[]): string | false;

  acceptsLanguages(...lang: string[]): string | false;

  /**
   * Returns the value of the `encoding` parameter of the `Content-Type` header, or `undefined`
   * when there is none.
   */
  characterEncoding(): string | undefined;

  /**
   * Check if the incoming request contains the "Content-Type"
   * header field, and it contains the give mime `type`.
   *
   * @example
   * ```ts
   * // With Content-Type: text/html; charset=utf-8
   * req.is('html');
   * req.is('text/html');
   * req.is('text/*');
   * // => true
   *
   * // When Content-Type is application/json
   * req.is('json');
   * req.is('application/json');
   * req.is('application/*');
   * // => true
   *
   * req.is('html');
   * // => false
   * ```
   */
  is(type: string | string[]): string | false | null;

  is(...types: string[]): string | false | null;

  /**
   * Parse Range header field, capping to the given `size`.
   *
   * @param size - The size of the resource.
   * @param options - Parse options.
   * @returns The ranges, `-1` when they are unsatisfiable, `-2` when the header is malformed, or
   *   `undefined` when there is no `Range` header.
   */
  range(
    size: number,
    options?: ParseRangeOptions,
  ): Ranges | ParseRangeResult | undefined;

  /**
   * Receives and parses the request body. The body is read once and cached.
   *
   * @remarks
   * `HttpContext.getBody()` uses it and also decodes the body; prefer that in operation handlers.
   *
   * @param options - Optional reader settings: `limit`, the maximum size, and `toFile`, to write
   *   the body to a temporary file.
   * @returns A promise that resolves to the body content.
   */
  readBody(options?: BodyReader.Options): Promise<string | Buffer | undefined>;
}

/**
 * Helpers of {@link HttpRequest}.
 */
export namespace HttpRequest {
  /**
   * Creates an HttpRequest instance from various sources.
   *
   * @remarks
   * An `HttpRequest` is returned as is. A Node.js `IncomingMessage` gets the helper methods mixed
   * in and is returned. A plain object is first turned into an `IncomingMessage` with
   * {@link IncomingMessageHost.create}.
   *
   * @param instance - The source instance.
   * @returns The HttpRequest instance.
   * @throws `TypeError` if `instance` is neither an `IncomingMessage` nor a plain object.
   *
   * @example
   * ```ts
   * const req = HttpRequest.create({
   *   method: 'GET',
   *   url: '/api/Customers',
   *   headers: { accept: 'application/json' },
   * });
   * ```
   */
  export function create(
    instance: http.IncomingMessage | IncomingMessageHost.Initiator,
  ): HttpRequest {
    if (isHttpRequest(instance)) return instance;
    if (!isHttpIncomingMessage(instance)) {
      if (isPlainObject(instance))
        instance = IncomingMessageHost.create(instance);
      else throw new TypeError(`${instance} is not an http IncomingMessage`);
    }
    mergePrototype(instance, HttpRequestHost.prototype);
    const req = instance as HttpRequest;
    req.baseUrl = req.baseUrl || '';
    req.params = req.params || {};
    return req;
  }
}
