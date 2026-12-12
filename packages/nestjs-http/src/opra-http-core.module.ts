import { isConstructor } from '@jsopen/objects';
import {
  type DynamicModule,
  Global,
  Inject,
  Logger,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  type OnModuleDestroy,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost, ModuleRef } from '@nestjs/core';
import { ApiDocumentFactory } from '@opra/common';
import { ApiCatalog } from '@opra/core';
import { HttpAdapter, HttpContext } from '@opra/http';
import { OpraApiCatalogModule } from '@opra/nestjs';
import { asMutable } from 'ts-gems';
import { OPRA_HTTP_ADAPTER, OPRA_HTTP_API_CONFIG } from './constants.js';
import { OpraExceptionFilter } from './opra-exception-filter.js';
import type { OpraHttpModule } from './opra-http.module.js';
import { OpraHttpNestjsAdapter } from './opra-http-nestjs-adapter.js';
import { OpraMiddleware } from './opra-middleware.js';

@Module({})
@Global()
export class OpraHttpCoreModule implements OnModuleDestroy, NestModule {
  /**
   * This module's own adapter. Injected through the module-local
   * {@link OPRA_HTTP_ADAPTER} token rather than by class: with several
   * modules the class token resolves to whichever one happened to keep
   * the default, so `onModuleDestroy` would close that adapter once per
   * module and never close the others at all.
   */
  constructor(
    @Inject(OPRA_HTTP_ADAPTER) protected opraAdapter: OpraHttpNestjsAdapter,
  ) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(OpraMiddleware).forRoutes({
      path: '*',
      method: RequestMethod.ALL,
    });
  }

  static forRoot(moduleOptions: OpraHttpModule.ModuleOptions): DynamicModule {
    return this._getDynamicModule({
      ...moduleOptions,
      providers: [
        ...(moduleOptions?.providers || []),
        {
          provide: OPRA_HTTP_API_CONFIG,
          useValue: { ...moduleOptions },
        },
      ],
    });
  }

  static forRootAsync(
    moduleOptions: OpraHttpModule.AsyncModuleOptions,
  ): DynamicModule {
    if (!moduleOptions.useFactory)
      throw new Error('Invalid configuration. Must provide "useFactory"');
    return this._getDynamicModule({
      ...moduleOptions,
      providers: [
        ...(moduleOptions?.providers || []),
        {
          provide: OPRA_HTTP_API_CONFIG,
          inject: moduleOptions.inject,
          useFactory: moduleOptions.useFactory,
        },
      ],
    });
  }

  protected static _getDynamicModule(
    moduleOptions:
      OpraHttpModule.ModuleOptions | OpraHttpModule.AsyncModuleOptions,
  ): DynamicModule {
    const token = moduleOptions?.token || OpraHttpNestjsAdapter;
    const opraNestAdapter = new OpraHttpNestjsAdapter({
      ...moduleOptions,
      interceptors: undefined,
    });

    const adapterProvider = {
      provide: token,
      inject: [ModuleRef, HttpAdapterHost, OPRA_HTTP_API_CONFIG, ApiCatalog],
      useFactory: async (
        moduleRef: ModuleRef,
        httpAdapterHost: HttpAdapterHost,
        apiConfig: OpraHttpModule.ApiConfig,
        catalog: ApiCatalog,
      ) => {
        // `HttpAdapter.scope` is a required `string` (defaulted to "api"
        // in its own constructor) — only override that default when the
        // module was actually configured with one of its own.
        if (apiConfig.scope !== undefined)
          opraNestAdapter.scope = apiConfig.scope;
        // forRootAsync gives the logger in the factory result
        opraNestAdapter.logger =
          opraNestAdapter.logger ||
          apiConfig.logger ||
          new Logger(apiConfig.name);
        (opraNestAdapter as any)._document =
          await ApiDocumentFactory.createDocument({
            ...apiConfig,
            api: {
              transport: 'http',
              name: apiConfig.name,
              description: apiConfig.description,
              sections: apiConfig.sections,
              servers: apiConfig.servers,
              controllers: moduleOptions.controllers as any,
            },
          });
        /* The application's catalog: every Opra module adds its API to it, and this adapter
         * publishes it at $apis and $schema/{name} */
        asMutable(opraNestAdapter).catalog = catalog;
        if (opraNestAdapter.schema) {
          const { document } = opraNestAdapter;
          const name = document.api!.name;
          const existing = catalog.get(name);
          /* Two modules may share an API name (v1 and v2 of one API): the first one is listed,
           * and each still serves its own $schema */
          if (existing && existing.document !== document) {
            opraNestAdapter.logger?.warn?.(
              `An API named "${name}" is already in the API catalog; ` +
                `$apis lists that one, and this module's schema is served at $schema only`,
            );
          } else {
            catalog.register(document, { scope: opraNestAdapter.scope });
          }
        }
        if (moduleOptions.interceptors) {
          opraNestAdapter.interceptors = moduleOptions.interceptors.map(x => {
            if (isConstructor(x)) {
              return async (
                ctx: HttpContext,
                next: HttpAdapter.NextCallback,
              ) => {
                const interceptor = moduleRef.get(x);
                if (typeof interceptor.intercept === 'function')
                  return interceptor.intercept(ctx, next);
              };
            }
            return x;
          });
        }
        opraNestAdapter.setHttpHandler((req, res) => {
          const httpInstance = httpAdapterHost.httpAdapter?.getInstance();
          if (httpInstance) httpInstance(req, res);
        });
        return opraNestAdapter;
      },
    };

    return {
      global: moduleOptions.global,
      module: OpraHttpCoreModule,
      controllers: opraNestAdapter.nestControllers,
      providers: [
        ...(moduleOptions?.providers || []),
        adapterProvider,
        /* Module-local alias for this module's adapter, whatever token
         * it was configured with. Everything inside the module asks for
         * the adapter through this and gets its own. */
        {
          provide: OPRA_HTTP_ADAPTER,
          useExisting: token,
        },
        /* Declared here, rather than left to be instantiated implicitly,
         * so the middleware is built by *this* module's injector and
         * resolves this module's adapter. */
        OpraMiddleware,
        {
          provide: APP_FILTER,
          useClass: OpraExceptionFilter,
        },
      ],
      imports: [OpraApiCatalogModule, ...(moduleOptions?.imports || [])],
      exports: [...(moduleOptions?.exports || []), adapterProvider],
    };
  }

  async onModuleDestroy() {
    await this.opraAdapter.close();
  }
}
