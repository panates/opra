import { isPlainObject } from '@jsopen/objects';
import { mergePrototype } from '@opra/common';
import http from 'http';
import { type StrictOmit } from 'ts-gems';
import { HttpResponseHost } from '../impl/http-response.host.js';
import { IncomingMessageHost } from '../impl/incoming-message-host.js';
import { ServerResponseHost } from '../impl/server-response-host.js';
import { isHttpOutgoingMessage, isHttpResponse } from '../type-guards.js';
import type { HttpRequest } from './http-request.interface.js';

/**
 * HttpResponse represents an outgoing HTTP response, compatible with the Express response.
 * It extends ServerResponse with additional functionality for handling HTTP responses.
 *
 * @remarks
 * `ctx.response` of an `HttpContext` is an `HttpResponse`. In an operation handler, return the
 * value to send instead of writing it here: the adapter encodes and validates a returned value
 * against the declared response. Use the response for headers, cookies and the status code.
 * {@link HttpResponse.create} turns a Node.js `ServerResponse` into one by mixing the helper
 * methods into it.
 */
export interface HttpResponse extends StrictOmit<
  http.ServerResponse<HttpRequest>,
  'appendHeader' | 'setHeader'
> {
  statusCode: number;
  statusMessage: string;

  /**
   * Adds a value to the header `name`, keeping the values already set.
   *
   * @param name - The header name.
   * @param value - The value or values to add.
   */
  appendHeader(name: string, value: string | readonly string[]): this;

  /**
   * Returns the value of the header `name` set on the response. The name is case-insensitive.
   *
   * @param name - The header name.
   * @returns The header value, or `undefined` when it is not set.
   */
  getHeader(name: string): number | string | string[] | undefined;

  /**
   * Sets the header `name`, replacing any value already set. A `Content-Type` without a charset
   * gets the default charset of its MIME type, such as `charset=utf-8` for JSON.
   *
   * @param name - The header name.
   * @param value - The header value.
   * @throws `TypeError` if a `Content-Type` value is an array.
   */
  setHeader(name: string, value: number | string | readonly string[]): this;

  /**
   * Set _Content-Disposition_ header to _attachment_ with optional `filename`.
   */
  attachment(filename?: string): this;

  /**
   * Clear cookie `name`: sets it empty with an expiry date in the past.
   *
   * @param name - The cookie name.
   * @param options - Cookie options. `path` must match the one the cookie was set with; it
   *   defaults to `'/'`.
   */
  clearCookie(name: string, options?: CookieOptions): this;

  /**
   * Set cookie `name` to `val`, with the given `options`.
   *
   * Options:
   *
   * - `maxAge`: max-age in milliseconds, converted to `expires`
   * - `signed`: sign the cookie
   * - `path`: defaults to "/"
   *
   * Examples:
   *
   * ```ts
   * // "Remember Me" for 15 minutes
   * res.cookie('rememberme', '1', { expires: new Date(Date.now() + 900000), httpOnly: true });
   *
   * // save as above
   * res.cookie('rememberme', '1', { maxAge: 900000, httpOnly: true })
   * ```
   */
  cookie(name: string, val: string, options: CookieOptions): this;

  cookie(name: string, val: any, options: CookieOptions): this;

  cookie(name: string, val: any): this;

  /**
   * Set _Content-Type_ response header with `type` through `mime.lookup()`
   * when it does not contain "/", or set the Content-Type to `type` otherwise.
   *
   * @example
   * ```ts
   * res.contentType('.html');
   * res.contentType('html');
   * res.contentType('json');
   * res.contentType('application/json');
   * res.contentType('png');
   * ```
   */
  contentType(type: string): this;

  /**
   * Set Link header field with the given `links`.
   *
   * Examples:
   *
   * ```ts
   * res.links({
   *   next: 'http://api.example.com/users?page=2',
   *   last: 'http://api.example.com/users?page=5'
   * });
   * ```
   */
  links(links: Record<string, string>): this;

  /**
   * Set the location header to `url`.
   *
   * The given `url` can also be the name of a mapped url, for
   * example by default express supports "back" which redirects
   * to the _Referrer_ or _Referer_ headers or "/".
   *
   * Examples:
   *
   * ```ts
   * res.location('/foo/bar');
   * res.location('http://example.com');
   * res.location('../login'); // /blog/post/1 -> /blog/login
   * ```
   *
   * Mounting:
   *
   * When an application is mounted and `res.location()`
   * is given a path that does _not_ lead with "/" it becomes
   * relative to the mount-point. For example if the application
   * is mounted at "/blog", the following would become "/blog/login".
   *
   * ```ts
   * res.location('login');
   * ```
   *
   * While the leading slash would result in a location of "/login":
   *
   * ```ts
   * res.location('/login');
   * ```
   */
  location(url: string): this;

  /**
   * Redirect to the given `url` with optional response `status`
   * defaulting to 302.
   *
   * The resulting `url` is determined by `res.location()`, so
   * it will play nicely with mounted apps, relative paths,
   * `"back"` etc.
   *
   * Examples:
   *
   * ```ts
   * res.redirect('back');
   * res.redirect('/foo/bar');
   * res.redirect('http://example.com');
   * res.redirect(301, 'http://example.com');
   * res.redirect('http://example.com', 301);
   * res.redirect('../login'); // /blog/post/1 -> /blog/login
   * ```
   */
  redirect(url: string): void;

  redirect(status: number, url: string): void;

  /**
   * Set status `code`.
   */
  status(code: number): this;

  /**
   * Send the given HTTP status code.
   *
   * Sets the response status to `statusCode` and the body of the
   * response to the standard description from node's http.STATUS_CODES
   * or the statusCode number if no description.
   */
  sendStatus(statusCode: number): this;

  /**
   * Send a response and end it.
   *
   * @remarks
   * A string is sent as text and a `Buffer` as binary, unless `Content-Type` is already set; any
   * other object is sent as JSON. Sets `Content-Length`, and answers `304 Not Modified` when the
   * request is fresh.
   *
   * @example
   * ```ts
   * res.send(new Buffer('wahoo'));
   * res.send({ some: 'json' });
   * res.send('<p>some html</p>');
   * res.status(404).send('Sorry, cant find that');
   * ```
   */
  send(body?: any): this;
}

/**
 * Options of `HttpResponse.cookie()` and `HttpResponse.clearCookie()`.
 */
export interface CookieOptions {
  /** The secret used to sign the cookie. Defaults to `request.secret`. */
  secret?: string;
  /** The lifetime of the cookie in milliseconds. Sets both `Max-Age` and `Expires`. */
  maxAge?: number;
  /** Whether to sign the cookie value. Needs a `secret`. */
  signed?: boolean;
  /** The expiry date of the cookie. */
  expires?: Date;
  /** Whether the cookie is hidden from client-side JavaScript. */
  httpOnly?: boolean;
  /**
   * The path of the cookie.
   *
   * @defaultValue `'/'`
   */
  path?: string;
  /** The domain of the cookie. */
  domain?: string;
  /** Whether the cookie is sent over HTTPS only. */
  secure?: boolean;
  /**
   * A function that encodes the cookie value. Not applied at present: values are always
   * URL-encoded where needed.
   */
  encode?: (val: string) => string;
  /** The `SameSite` policy: `'lax'`, `'strict'` or `'none'`; `true` means `'strict'`. */
  sameSite?: boolean | 'lax' | 'strict' | 'none';
}

/**
 * Helpers of {@link HttpResponse}.
 */
export namespace HttpResponse {
  /**
   * Creates an HttpResponse instance from various sources.
   *
   * @remarks
   * An `HttpResponse` is returned as is. A Node.js `OutgoingMessage` gets the helper methods mixed
   * in and is returned. A plain {@link ServerResponseHost.Initiator} object is turned into a
   * response with {@link ServerResponseHost.create} first, answering `req`, or a `GET /` request
   * when `req` is not given.
   *
   * @param instance - The source instance.
   * @param req - The request a response created from an `Initiator` answers.
   * @returns The HttpResponse instance.
   * @throws `TypeError` if `instance` is neither an `OutgoingMessage` nor a plain object.
   */
  export function create(
    instance: http.OutgoingMessage | ServerResponseHost.Initiator,
    req?: http.IncomingMessage,
  ): HttpResponse {
    if (isHttpResponse(instance)) return instance;
    if (!isHttpOutgoingMessage(instance)) {
      if (isPlainObject(instance)) {
        instance = ServerResponseHost.create(
          req || IncomingMessageHost.create(),
          instance as ServerResponseHost.Initiator,
        );
      } else throw new TypeError(`${instance} is not an http OutgoingMessage`);
    }
    mergePrototype(instance, HttpResponseHost.prototype);
    return instance as HttpResponse;
  }
}
