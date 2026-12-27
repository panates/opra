import type { ApiDocument } from '@opra/common';
import { renderApiUiHtml } from './html-template.js';
import { ApiUiSchemaBuilder } from './schema-builder.js';
import {
  type ApiUiStaticFile,
  type ApiUiStaticOptions,
  renderStaticFiles,
} from './static-files.js';
import type { ApiUiOptions } from './types.js';

/**
 * Renders the interactive API reference page from an OPRA `ApiDocument`.
 *
 * Use `ApiUiFactory.render` when you serve the HTML yourself, and
 * `ApiUiFactory.renderStatic` to publish the reference as static files. To
 * mount the page on a server, use `expressApiUi` or `fastifyApiUi`.
 */
export namespace ApiUiFactory {
  /**
   * Renders a self-contained HTML page presenting an interactive reference
   * for the given `ApiDocument`, built directly on Opra's own native schema
   * — there is no OpenAPI conversion involved.
   *
   * Every document reachable from `document.references` (already fully
   * constructed `ApiDocument` instances — `ApiDocumentFactory` resolves them
   * eagerly, before this function ever sees the root document) is flattened
   * and embedded alongside the root document, so the document switcher in
   * the page can move between them with no further network round-trip.
   *
   * @param document - The API document to render.
   * @param options - Rendering options. The page title defaults to
   *   `document.info.title`.
   * @returns A complete, self-contained HTML string.
   *
   * @example
   * ```ts
   * import { ApiUiFactory } from '@opra/api-ui';
   *
   * const html = ApiUiFactory.render(apiDocument, {
   *   pageTitle: 'My API Reference',
   *   theme: 'dark',
   * });
   *
   * res.setHeader('Content-Type', 'text/html');
   * res.end(html);
   * ```
   */
  export function render(
    document: ApiDocument,
    options?: ApiUiOptions,
  ): string {
    const root = ApiUiSchemaBuilder.build(document, {
      scope: options?.scope,
      lang: options?.lang,
      authoring: !!options?.authoring,
    });
    const refs: Record<string, object> = {};
    // `ResponsiveMap.entries()` yields its case-*normalized* internal key,
    // not the namespace as registered — `.keys()` preserves the original
    // casing, and (being backed by the same insertion-ordered store) lines
    // up positionally with `.values()`.
    const namespaces = Array.from(document.references.keys());
    const refDocuments = Array.from(document.references.values());
    namespaces.forEach((ns, i) => {
      if (ns === 'opra') return; // the framework's own builtin reference
      // A reference is stamped for authoring like the root is. It brings its
      // own translation store, and an edit to one of its texts is written
      // through that store rather than into the root's bundle — which is
      // what `_docOwner` on every node is for. Whether the affordance is
      // actually offered is then a question about that document's store
      // (`authoring.documents`), not about which tree the node is in.
      refs[ns] = ApiUiSchemaBuilder.build(refDocuments[i], {
        scope: options?.scope,
        lang: options?.lang,
        authoring: !!options?.authoring,
      });
    });
    return renderApiUiHtml(
      { root, refs },
      {
        pageTitle: document.info.title,
        ...options,
      },
    );
  }

  /**
   * Makes every file of a static API reference site: the page in each
   * language, and beside it the files its "Export" menu asks for (the OPRA
   * schema, the OpenAPI document and the TypeScript client generator). No
   * server is needed; write the files to a directory and publish it.
   *
   * With more than one language, each one gets a directory named after it
   * (`en/index.html`, `tr/index.html`), and the language selector moves
   * between them. With `scopes`, each scope gets a directory below that.
   * Nothing is written at the root then; redirect it to the language you
   * prefer. The pages link to each other with relative addresses, so the
   * site can be published under any path. The web server has to serve
   * `index.html` for a directory.
   *
   * @param document - The API document to render.
   * @param options - Rendering options. `languages` selects the languages to
   *   make, and `languageUrls` replaces the address of a language's page when
   *   you publish it somewhere else.
   * @returns The files, with paths relative to the root of the site.
   * @throws `Error` if the document has an HTTP API and one of the packages
   *   that make the export files (`@opra/openapi`, `@opra/cli`, `esbuild`) is
   *   not installed.
   *
   * @example
   * ```ts
   * import fs from 'node:fs/promises';
   * import path from 'node:path';
   * import { ApiUiFactory } from '@opra/api-ui';
   *
   * const files = await ApiUiFactory.renderStatic(apiDocument, {
   *   languages: ['en', 'tr'],
   *   defaultGroupBy: 'sections',
   * });
   * for (const file of files) {
   *   const target = path.join('dist/reference', file.path);
   *   await fs.mkdir(path.dirname(target), { recursive: true });
   *   await fs.writeFile(target, file.contents);
   * }
   * ```
   */
  export async function renderStatic(
    document: ApiDocument,
    options?: ApiUiStaticOptions,
  ): Promise<ApiUiStaticFile[]> {
    return renderStaticFiles(document, options || {}, render);
  }
}
