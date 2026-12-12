import { Global, Module } from '@nestjs/common';
import { ApiCatalog } from '@opra/core';

/**
 * Provides the one {@link ApiCatalog} of a NestJS application, under the `ApiCatalog` class.
 *
 * @remarks
 * The Opra modules import it. `OpraHttpModule` adds its API and publishes the catalog at
 * `GET $apis` and `GET $schema/{name}`; `OpraKafkaModule`, `OpraRabbitmqModule` and
 * `OpraSocketioModule` add their APIs when their `publishSchema` option is on. Inject
 * `ApiCatalog` to add a document of your own.
 */
@Global()
@Module({
  providers: [{ provide: ApiCatalog, useFactory: () => new ApiCatalog() }],
  exports: [ApiCatalog],
})
export class OpraApiCatalogModule {}
