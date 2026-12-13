import { isConstructor } from '@jsopen/objects';
import {
  type DynamicModule,
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ApiDocumentFactory } from '@opra/common';
import { ApiCatalog } from '@opra/core';
import { KafkaAdapter, type KafkaContext } from '@opra/kafka';
import {
  addToApiCatalog,
  MQControllerFactory,
  OpraApiCatalogModule,
} from '@opra/nestjs';
import { OPRA_KAFKA_MODULE_CONFIG } from './constants.js';
import type { OpraKafkaModule } from './opra-kafka.module.js';

const opraKafkaNestjsAdapterToken = Symbol('OpraKafkaNestjsAdapter');

@Module({})
@Global()
export class OpraKafkaCoreModule
  implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown
{
  constructor(
    private controllerFactory: MQControllerFactory,
    @Inject(opraKafkaNestjsAdapterToken)
    protected adapter: KafkaAdapter,
    @Inject(OPRA_KAFKA_MODULE_CONFIG)
    protected config: OpraKafkaModule.ApiConfig,
  ) {}

  static forRoot(moduleOptions: OpraKafkaModule.ModuleOptions): DynamicModule {
    return this._getDynamicModule({
      ...moduleOptions,
      providers: [
        ...(moduleOptions?.providers || []),
        {
          provide: OPRA_KAFKA_MODULE_CONFIG,
          useValue: {
            ...moduleOptions,
            logger: moduleOptions.logger || new Logger(moduleOptions.name),
          },
        },
      ],
    });
  }

  static forRootAsync(
    moduleOptions: OpraKafkaModule.AsyncModuleOptions,
  ): DynamicModule {
    if (!moduleOptions.useFactory)
      throw new Error('Invalid configuration. Must provide "useFactory"');

    return this._getDynamicModule({
      ...moduleOptions,
      providers: [
        ...(moduleOptions?.providers || []),
        {
          provide: OPRA_KAFKA_MODULE_CONFIG,
          inject: moduleOptions.inject,
          useFactory: async (...args: any[]) => {
            const result = await moduleOptions.useFactory!(...args);
            result.logger = result.logger || new Logger(result.name);
            return result;
          },
        },
      ],
    });
  }

  protected static _getDynamicModule(
    moduleOptions:
      OpraKafkaModule.ModuleOptions | OpraKafkaModule.AsyncModuleOptions,
  ): DynamicModule {
    const token = moduleOptions.id || KafkaAdapter;
    const adapterProvider = {
      provide: token,
      inject: [
        MQControllerFactory,
        ModuleRef,
        OPRA_KAFKA_MODULE_CONFIG,
        ApiCatalog,
      ],
      useFactory: async (
        controllerFactory: MQControllerFactory,
        moduleRef: ModuleRef,
        config: OpraKafkaModule.ApiConfig,
        catalog: ApiCatalog,
      ) => {
        const controllers = controllerFactory
          .exploreControllers()
          .map(x => x.wrapper.instance);
        const document = await ApiDocumentFactory.createDocument({
          info: config.info,
          types: config.types,
          references: config.references,
          api: {
            name: config.name,
            description: config.description,
            transport: 'mq',
            platform: KafkaAdapter.PlatformName,
            controllers,
          },
        });

        const interceptors = moduleOptions.interceptors
          ? moduleOptions.interceptors.map(x => {
              if (isConstructor(x)) {
                return async (
                  ctx: KafkaContext,
                  next: KafkaAdapter.NextCallback,
                ) => {
                  const interceptor = moduleRef.get(x);
                  if (typeof interceptor.intercept === 'function')
                    return interceptor.intercept(ctx, next);
                };
              }
              return x;
            })
          : undefined;
        const adapter = new KafkaAdapter(document, { ...config, interceptors });
        if (config.publishSchema) addToApiCatalog(catalog, adapter);
        return adapter;
      },
    };
    return {
      global: moduleOptions.global,
      module: OpraKafkaCoreModule,
      controllers: moduleOptions.controllers,
      providers: [
        ...(moduleOptions?.providers || []),
        MQControllerFactory,
        adapterProvider,
        {
          provide: opraKafkaNestjsAdapterToken,
          useExisting: token,
        },
      ],
      imports: [OpraApiCatalogModule, ...(moduleOptions?.imports || [])],
      exports: [...(moduleOptions?.exports || []), adapterProvider],
    };
  }

  onModuleInit(): any {
    /** NestJS initialize controller instances on init stage.
     * So we should update instance properties */
    const mqApi = this.adapter.document.getMqApi();
    const controllers = Array.from(mqApi.controllers.values());
    for (const { wrapper } of this.controllerFactory
      .exploreControllers()
      .values()) {
      const ctor = wrapper.instance.constructor;
      const controller = controllers.find(x => x.ctor === ctor);
      if (controller) {
        controller.instance = wrapper.instance;
      }
    }
  }

  async onApplicationBootstrap() {
    await this.adapter.start();
  }

  async onApplicationShutdown() {
    await this.adapter.close(true);
  }
}
