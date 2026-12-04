import { mergePrototype } from '@opra/common';
import http from 'http';
import { type StrictOmit } from 'ts-gems';
import { HttpResponseHost } from '../impl/http-response.host.js';
import type { ServerResponseHost } from '../impl/server-response-host.js';
import { isHttpOutgoingMessage, isHttpResponse } from '../type-guards.js';
import type { HttpRequest } from './http-request.interface.js';

/**
 * HttpOutgoing represents an outgoing HTTP response. (Express.Response)
 * It extends OutgoingMessage with additional functionality for handling HTTP responses.
 */
export interface HttpResponse extends StrictOmit<
  http.ServerResponse<HttpRequest>,
  'appendHeader' | 'setHeader'
> {
  statusCode: number;
  statusMessage: string;

  appendHeader(name: string, value: string | readonly string[]): this;

  getHeader(name: string): number | string | string[] | undefined;

  setHeader(name: string, value: number | string | readonly string[]): this;

  /**
   * Set _Content-Disposition_ header to _attachment_ with optional `filename`.
   */
  attachment(filename?: string): this;

  /* Clear cookie `name`. */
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
   * res.type('.html');
   * res.type('html');
   * res.type('json');
   * res.type('application/json');
   * res.type('png');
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
   * Send a response.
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

export interface CookieOptions {
  secret?: string;
  maxAge?: number;
  signed?: boolean;
  expires?: Date;
  httpOnly?: boolean;
  path?: string;
  domain?: string;
  secure?: boolean;
  encode?: (val: string) => string;
  sameSite?: boolean | 'lax' | 'strict' | 'none';
}

export namespace HttpResponse {
  /**
   * Creates an HttpOutgoing instance from various sources.
   *
   * @param instance - The source instance.
   * @returns The HttpOutgoing instance.
   */
  export function create(
    instance: http.OutgoingMessage | ServerResponseHost.Initiator,
  ): HttpResponse {
    if (isHttpResponse(instance)) return instance;
    if (!isHttpOutgoingMessage(instance)) {
      throw new TypeError(`${instance} is not an http OutgoingMessage`);
    }
    mergePrototype(instance, HttpResponseHost.prototype);
    return instance as HttpResponse;
  }
}
