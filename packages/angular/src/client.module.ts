import { HttpClient } from '@angular/common/http';
import {
  type EnvironmentProviders,
  importProvidersFrom,
  type ModuleWithProviders,
  NgModule,
  type Provider,
  Type,
} from '@angular/core';
import { kClient } from '@opra/client';
import { OpraAngularClient } from './angular-client.js';
import { OPRA_CLIENT_MODULE_OPTIONS } from './constants.js';
import type {
  OpraClientModuleAsyncOptions,
  OpraClientModuleOptions,
  OpraModuleOptionsFactory,
} from './interfaces/module-options.interface.js';

/**
 * Angular module that provides an OPRA client, or a service built on one,
 * through dependency injection.
 *
 * @remarks
 * The module builds the `AngularBackend` and the `OpraAngularClient` itself;
 * the caller gives only `serviceUrl` and the options. Requests go through
 * Angular's `HttpClient`, so Angular interceptors apply.
 */
@NgModule({})
export class OpraClientModule {
  /**
   * Provides an `OpraAngularClient` for the given service URL.
   *
   * @remarks
   * The client is provided under `options.token`, or under the
   * `OpraAngularClient` class when no token is given.
   *
   * @example
   * ```ts
   * export const API_CLIENT = new InjectionToken<HttpClientBase>('API_CLIENT');
   *
   * @NgModule({
   *   providers: [provideHttpClient()],
   *   imports: [
   *     OpraClientModule.registerClient({
   *       serviceUrl: 'https://api.example.com',
   *       token: API_CLIENT,
   *     }),
   *   ],
   * })
   * export class AppModule {}
   *
   * @Injectable()
   * export class ProductsService {
   *   constructor(@Inject(API_CLIENT) private client: HttpClientBase) {}
   * }
   * ```
   *
   * @param options - Configuration options for the client.
   * @returns A ModuleWithProviders instance.
   */
  public static registerClient(
    options: OpraClientModuleOptions,
  ): ModuleWithProviders<OpraClientModule> {
    const CLIENT_TOKEN = options.token || OpraAngularClient;
    return {
      ngModule: OpraClientModule,
      providers: [
        {
          provide: CLIENT_TOKEN,
          deps: [HttpClient],
          useFactory: (httpClient: HttpClient) =>
            new OpraAngularClient(httpClient, options.serviceUrl, options),
        },
      ],
    };
  }

  /**
   * Provides a service class built on its own `OpraAngularClient`.
   *
   * @remarks
   * The module calls `new serviceClass(client)` with an `OpraAngularClient`
   * for `options.serviceUrl`, and also stores the client on the service under
   * the `kClient` symbol. The service is provided under `options.token`, or
   * under its class.
   *
   * @example
   * ```ts
   * export class OrdersService {
   *   constructor(private client: HttpClientBase) {}
   *
   *   getOrder(id: string) {
   *     return this.client.get<Order>(`orders@${id}`).getBody();
   *   }
   * }
   *
   * @NgModule({
   *   providers: [provideHttpClient()],
   *   imports: [
   *     OpraClientModule.registerService(OrdersService, {
   *       serviceUrl: 'https://api.example.com',
   *     }),
   *   ],
   * })
   * export class AppModule {}
   * ```
   *
   * @param serviceClass - The service class to register.
   * @param options - Configuration options for the service.
   * @returns A ModuleWithProviders instance.
   */
  public static registerService<T>(
    serviceClass: Type<T>,
    options: OpraClientModuleOptions,
  ): ModuleWithProviders<OpraClientModule> {
    const SERVICE_TOKEN = options.token || serviceClass;
    return {
      ngModule: OpraClientModule,
      providers: [
        {
          provide: SERVICE_TOKEN,
          deps: [HttpClient],
          useFactory: (httpClient: HttpClient) => {
            const opraAngularClient = new OpraAngularClient(
              httpClient,
              options.serviceUrl,
              options,
            );
            const service = new serviceClass(opraAngularClient);
            service[kClient] = opraAngularClient;
            return service;
          },
        },
      ],
    };
  }

  /**
   * Provides an `OpraAngularClient` whose options are resolved through
   * dependency injection, for example when the service URL or credentials
   * come from a configuration service at runtime.
   *
   * @remarks
   * The options come from `useFactory`, `useClass` or `useExisting` and are
   * provided under {@link OPRA_CLIENT_MODULE_OPTIONS}. The client is provided
   * under `options.token`, or under the `OpraAngularClient` class.
   *
   * @example
   * ```ts
   * OpraClientModule.registerClientAsync({
   *   token: API_CLIENT,
   *   useFactory: (config: ConfigService) => ({
   *     serviceUrl: config.get('API_URL'),
   *     defaults: {
   *       headers: new Headers({ Authorization: `Bearer ${config.get('TOKEN')}` }),
   *       params: new URLSearchParams(),
   *     },
   *   }),
   *   deps: [ConfigService],
   * });
   * ```
   *
   * @param options - Asynchronous configuration options for the client.
   * @returns A ModuleWithProviders instance.
   */
  public static registerClientAsync(
    options: OpraClientModuleAsyncOptions,
  ): ModuleWithProviders<OpraClientModule> {
    const CLIENT_TOKEN = options.token || OpraAngularClient;
    const asyncProviders = this._createAsyncProviders(options);
    return {
      ngModule: OpraClientModule,
      providers: [
        ...asyncProviders,
        {
          provide: CLIENT_TOKEN,
          deps: [HttpClient, OPRA_CLIENT_MODULE_OPTIONS],
          useFactory: (httpClient: HttpClient, opts: OpraClientModuleOptions) =>
            new OpraAngularClient(httpClient, opts.serviceUrl, opts),
        },
      ],
    };
  }

  /**
   * The async form of {@link OpraClientModule.registerService}: the options
   * are resolved through dependency injection, as in
   * {@link OpraClientModule.registerClientAsync}.
   *
   * @param serviceClass - The service class to register.
   * @param options - Asynchronous configuration options for the service.
   * @returns A ModuleWithProviders instance.
   */
  public static registerServiceAsync<T>(
    serviceClass: Type<T>,
    options: OpraClientModuleAsyncOptions,
  ): ModuleWithProviders<OpraClientModule> {
    const SERVICE_TOKEN = options.token || serviceClass;
    const asyncProviders = this._createAsyncProviders(options);
    return {
      ngModule: OpraClientModule,
      providers: [
        ...asyncProviders,
        {
          provide: SERVICE_TOKEN,
          deps: [HttpClient, OPRA_CLIENT_MODULE_OPTIONS],
          useFactory: (
            httpClient: HttpClient,
            opts: OpraClientModuleOptions,
          ) => {
            const opraAngularClient = new OpraAngularClient(
              httpClient,
              opts.serviceUrl,
              opts,
            );
            const service = new serviceClass(opraAngularClient);
            service[kClient] = opraAngularClient;
            return service;
          },
        },
      ],
    };
  }

  private static _createAsyncProviders(
    options: OpraClientModuleAsyncOptions,
  ): (Provider | EnvironmentProviders)[] {
    const providers: (Provider | EnvironmentProviders)[] = [];
    if (options.imports?.length)
      providers.push(importProvidersFrom(...(options.imports as any[])));
    if (options.providers?.length) providers.push(...options.providers);

    if (options.useExisting || options.useFactory)
      return [...providers, this._createAsyncOptionsProvider(options)];

    if (options.useClass) {
      return [
        ...providers,
        this._createAsyncOptionsProvider(options),
        {
          provide: options.useClass,
          useClass: options.useClass,
        },
      ];
    }

    throw new Error(
      'Invalid configuration. Must provide useFactory, useClass or useExisting',
    );
  }

  private static _createAsyncOptionsProvider(
    options: OpraClientModuleAsyncOptions,
  ): Provider {
    const useFactory = options.useFactory;
    if (useFactory) {
      return {
        provide: OPRA_CLIENT_MODULE_OPTIONS,
        useFactory: (...args: any[]) => checkOptions(useFactory(...args)),
        deps: options.deps || [],
      };
    }
    const useClass = options.useClass || options.useExisting;
    if (useClass) {
      return {
        provide: OPRA_CLIENT_MODULE_OPTIONS,
        useFactory: (factory: OpraModuleOptionsFactory) =>
          checkOptions(factory.createOptions()),
        deps: [useClass],
      };
    }
    throw new Error(
      'Invalid configuration. Must provide useFactory, useClass or useExisting',
    );
  }
}

/**
 * Angular's dependency injection is synchronous, so the options cannot come
 * from a `Promise`. Fails with a clear message instead of `new URL(undefined)`.
 */
function checkOptions<T>(options: T): T {
  if (options && typeof (options as any).then === 'function') {
    throw new TypeError(
      'OpraClientModule: the options factory returned a Promise. ' +
        'Angular providers are synchronous; return the options directly.',
    );
  }
  return options;
}
