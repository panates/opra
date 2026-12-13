import { type DynamicModule, Logger, Module, type Type } from '@nestjs/common';
import type { ApiDocumentFactory } from '@opra/common';
import type { SocketioAdapter } from '@opra/socketio';
import * as socketio from 'socket.io';
import { OpraSocketioCoreModule } from './opra-socketio-core.module.js';

export namespace OpraSocketioModule {
  /**
   * Synchronous configuration options for OpraSocketioModule.
   *
   * `controllers` takes OPRA WebSocket controller classes. They are registered as
   * NestJS controllers, so they can use dependency injection, guards and
   * interceptors.
   */
  export interface ModuleOptions extends BaseModuleOptions, ApiConfig {}

  /**
   * Asynchronous configuration options for OpraSocketioModule.
   *
   * `controllers` takes OPRA WebSocket controller classes. Give it here, next to
   * `useFactory`: it is not read from the factory result, which holds only
   * the `ApiConfig` part.
   */
  export interface AsyncModuleOptions extends BaseModuleOptions {
    /** Providers to be injected into the factory function */
    inject?: any[];
    /**
     * Factory function that returns the ApiConfig object asynchronously. It
     * may also return `port` and `serverOptions`.
     */
    useFactory?: (
      ...args: any[]
    ) =>
      | Promise<ApiConfig & Pick<BaseModuleOptions, 'port' | 'serverOptions'>>
      | (ApiConfig & Pick<BaseModuleOptions, 'port' | 'serverOptions'>);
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
    /** Port the Socket.io server listens on. When it is not set, or is the
     *  port of the NestJS HTTP server, Socket.io is attached to that HTTP
     *  server. Otherwise it listens on its own port.
     *
     *  With `forRootAsync`, a `port` in the `useFactory` result wins over this
     *  one. */
    port?: number;
    /** Socket.io server options, such as `cors`, `path` and `transports`.
     *  With `forRootAsync`, `serverOptions` in the `useFactory` result win over
     *  these. */
    serverOptions?: Partial<socketio.ServerOptions>;
    /** Interceptor list for the Socket.io adapter */
    interceptors?: (
      | SocketioAdapter.InterceptorFunction
      | SocketioAdapter.IWSInterceptor
      | Type<SocketioAdapter.IWSInterceptor>
    )[];
  }

  /**
   * OPRA Socket.io API configuration details.
   */
  export interface ApiConfig extends Pick<
    ApiDocumentFactory.InitArguments,
    'types' | 'references' | 'info'
  > {
    /** API name */
    name: string;
    /** API description */
    description?: string;
    /**
     * Validation scope used to decode and encode messages. Fields and types
     * outside this scope are left out. No scope is applied when not set.
     */
    scope?: string;
    /** Logger to be used */
    logger?: Logger;
    /**
     * Whether to add the schema of this API to the application's `ApiCatalog`, which
     * `OpraHttpModule` publishes at `GET $apis` and `GET $schema/{name}`. Off by default: the
     * schema names the channels of the API.
     * @defaultValue false
     */
    publishSchema?: boolean;
  }
}

/**
 * OpraSocketioModule
 *
 * Module that integrates OPRA Socket.io support into the NestJS application.
 */
@Module({})
export class OpraSocketioModule {
  /**
   * Configures the module synchronously and imports it at the root level.
   *
   * @param init - Module configuration options.
   * @returns NestJS dynamic module.
   *
   * @example
   * ```ts
   * import { Module } from '@nestjs/common';
   * import { OpraSocketioModule } from '@opra/nestjs-socketio';
   * import { NotificationsController } from './controllers/notifications.controller.js';
   *
   * @Module({
   *   imports: [
   *     OpraSocketioModule.forRoot({
   *       name: 'NotificationsApi',
   *       port: 3001,
   *       controllers: [NotificationsController],
   *     }),
   *   ],
   * })
   * export class AppModule {}
   * ```
   */
  static forRoot(init: OpraSocketioModule.ModuleOptions): DynamicModule {
    return {
      module: OpraSocketioModule,
      imports: [OpraSocketioCoreModule.forRoot(init)],
    };
  }

  /**
   * Configures the module asynchronously and imports it at the root level.
   *
   * @param options - Asynchronous module configuration options.
   * @returns NestJS dynamic module.
   * @throws `Error` if `useFactory` is not given.
   *
   * @example
   * ```ts
   * import { ConfigModule, ConfigService } from '@nestjs/config';
   *
   * OpraSocketioModule.forRootAsync({
   *   imports: [ConfigModule],
   *   inject: [ConfigService],
   *   controllers: [NotificationsController],
   *   useFactory: (config: ConfigService) => ({
   *     name: config.get('API_NAME'),
   *   }),
   * });
   * ```
   */
  static forRootAsync(
    options: OpraSocketioModule.AsyncModuleOptions,
  ): DynamicModule {
    return {
      module: OpraSocketioModule,
      imports: [OpraSocketioCoreModule.forRootAsync(options)],
    };
  }
}
