import { Observable } from 'rxjs';
import { HttpBackend } from '../http-backend.js';
import type { HttpEvent } from './http-event.js';

/**
 * Functional form of {@link HttpHandler}: passes a request to the next step of
 * the chain and returns its events.
 *
 * @typeParam TRequest - Type of the request.
 */
export type HttpHandlerFn<
  TRequest extends HttpBackend.RequestInit = HttpBackend.RequestInit,
> = (req: TRequest) => Observable<HttpEvent>;

/**
 * The next step of the request chain. A class-based interceptor receives it as
 * `next` and calls `next.handle(req)` to pass the request on. Backends
 * implement it too, as the last step.
 *
 * @typeParam TRequest - Type of the request.
 */
export interface HttpHandler<
  TRequest extends HttpBackend.RequestInit = HttpBackend.RequestInit,
> {
  /**
   * Passes the request on and returns its events.
   *
   * @param req - The request.
   * @returns An observable of the request's events.
   */
  handle(req: TRequest): Observable<HttpEvent>;
}
