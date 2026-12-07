import { Observable } from 'rxjs';
import { HttpBackend } from '../http-backend.js';
import type { HttpEvent } from './http-event.js';
import type { HttpHandler, HttpHandlerFn } from './http-handler.js';

/**
 * Functional form of {@link HttpInterceptor}, with the same arguments.
 *
 * @remarks
 * The clients do not accept this form yet: `FetchBackend.Options.interceptors`
 * takes only objects with an `intercept()` method. Wrap a function in such an
 * object to register it.
 *
 * @typeParam TRequest - Type of the request.
 */
export type HttpInterceptorFn<
  TRequest extends HttpBackend.RequestInit = HttpBackend.RequestInit,
> = (
  req: TRequest,
  next: HttpHandlerFn<TRequest>,
) => Observable<HttpEvent<unknown>>;

/**
 * Intercepts requests on their way to the backend.
 *
 * @remarks
 * An interceptor can read or change the request before it calls
 * `next.handle(req)`, and transform the returned event stream after it.
 * Register interceptors with `FetchBackend.Options.interceptors` (the
 * `interceptors` option of `OpraHttpClient`). They run in registration order;
 * the backend sends the request after the last one.
 *
 * @example
 * ```ts
 * const authInterceptor: HttpInterceptor<FetchBackend.RequestInit> = {
 *   intercept(req, next) {
 *     req.headers?.set('Authorization', 'Bearer ' + getToken());
 *     return next.handle(req);
 *   },
 * };
 *
 * const client = new OpraHttpClient('https://api.example.com', {
 *   interceptors: [authInterceptor],
 * });
 * ```
 *
 * @typeParam TRequest - Type of the request.
 */
export interface HttpInterceptor<
  TRequest extends HttpBackend.RequestInit = HttpBackend.RequestInit,
> {
  /**
   * Handles a request.
   *
   * @param req - The request.
   * @param next - The next step of the chain; call `next.handle(req)` to pass the request on.
   * @returns An observable of the request's events.
   */
  intercept(req: TRequest, next: HttpHandler<TRequest>): Observable<HttpEvent>;
}
