import { type DynamicModule, Logger, Module, type Type } from '@nestjs/common';
import { ApiDocumentFactory } from '@opra/common';
import type { KafkaAdapter } from '@opra/kafka';
import { OpraKafkaCoreModule } from './opra-kafka-core.module.js';

export namespace OpraKafkaModule {
  /**
   * Synchronous configuration options for OpraKafkaModule.
   *
   * `controllers` takes OPRA MQ controller classes. They are registered as
   * NestJS controllers, so they can use dependency injection, guards and
   * interceptors.
   */
  export interface ModuleOptions extends BaseModuleOptions, ApiConfig {}

  /**
   * Asynchronous configuration options for OpraKafkaModule.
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
    /** Injection token of the `KafkaAdapter` provider. Defaults to the
     *  `KafkaAdapter` class. */
    id?: any;
    /** Interceptor list for the Kafka adapter */
    interceptors?: (
      | KafkaAdapter.InterceptorFunction
      | KafkaAdapter.IKafkaInterceptor
      | Type<KafkaAdapter.IKafkaInterceptor>
    )[];
  }

  /**
   * OPRA Kafka API configuration details.
   */
  export interface ApiConfig
    extends
      Pick<ApiDocumentFactory.InitArguments, 'types' | 'references' | 'info'>,
      Pick<
        KafkaAdapter.Config,
        'client' | 'consumers' | 'logExtra' | 'defaults'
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
 * OpraKafkaModule
 *
 * Module that integrates OPRA Kafka support into the NestJS application.
 */
@Module({})
export class OpraKafkaModule {
  /**
   * Configures the module synchronously and imports it at the root level.
   *
   * @param options - Module configuration options.
   * @returns NestJS dynamic module.
   *
   * @example
   * ```ts
   * import { Module } from '@nestjs/common';
   * import { OpraKafkaModule } from '@opra/nestjs-kafka';
   * import { OrderController } from './controllers/order.controller.js';
   *
   * @Module({
   *   imports: [
   *     OpraKafkaModule.forRoot({
   *       name: 'OrdersApi',
   *       client: {
   *         clientId: 'orders-service',
   *         bootstrapBrokers: ['localhost:9092'],
   *       },
   *       // Operations select a group with `.Kafka({ consumer: 'orders-group' })`
   *       consumers: { 'orders-group': {} },
   *       controllers: [OrderController],
   *     }),
   *   ],
   * })
   * export class AppModule {}
   * ```
   */
  static forRoot(options: OpraKafkaModule.ModuleOptions): DynamicModule {
    return {
      module: OpraKafkaModule,
      imports: [OpraKafkaCoreModule.forRoot(options)],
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
   * OpraKafkaModule.forRootAsync({
   *   imports: [ConfigModule],
   *   inject: [ConfigService],
   *   controllers: [OrderController],
   *   useFactory: (config: ConfigService) => ({
   *     name: 'OrdersApi',
   *     client: {
   *       clientId: 'orders-service',
   *       bootstrapBrokers: config.get('KAFKA_BROKERS').split(','),
   *     },
   *   }),
   * });
   * ```
   */
  static forRootAsync(
    options: OpraKafkaModule.AsyncModuleOptions,
  ): DynamicModule {
    return {
      module: OpraKafkaModule,
      imports: [OpraKafkaCoreModule.forRootAsync(options)],
    };
  }
}
