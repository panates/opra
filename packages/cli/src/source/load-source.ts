import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { type ApiDocument, ApiDocumentFactory } from '@opra/common';
import { loadDocument } from '../docs-extractor/load-document.js';
import { exportSchema } from '../ts-generator/utils/export-schema.js';

/**
 * Where a document is read from.
 *
 * - `url`: a running service's `$schema` endpoint.
 * - `file`: a schema JSON file, as `oprimp schema:export` writes it.
 * - `module`: a local module exporting an `ApiDocument`.
 */
export type DocumentSourceKind = 'url' | 'file' | 'module';

export interface LoadSourceOptions {
  /**
   * Language of the documentation texts. For a URL and a module; a schema file has the texts of
   * the language it was exported in.
   */
  lang?: string;
  /**
   * Scope to read the document in. For a module only: a service exports its schema for its own
   * scope, and a schema file holds the scope it was exported for (a schema keeps no scope
   * patterns, so it can not be narrowed again).
   */
  scope?: string;
  /** The directory relative paths are resolved against. Defaults to `process.cwd()`. */
  cwd?: string;
  /**
   * For a URL only: the name of an API the service publishes at `$schema/{api}` (see `$apis`),
   * such as the Kafka API of the same server. The service's own `$schema` when omitted.
   */
  api?: string;
}

/**
 * Tells the kind of a document source: a URL starts with `http://` or `https://`, a schema file
 * ends with `.json`, anything else is a module (`./api-document.ts#CustomerApiDocument`).
 *
 * @param source - The source.
 */
export function getSourceKind(source: string): DocumentSourceKind {
  if (/^https?:\/\//i.test(source)) return 'url';
  if (/\.json$/i.test(source)) return 'file';
  return 'module';
}

/**
 * Reads a document from a service URL, a schema file or a module.
 *
 * @remarks
 * A document from a module is exported to its schema and read back, so every source gives the
 * document a service would give: nothing that exists only in the live objects (enum objects,
 * classes) reaches the generator. `scope` applies to a module only, `lang` to a URL and a
 * module, and `api` to a URL only.
 *
 * @param source - The source, see {@link getSourceKind}.
 * @param options - Options.
 * @returns The document and the kind of its source.
 * @throws `Error` when the source can not be read; the message names the source.
 */
export async function loadSource(
  source: string,
  options?: LoadSourceOptions,
): Promise<{ document: ApiDocument; kind: DocumentSourceKind }> {
  const kind = getSourceKind(source);
  if (kind === 'url') {
    const { OpraHttpClient } = await import('@opra/client');
    const document = await new OpraHttpClient(source).fetchDocument({
      lang: options?.lang,
      api: options?.api,
    });
    return { document, kind };
  }

  const cwd = options?.cwd || process.cwd();
  let document: ApiDocument;
  if (kind === 'file') {
    const filename = path.resolve(cwd, source);
    let schema: any;
    try {
      schema = JSON.parse(await fs.readFile(filename, 'utf-8'));
    } catch (e: any) {
      throw new Error(
        `Could not read the schema file "${source}": ${e.message}`,
        { cause: e },
      );
    }
    document = await ApiDocumentFactory.createDocument(schema).catch(e => {
      throw new Error(`"${source}" is not a valid OPRA schema: ${e.message}`, {
        cause: e,
      });
    });
    return { document, kind };
  }

  const modulePath = path.isAbsolute(source)
    ? source
    : path.resolve(cwd, source);
  document = await loadDocument(modulePath, { anyCopy: true });
  const schema = exportSchema(document, {
    scope: options?.scope,
    lang: options?.lang,
  });
  document = await ApiDocumentFactory.createDocument(
    JSON.parse(JSON.stringify(schema)),
  );
  return { document, kind };
}
