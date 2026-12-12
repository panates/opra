import { type DynamicModule, Logger, Module, type Type } from '@nestjs/common';
import type { ApiDocumentFactory, HttpApi } from '@opra/common';
import type { HttpAdapter } from '@opra/http';
import { OpraHttpCoreModule } from './opra-http-core.module.js';

export namespace OpraHttpModule {
  /**
   * Synchronous configuration options for OpraHttpModule.
   *
   * `controllers` takes OPRA `HttpController` classes. The module generates
   * a NestJS controller for each of them and their child controllers.
   */
  export interface ModuleOptions extends BaseModuleOptions, ApiConfig {}

  /**
   * Asynchronous configuration options for OpraHttpModule.
   *
   * `controllers` takes OPRA `HttpController` classes. Give it here, next to
   * `useFactory`: it is not read from the factory result, which holds only
   * the `ApiConfig` part.
   */
  export interface AsyncModuleOptions extends BaseModuleOptions {
    /** Providers to be injected into the factory function */
    inject?: any[];
    /** Factory function that returns the ApiConfig object asynchronously */
    useFactory?: (...args: any[]) => Promise<ApiConfig> | ApiConfig;
  }

  /**
   * Base configuration options for the module.
   */
  export interface BaseModuleOptions extends Pick<
    DynamicModule,
    'imports' | 'providers' | 'exports' | 'controllers' | 'global'
  > {
    /** Custom token for the module */
    token?: any;
    /** Base path for the API */
    basePath?: string;
    /** Whether what this module publishes *about* its document is
     *  reachable without authentication: `GET $schema`, `GET $openapi`
     *  and the reference page at `$docs` with its assets, and the API
     *  catalog at `GET $apis` and `GET $schema/{name}`. They are views of
     *  the documents, so one switch covers them all. The
     *  `$bundle` route is not one of them — it carries requests to the
     *  API's own operations — and is never marked public. */
    schemaIsPublic?: boolean;
    /** Interceptor list for the HTTP adapter */
    interceptors?: (
      | HttpAdapter.InterceptorFunction
      | HttpAdapter.IHttpInterceptor
      | Type<HttpAdapter.IHttpInterceptor>
    )[];
    /** Whether to publish the native Opra schema at `GET $schema`, and the
     *  application's `ApiCatalog` at `GET $apis` and `GET $schema/{name}`.
     *  The `$bundle` batch route is registered either way.
     *  @defaultValue true */
    schema?: HttpAdapter.Options['schema'];
    /** Whether to publish an OpenAPI 3.0/3.1 mapping at `GET $openapi`.
     *  Requires the optional `@opra/openapi` package. @defaultValue false */
    openapi?: HttpAdapter.Options['openapi'];
    /** Whether to publish the interactive API reference UI (`@opra/api-ui`).
     *  Requires the optional `@opra/api-ui` package. Works on Express and
     *  Fastify; on Fastify set `platform: 'fastify'`. @defaultValue false */
    apiUi?: HttpAdapter.Options['apiUi'];
    /** Whether that page also publishes the documentation studio, reached
     *  by the button in its header and by `?edit=1`. Requires `apiUi`, and
     *  a document whose `translationStore` can be written to — see
     *  `ApiConfig.translationStore`. A write endpoint with no
     *  authentication of its own; off by default. @defaultValue false */
    enableStudio?: HttpAdapter.Options['enableStudio'];
    /**
     * Which NestJS platform this application runs on.
     *
     * Only the reference UI needs to know, and only because the two routers
     * will not accept the same wildcard: Express 5 registers `*splat` and
     * refuses a bare `*`, Fastify registers `*` and refuses the named form.
     * The routes are built while the module is being defined, before there
     * is an `HttpAdapterHost` to ask, so an application running on
     * `@nestjs/platform-fastify` states it here.
     *
     * @defaultValue 'express'
     */
    platform?: 'express' | 'fastify';
  }

  /**
   * OPRA API configuration details.
   */
  export interface ApiConfig extends Pick<
    ApiDocumentFactory.InitArguments,
    | 'types'
    | 'references'
    | 'info'
    /* Where this API's documentation texts come from, and which language
     * answers when a request asks for one there is no bundle for. Without
     * these a module could only ever publish what its decorators declare —
     * and `enableStudio` had nowhere to write, since the studio writes
     * through the store the document reads from. */
    | 'translations'
    | 'translationStore'
    | 'defaultLanguage'
  > {
    /** API name */
    name: string;
    /** API description */
    description?: string;
    /**
     * Validation scope applied to every request and response. Fields and
     * types outside this scope are not decoded or encoded.
     *
     * @defaultValue `'api'`
     */
    scope?: string;
    /**
     * The sections this API is organised into, as the reference page's
     * "Sections" view groups its operations - each with a name, and
     * optionally an icon and a description. An operation joins one by
     * naming it (`@HttpOperation({ sections: [...] })`).
     *
     * A module could not declare these at all: the `api` block was built
     * from `name`, `description` and the controllers alone, so the view
     * had nothing to group by and the page hid the control that switches
     * to it. The same was true of `servers`.
     */
    sections?: HttpApi.SectionInit[];
    /** The servers this API is published on. The first is the default one
     *  the reference page shows. */
    servers?: HttpApi.ServerInit[];
    /** Logger to be used */
    logger?: Logger;
  }
}

/**
 * OpraHttpModule
 *
 * Module that integrates OPRA HTTP support into the NestJS application.
 */
@Module({})
export class OpraHttpModule {
  /**
   * Configures the module synchronously and imports it at the root level.
   *
   * @param init - Module configuration options.
   * @returns NestJS dynamic module.
   *
   * @example
   * ```ts
   * import { Module } from '@nestjs/common';
   * import { OpraHttpModule } from '@opra/nestjs-http';
   * import { Customer } from './models/customer.js';
   * import { CustomersController } from './controllers/customers.controller.js';
   *
   * @Module({
   *   imports: [
   *     OpraHttpModule.forRoot({
   *       name: 'MyApi',
   *       basePath: '/api',
   *       types: [Customer],
   *       controllers: [CustomersController],
   *     }),
   *   ],
   * })
   * export class AppModule {}
   * ```
   */
  static forRoot(init: OpraHttpModule.ModuleOptions): DynamicModule {
    return {
      module: OpraHttpModule,
      imports: [OpraHttpCoreModule.forRoot(init)],
    };
  }

  /**
   * Configures the module asynchronously and imports it at the root level.
   *
   * `useFactory` returns the `ApiConfig` part only. Module options such as
   * `basePath` and `controllers` are given here, next to `useFactory`.
   *
   * @param options - Asynchronous module configuration options.
   * @returns NestJS dynamic module.
   * @throws `Error` if `useFactory` is not given.
   *
   * @example
   * ```ts
   * import { ConfigModule, ConfigService } from '@nestjs/config';
   *
   * OpraHttpModule.forRootAsync({
   *   imports: [ConfigModule],
   *   inject: [ConfigService],
   *   basePath: '/api',
   *   controllers: [CustomersController],
   *   useFactory: (config: ConfigService) => ({
   *     name: config.get('API_NAME'),
   *     types: [Customer],
   *   }),
   * });
   * ```
   */
  static forRootAsync(
    options: OpraHttpModule.AsyncModuleOptions,
  ): DynamicModule {
    return {
      module: OpraHttpModule,
      imports: [OpraHttpCoreModule.forRootAsync(options)],
    };
  }
}
