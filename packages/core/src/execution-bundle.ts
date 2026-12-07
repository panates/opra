import { OpraException, OpraSchema } from '@opra/common';
import { AsyncEventEmitter } from 'node-events-async';
import type { ExecutionContext } from './execution-context.js';
import type { PlatformAdapter } from './platform-adapter.js';

/**
 * ExecutionBundle provides a context for executing multiple operations.
 *
 * @remarks
 * A transport adapter creates one bundle for each batch request and one `ExecutionContext` per
 * sub-request, linked to the bundle through `ExecutionContext.bundle`. `HttpBundle` in
 * `@opra/http` is the HTTP subclass.
 *
 * Events: `'before-execute'` before the first sub-request; `'after-execute'` once after the last
 * one, also when the batch fails, so that services can commit or roll back a transaction
 * (check `success`); `'error'` on a batch-level error; `'finish'` once when the batch ends. Each
 * listener receives the bundle (`'error'`: the error, then the bundle). The adapter emits the same
 * events with a `bundle-` prefix.
 *
 * @example
 * ```ts
 * bundle.on('after-execute', async () => {
 *   if (bundle.success) await commit();
 *   else await rollback();
 * });
 * ```
 */
export class ExecutionBundle extends AsyncEventEmitter {
  /** The platform adapter that created this context */
  readonly __adapter: PlatformAdapter;
  /** The transport protocol being used (e.g., 'http', 'socketio') */
  readonly transport?: OpraSchema.Transport;
  /** The platform name (e.g., 'express', 'koa') */
  readonly platform: string = '';
  /** A collection of ExecutionContext created during execution */
  contexts: ExecutionContext[] = [];
  /**
   * Whether the sub-requests run in one transaction. Set by the transport adapter from the
   * incoming request. Data services that support it start the transaction on first use and
   * commit or roll it back on `'after-execute'`.
   */
  readonly transaction?: boolean;
  /**
   * Whether every sub-request succeeded and no batch-level error occurred. Set before
   * `'after-execute'` is emitted.
   */
  success?: boolean;
  /** Whether the bundle has finished executing. */
  finished?: boolean;
  /**
   * The batch-level error that stopped the bundle, if any. Sub-request errors are on each
   * context.
   */
  error?: OpraException;

  /**
   * Creates a new ExecutionBundle instance.
   *
   * @param init - The initialization parameters for the bundle.
   */
  constructor(init: ExecutionBundle.Initiator) {
    super();
    this.__adapter = init.__adapter;
    this.transport = init.transport;
    this.platform = init.platform || '';
  }
}

/**
 * Namespace for {@link ExecutionBundle} related types and interfaces.
 */
export namespace ExecutionBundle {
  /**
   * Initialization parameters for creating an {@link ExecutionBundle}.
   */
  export interface Initiator {
    /** The platform adapter */
    __adapter: PlatformAdapter;
    /** The transport protocol */
    transport?: OpraSchema.Transport;
    /** The platform name */
    platform?: string;
  }
}
