/**
 * An interceptor as the platform adapters accept it: a function, or an object with an
 * `intercept()` method, that gets the context and a `next` callback.
 *
 * @typeParam TContext - Type of the execution context.
 */
export type AnyInterceptor<TContext> =
  | ((context: TContext, next: () => Promise<any>) => Promise<any>)
  | { intercept(context: TContext, next: () => Promise<any>): Promise<any> };

/**
 * Runs `execute` through a chain of interceptors.
 *
 * @remarks
 * The interceptors run in array order. Each one calls `next()` to pass control to the next
 * interceptor; after the last one, `next()` runs `execute`. `execute` runs only at the end of the
 * chain, so it runs at most once, and an interceptor that does not call `next()` stops it. Entries
 * that are neither a function nor an object with `intercept()` are skipped.
 *
 * @param interceptors - The interceptors. When empty or not given, `execute` is called directly.
 * @param context - The context passed to every interceptor.
 * @param execute - The work the chain wraps, such as running the operation handler.
 * @returns A promise that resolves when the chain has finished.
 */
export async function runInterceptors<TContext>(
  interceptors: readonly AnyInterceptor<TContext>[] | undefined,
  context: TContext,
  execute: () => Promise<any>,
): Promise<void> {
  if (!interceptors?.length) {
    await execute();
    return;
  }
  let i = 0;
  const next = async (): Promise<any> => {
    if (i >= interceptors.length) return execute();
    const interceptor: any = interceptors[i++];
    if (typeof interceptor === 'function') return interceptor(context, next);
    if (typeof interceptor?.intercept === 'function')
      return interceptor.intercept(context, next);
    return next();
  };
  await next();
}
