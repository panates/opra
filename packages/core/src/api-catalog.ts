import type { ApiDocument, OpraSchema } from '@opra/common';

/**
 * The APIs a server publishes the schemas of, by name.
 *
 * @remarks
 * One catalog lists every API of a server, whatever its transport: an HTTP API, a Kafka or
 * RabbitMQ API, a Socket.IO API. An HTTP server hands it out (`GET $apis` for the list,
 * `GET $schema/{name}` for a schema; see `@opra/http`), so a client generator can read the
 * schema of an API that has no HTTP endpoint of its own.
 *
 * The catalog has no transport code. Only what is registered is published.
 *
 * @example
 * ```ts
 * const catalog = new ApiCatalog();
 * catalog.register(kafkaAdapter.document, { scope: kafkaAdapter.scope });
 * new ExpressAdapter(app, httpDocument, { catalog });
 * ```
 */
export class ApiCatalog {
  protected _entries = new Map<string, ApiCatalog.Entry>();
  protected _cache = new WeakMap<ApiDocument, Map<string, string>>();

  /**
   * Adds the API of a document.
   *
   * @param document - The document. It must have an API.
   * @param options - The name to publish it under and the scope to export it in.
   * @throws `TypeError` when the document has no API, or an API of that name is registered.
   */
  register(document: ApiDocument, options?: ApiCatalog.RegisterOptions): void {
    const api = document.api;
    if (!api) throw new TypeError('The document has no API to publish');
    const name = options?.name ?? api.name;
    if (!name) throw new TypeError('An API needs a name to be published');
    const existing = this._entries.get(name);
    if (existing) {
      if (existing.document === document) return;
      throw new TypeError(`An API named "${name}" is already published`);
    }
    this._entries.set(name, { name, document, scope: options?.scope });
  }

  /**
   * Removes an API.
   *
   * @param name - The name the API was published under.
   * @returns Whether there was an API of that name.
   */
  unregister(name: string): boolean {
    return this._entries.delete(name);
  }

  /**
   * Returns the entry of an API.
   *
   * @param name - The name the API was published under.
   */
  get(name: string): ApiCatalog.Entry | undefined {
    return this._entries.get(name);
  }

  /** The number of APIs. */
  get size(): number {
    return this._entries.size;
  }

  /**
   * Lists the APIs in the order they were registered.
   *
   * @param lang - The language of the titles and descriptions; without it each document's own
   *   default language.
   */
  list(lang?: string): ApiCatalog.ApiInfo[] {
    return Array.from(this._entries.values()).map(entry => {
      const { document } = entry;
      const api = document.api!;
      const info = document.exportInfo({
        lang: document.resolveLanguage(lang),
      });
      const item: ApiCatalog.ApiInfo = {
        name: entry.name,
        transport: api.transport,
      };
      const platform = (api as any).platform;
      if (platform) item.platform = platform;
      if (info.title) item.title = info.title;
      if (info.version) item.version = info.version;
      if (info.description) item.description = info.description;
      return item;
    });
  }

  /**
   * Exports the schema of an API as JSON text, in the scope it was registered with. The text is
   * cached for each document and language.
   *
   * @param name - The name the API was published under.
   * @param options - `id` selects a document the API's document references, and `lang` the
   *   language of the documentation texts; without it the document's own default language.
   * @returns The JSON text, or `undefined` when there is no API of that name.
   * @throws `RangeError` when `id` names no referenced document.
   */
  exportSchema(
    name: string,
    options?: { id?: string; lang?: string },
  ): string | undefined {
    const entry = this._entries.get(name);
    if (!entry) return;
    const doc = options?.id
      ? entry.document.findDocument(options.id)
      : entry.document;
    if (!doc) {
      throw new RangeError(
        `Document with given id [${options!.id}] does not exists`,
      );
    }
    const lang = doc.resolveLanguage(options?.lang);
    const key = (entry.scope ?? '') + '\n' + (lang ?? '');
    let cache = this._cache.get(doc);
    if (!cache) {
      cache = new Map();
      this._cache.set(doc, cache);
    }
    let text = cache.get(key);
    if (text === undefined) {
      text = JSON.stringify(doc.export({ scope: entry.scope, lang }));
      cache.set(key, text);
    }
    return text;
  }
}

/**
 * Types used by {@link ApiCatalog}.
 */
export namespace ApiCatalog {
  /** Options of {@link ApiCatalog.register}. */
  export interface RegisterOptions {
    /** The name to publish the API under. Defaults to the name of the API. */
    name?: string;
    /** The scope to export the schema in, as the adapter of the API uses it. */
    scope?: string;
  }

  /** A registered API. */
  export interface Entry {
    name: string;
    document: ApiDocument;
    scope?: string;
  }

  /** An item of the API list. */
  export interface ApiInfo {
    /** The name the API is published under. */
    name: string;
    /** `'http'`, `'mq'` or `'ws'`. */
    transport: OpraSchema.Transport;
    /** The platform of an MQ or WS API, such as `'kafka'`. */
    platform?: string;
    title?: string;
    version?: string;
    description?: string;
  }
}
