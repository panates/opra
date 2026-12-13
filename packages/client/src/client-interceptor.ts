/**
 * Sends a request and resolves with what the transport answers.
 */
export type ClientHandlerFn<TReq> = (req: TReq) => Promise<any>;

/**
 * An interceptor function of a transport client. It calls `next` to send the request, and can
 * change the request, the answer or an error, or send the request again.
 */
export type ClientInterceptorFn<TReq> = (
  req: TReq,
  next: ClientHandlerFn<TReq>,
) => Promise<any>;

/**
 * An interceptor object, the alternative to {@link ClientInterceptorFn}.
 */
export interface ClientInterceptor<TReq> {
  intercept(req: TReq, next: ClientHandlerFn<TReq>): Promise<any>;
}

/**
 * Runs a request through interceptors, the first one outermost, then through `handler`.
 *
 * @param interceptors - The interceptors.
 * @param req - The request.
 * @param handler - Sends the request after the last interceptor.
 * @returns What the chain resolves with.
 */
export function runInterceptorChain<TReq>(
  interceptors: readonly (
    ClientInterceptorFn<TReq> | ClientInterceptor<TReq>
  )[],
  req: TReq,
  handler: ClientHandlerFn<TReq>,
): Promise<any> {
  const chain = (index: number): ClientHandlerFn<TReq> => {
    const interceptor = interceptors[index];
    if (!interceptor) return handler;
    const next = chain(index + 1);
    return r =>
      typeof interceptor === 'function'
        ? interceptor(r, next)
        : interceptor.intercept(r, next);
  };
  return chain(0)(req);
}
