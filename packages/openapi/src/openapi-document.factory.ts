import { omitUndefined } from '@jsopen/objects';
import type { ApiDocument, HttpApi } from '@opra/common';
import { OpenApiGenerateContext } from './context.js';
import { mapDataTypeRef } from './mappers/data-type.mapper.js';
import {
  makeOperationIdsUnique,
  mapHttpControllers,
} from './mappers/http-controller.mapper.js';
import type { OpenApi } from './types/openapi.types.js';

/**
 * Generates OpenAPI 3.0 or 3.1 documents from an OPRA HTTP `ApiDocument`.
 */
export namespace OpenApiDocumentFactory {
  /**
   * Options for `generate` and `generateWithWarnings`.
   */
  export interface Options {
    /** Target OpenAPI version. `'3.0'` produces `openapi: '3.0.3'` and
     *  `'3.1'` produces `openapi: '3.1.0'`. Defaults to `'3.0'`. */
    version?: '3.0' | '3.1';
    /** Only include types/fields/parameters visible in this scope. */
    scope?: string;
    /** Language to resolve documentation texts in, with the same rules as
     *  `ApiDocument#export({ lang })`. The texts written in the source are
     *  used when omitted. */
    lang?: string;
  }

  /**
   * The result of `generateWithWarnings`.
   */
  export interface GenerateResult {
    /** The generated OpenAPI document. */
    document: OpenApi.Document;
    /** OPRA constructs with no exact OpenAPI equivalent that were mapped
     * on a best-effort basis (or skipped). A warning is added for:
     *
     * - an operation whose HTTP method OpenAPI does not support, such as
     *   `QUERY` or `SEARCH`. The operation is skipped.
     * - two operations that resolve to the same `METHOD /path`. The later
     *   one overwrites the earlier one.
     * - a parameter or multipart field whose name is a pattern. It is
     *   skipped.
     * - an array parameter with a separator other than a comma. The comma
     *   style is used.
     * - the `any` and `null` simple types under OpenAPI 3.0.
     * - an unknown `DataType` kind. It is mapped to an empty schema `{}`. */
    warnings: string[];
  }
}

export namespace OpenApiDocumentFactory {
  /**
   * Generates an OpenAPI 3.0 or 3.1 document from an Opra `ApiDocument`.
   * The `ApiDocument`'s `api.transport` must be `'http'` — OPRA's MQ/WS
   * transports have no OpenAPI equivalent.
   *
   * The `operationId` of an operation is its name. When several operations
   * have the same name, each of them gets the names of its controllers in
   * front instead, such as `Customers_get`, since the ids must be unique.
   *
   * @param document - The OPRA API document. Its API must be an HTTP API.
   * @param options - Generation options.
   * @returns The OpenAPI document.
   * @throws `TypeError` if the document has no API or its transport is not
   *   `'http'`.
   *
   * @example
   * ```ts
   * import { OpenApiDocumentFactory } from '@opra/openapi';
   *
   * const doc = OpenApiDocumentFactory.generate(apiDocument, { version: '3.1' });
   * console.log(JSON.stringify(doc, null, 2));
   * ```
   */
  export function generate(
    document: ApiDocument,
    options?: OpenApiDocumentFactory.Options,
  ): OpenApi.Document {
    return generateWithWarnings(document, options).document;
  }

  /**
   * Same as {@link generate}, but also returns the list of best-effort/
   * skipped-construct warnings collected while generating. See
   * `GenerateResult.warnings` for what adds a warning.
   *
   * @param document - The OPRA API document. Its API must be an HTTP API.
   * @param options - Generation options.
   * @returns The OpenAPI document and the warnings.
   * @throws `TypeError` if the document has no API or its transport is not
   *   `'http'`.
   *
   * @example
   * ```ts
   * const { document, warnings } =
   *   OpenApiDocumentFactory.generateWithWarnings(apiDocument);
   * for (const w of warnings) console.warn(w);
   * ```
   */
  export function generateWithWarnings(
    document: ApiDocument,
    options?: OpenApiDocumentFactory.Options,
  ): OpenApiDocumentFactory.GenerateResult {
    if (!document.api || document.api.transport !== 'http') {
      throw new TypeError(
        'OpenApiDocumentFactory.generate() requires an ApiDocument whose ' +
          `api.transport is "http" (got "${document.api?.transport}")`,
      );
    }
    const api = document.api as HttpApi;
    const ctx = new OpenApiGenerateContext(options);

    const paths: Record<string, OpenApi.PathItemObject> = {};
    const qualifiedIds = new Map<OpenApi.OperationObject, string>();
    mapHttpControllers(api.controllers.values(), ctx, paths, qualifiedIds);
    makeOperationIdsUnique(paths, qualifiedIds);

    // Every named type registered on the document becomes a
    // `components.schemas` entry, even one no HTTP operation happens to
    // reference — not just types incidentally reached while walking paths.
    for (const dataType of document.types.values()) {
      if (!dataType.inScope(ctx.scope)) continue;
      mapDataTypeRef(dataType, ctx);
    }

    const info = document.exportInfo({ lang: ctx.lang });
    const out: OpenApi.Document = {
      openapi: ctx.version === '3.1' ? '3.1.0' : '3.0.3',
      info: omitUndefined({
        title: info.title || api.name || 'API',
        version: info.version || '1.0.0',
        description: info.description,
        termsOfService: info.termsOfService,
        contact: info.contact?.[0]
          ? omitUndefined({ ...info.contact[0] })
          : undefined,
        license: info.license
          ? omitUndefined({ name: info.license.name, url: info.license.url })
          : undefined,
      }),
      paths,
    };
    if (api.servers?.length) {
      out.servers = api.servers.map((s, i) =>
        omitUndefined({
          url: s.url,
          description: ctx.translate(
            api,
            { description: s.description },
            ['description'],
            ['servers', s.docKey || s.url || String(i)],
          ).description,
        }),
      );
    } else if (api.url) out.servers = [{ url: api.url }];
    if (api.sections?.length) {
      out.tags = api.sections.map(g => {
        const texts = ctx.translate(
          api,
          { title: g.title, description: g.description },
          ['title', 'description'],
          ['sections', g.docKey || g.name],
        );
        return omitUndefined({
          name: g.name,
          'x-displayName': texts.title || undefined,
          description: texts.description,
        });
      });
    }
    if (Object.keys(ctx.schemas).length)
      out.components = { schemas: ctx.schemas };

    return { document: out, warnings: ctx.warnings };
  }
}
