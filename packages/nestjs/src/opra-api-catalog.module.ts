import { Global, Module } from '@nestjs/common';
import type { ApiDocument } from '@opra/common';
import { ApiCatalog, type ILogger } from '@opra/core';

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

/**
 * Adds the API of an Opra module to the application's catalog. When the catalog already holds
 * another API of the same name, it logs a warning and leaves the catalog as it is, so the
 * application still starts whichever module comes first: the catalog lists the first one.
 *
 * @param catalog - The application's catalog.
 * @param adapter - The document and scope of the module, and the logger to warn with.
 * @returns Whether the API is in the catalog.
 */
export function addToApiCatalog(
  catalog: ApiCatalog,
  adapter: { document: ApiDocument; scope?: string; logger?: ILogger },
): boolean {
  const name = adapter.document.api?.name;
  const existing = name ? catalog.get(name) : undefined;
  if (existing && existing.document !== adapter.document) {
    adapter.logger?.warn?.(
      `An API named "${name}" is already in the API catalog; ` +
        `$apis lists that one, and the schema of this module is not published there`,
    );
    return false;
  }
  catalog.register(adapter.document, { scope: adapter.scope });
  return true;
}
