import { InjectionToken, NgModule, Type } from '@angular/core';
import type { StrictOmit } from 'ts-gems';
import type { AngularBackend } from '../angular-backend.js';

/**
 * Options of `OpraClientModule.registerClient()` and `registerService()`:
 * the {@link AngularBackend.Options} plus the service URL and the DI token.
 */
export type OpraClientModuleOptions = AngularBackend.Options & {
  /** Base URL of the OPRA service. */
  serviceUrl: string;
  /**
   * DI token to provide the client or service under. Defaults to the class:
   * `OpraAngularClient` for `registerClient()`, the service class for
   * `registerService()`.
   */
  token?: string | InjectionToken<any>;
};

type _OpraClientModuleOptions = StrictOmit<OpraClientModuleOptions, 'token'>;

/**
 * A class that creates the client options, for the `useExisting` and
 * `useClass` forms of `OpraClientModule.registerClientAsync()` and
 * `registerServiceAsync()`.
 *
 * @example
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class ApiConfigFactory implements OpraModuleOptionsFactory {
 *   constructor(private config: ConfigService) {}
 *
 *   createOptions() {
 *     return { serviceUrl: this.config.get('API_URL') };
 *   }
 * }
 *
 * OpraClientModule.registerClientAsync({ useClass: ApiConfigFactory });
 * ```
 */
export interface OpraModuleOptionsFactory {
  /**
   * Returns the client options.
   *
   * @remarks
   * Return the options synchronously: the module passes the returned value
   * to the client as it is and does not wait for a `Promise`.
   *
   * @returns The client options, without `token`.
   */
  createOptions(): Promise<_OpraClientModuleOptions> | _OpraClientModuleOptions;
}

/**
 * Options of `OpraClientModule.registerClientAsync()` and
 * `registerServiceAsync()`. Give exactly one of `useFactory`, `useClass` or
 * `useExisting`; the module throws an `Error` when none is given.
 *
 * @remarks
 * `imports` and `providers` are accepted by the type but not used: provide
 * the dependencies of the factory elsewhere.
 */
export interface OpraClientModuleAsyncOptions extends Pick<
  NgModule,
  'imports' | 'providers'
> {
  /**
   * DI token to provide the client or service under. Defaults to the class:
   * `OpraAngularClient` for `registerClientAsync()`, the service class for
   * `registerServiceAsync()`.
   */
  token?: string | InjectionToken<any>;
  /**
   * An {@link OpraModuleOptionsFactory} class that is already provided
   * elsewhere. The module injects it and calls `createOptions()`.
   */
  useExisting?: Type<OpraModuleOptionsFactory>;
  /**
   * An {@link OpraModuleOptionsFactory} class. The module provides it,
   * injects it and calls `createOptions()`.
   */
  useClass?: Type<any>;
  /**
   * A factory function that returns the options. Its arguments are injected
   * from `deps`. Return the options synchronously; a `Promise` is not awaited.
   */
  useFactory?: (
    ...args: any[]
  ) => Promise<_OpraClientModuleOptions> | _OpraClientModuleOptions;
  /** DI tokens injected as the arguments of `useFactory`. */
  deps?: any[];
}
