import { type DynamicModule, Logger, Module, type Type } from '@nestjs/common';
import type { ApiDocumentFactory } from '@opra/common';
import type { RabbitmqAdapter } from '@opra/rabbitmq';
import { OpraRabbitmqCoreModule } from './opra-rabbitmq-core.module.js';

export namespace OpraRabbitmqModule {
  /**
   * Synchronous configuration options for OpraRabbitmqModule.
   *
   * `controllers` takes OPRA MQ controller classes. They are registered as
   * NestJS controllers, so they can use dependency injection, guards and
   * interceptors.
   */
  export interface ModuleOptions extends BaseModuleOptions, ApiConfig {}

  /**
   * Asynchronous configuration options for OpraRabbitmqModule.
   *
   * `controllers` takes OPRA MQ controller classes. Give it here, next to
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
    /** Injection token of the `RabbitmqAdapter` provider. Defaults to the
     *  `RabbitmqAdapter` class. */
    id?: any;
    /** Interceptor list for the RabbitMQ adapter */
    interceptors?: (
      | RabbitmqAdapter.InterceptorFunction
      | RabbitmqAdapter.IRabbitmqInterceptor
      | Type<RabbitmqAdapter.IRabbitmqInterceptor>
    )[];
  }

  /**
   * OPRA RabbitMQ API configuration details.
   */
  export interface ApiConfig extends Pick<
    ApiDocumentFactory.InitArguments,
    'types' | 'references' | 'info'
  > {
    /** RabbitMQ connection: a URL, a list of URLs or connection options.
     *  Defaults to `amqp://guest:guest@localhost:5672`. */
    connection?: RabbitmqAdapter.Config['connection'];
    /**
     * Not used: setting it has no effect.
     *
     * @deprecated Will be removed in the next major version.
     */
    logExtra?: RabbitmqAdapter.Config['logExtra'];
    /** Default consumer settings, applied to every operation before its own
     *  settings. */
    defaults?: RabbitmqAdapter.Config['defaults'];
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
 * OpraRabbitmqModule
 *
 * Module that integrates OPRA RabbitMQ support into the NestJS application.
 */
@Module({})
export class OpraRabbitmqModule {
  /**
   * Configures the module synchronously and imports it at the root level.
   *
   * @param options - Module configuration options.
   * @returns NestJS dynamic module.
   *
   * @example
   * ```ts
   * import { Module } from '@nestjs/common';
   * import { OpraRabbitmqModule } from '@opra/nestjs-rabbitmq';
   * import { OrderController } from './controllers/order.controller.js';
   *
   * @Module({
   *   imports: [
   *     OpraRabbitmqModule.forRoot({
   *       name: 'OrdersApi',
   *       connection: 'amqp://localhost',
   *       controllers: [OrderController],
   *     }),
   *   ],
   * })
   * export class AppModule {}
   * ```
   */
  static forRoot(options: OpraRabbitmqModule.ModuleOptions): DynamicModule {
    return {
      module: OpraRabbitmqModule,
      imports: [OpraRabbitmqCoreModule.forRoot(options)],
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
   * OpraRabbitmqModule.forRootAsync({
   *   imports: [ConfigModule],
   *   inject: [ConfigService],
   *   controllers: [OrderController],
   *   useFactory: (config: ConfigService) => ({
   *     name: 'OrdersApi',
   *     connection: config.get('RABBITMQ_URL'),
   *   }),
   * });
   * ```
   */
  static forRootAsync(
    options: OpraRabbitmqModule.AsyncModuleOptions,
  ): DynamicModule {
    return {
      module: OpraRabbitmqModule,
      imports: [OpraRabbitmqCoreModule.forRootAsync(options)],
    };
  }
}
