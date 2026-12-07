import { omitUndefined } from '@jsopen/objects';
import { md5 } from 'super-fast-md5';
import type { Mutable, Type } from 'ts-gems';
import { cloneObject, ResponsiveMap } from '../helpers/index.js';
import type {
  TranslationBundle,
  TranslationStore,
} from '../i18n/translation-store.js';
import { OpraSchema } from '../schema/index.js';
import { DataTypeMap } from './common/data-type-map.js';
import { DocumentElement } from './common/document-element.js';
import type { TranslationCollector } from './common/translate-doc.js';
import {
  BUILTIN,
  kDataTypeMap,
  kTypeNSMap,
  NAMESPACE_PATTERN,
} from './constants.js';
import { DataType } from './data-type/data-type.js';
import type { EnumType } from './data-type/enum-type.js';
import { HttpApi } from './http/http-api.js';
import { MQApi } from './mq/mq-api.js';
import { WSApi } from './ws/ws-api.js';

/**
 * The root object of an OPRA API. It holds the data type registry, the
 * referenced documents and the API (HTTP, MQ or WebSocket).
 *
 * @remarks
 * Build it with {@link ApiDocumentFactory.createDocument}; do not call the
 * constructor directly.
 */
export class ApiDocument extends DocumentElement {
  protected [kTypeNSMap] = new WeakMap<DataType, string>();
  /**
   * The MD5 fingerprint of the exported schema (without translations).
   * `invalidate()` computes it again.
   */
  readonly id: string = '';
  /**
   * The URL the document was loaded from, if any.
   */
  url?: string;
  /**
   * General information about the API: title, version, description, terms
   * of service, contact and license.
   */
  info: OpraSchema.DocumentInfo = {};
  /**
   * Referenced documents, keyed by namespace. Their types are reached as
   * `namespace:TypeName`.
   */
  references = new ResponsiveMap<ApiDocument>();
  /**
   * The data types declared in this document, keyed by name.
   */
  types = new DataTypeMap();
  /**
   * The API of the document: an `HttpApi`, `MQApi` or `WSApi`, or
   * `undefined` when the document holds only types.
   */
  api?: HttpApi | MQApi | WSApi;
  /** Documentation texts per language, materialized while this document was
   *  built (see `ApiDocumentFactory`) so that `export()` can stay entirely
   *  synchronous. A referenced document carries its own — a node's texts are
   *  always looked up in the document that declares it, which is what keeps
   *  two documents from ever competing for the same key. */
  translations = new Map<string, TranslationBundle>();
  /** Where those bundles came from, kept rather than dropped after the build
   *  so that anything editing this document's prose writes back to the one
   *  place it is read from. Without it the only way to name that location is
   *  to repeat it beside the document, which is two facts that can disagree —
   *  and the one that disagrees silently is the write. `undefined` when the
   *  texts were handed over directly (`translations`) or there are none. */
  translationStore?: TranslationStore;
  /** The language `export()` falls back to when the requested one has no
   *  bundle of its own. */
  defaultLanguage = 'en';

  constructor() {
    super(null as any);
    this.node[kDataTypeMap] = this.types;
    this.node.findDataType = this._findDataType.bind(this);
  }

  /**
   * Returns the namespace of the referenced document a data type comes
   * from. Returns an empty string for built-in types, and `undefined` for
   * own types and types that are not found.
   *
   * @param nameOrCtor - A type name, a class, an enum object or array, or a
   *   `DataType` instance.
   */
  getDataTypeNs(
    nameOrCtor:
      | string
      | Type
      | Function
      | EnumType.EnumArray
      | EnumType.EnumObject
      | DataType,
  ): string | undefined {
    const dt =
      nameOrCtor instanceof DataType
        ? this._findDataType(nameOrCtor.name || '')
        : this._findDataType(nameOrCtor);
    if (dt) return this[kTypeNSMap].get(dt);
  }

  /**
   * Finds this document or a (possibly nested) referenced document by id.
   *
   * @param id - The document id.
   * @returns The document, or `undefined` if not found.
   */
  findDocument(id: string): ApiDocument | undefined {
    if (this.id === id) return this;
    for (const doc of this.references.values()) {
      if (doc.id === id) return doc;
      const d = doc.findDocument(id);
      if (d) return d;
    }
  }

  /**
   * The `api` if it is an `HttpApi`, otherwise `undefined`.
   */
  get httpApi(): HttpApi | undefined {
    if (this.api && this.api instanceof HttpApi) return this.api as HttpApi;
  }

  /**
   * The `api` if it is an `MQApi`, otherwise `undefined`.
   */
  get mqApi(): MQApi | undefined {
    if (this.api && this.api instanceof MQApi) return this.api as MQApi;
  }

  /**
   * The `api` if it is a `WSApi`, otherwise `undefined`.
   */
  get wsApi(): WSApi | undefined {
    if (this.api && this.api instanceof WSApi) return this.api as WSApi;
  }

  /**
   * Returns the `api` as an `HttpApi`.
   *
   * @throws `TypeError` if the document has no HTTP API.
   */
  getHttpApi(): HttpApi {
    if (!(this.api && this.api instanceof HttpApi)) {
      throw new TypeError('The document do not contains HttpApi instance');
    }
    return this.api as HttpApi;
  }

  /**
   * Returns the `api` as an `MQApi`.
   *
   * @throws `TypeError` if the document has no MQ API.
   */
  getMqApi(): MQApi {
    if (!(this.api && this.api instanceof MQApi)) {
      throw new TypeError('The document do not contains MQApi instance');
    }
    return this.api as MQApi;
  }

  /**
   * Returns the `api` as a `WSApi`.
   *
   * @throws `TypeError` if the document has no WebSocket API.
   */
  getWsApi(): WSApi {
    if (!(this.api && this.api instanceof WSApi)) {
      throw new TypeError('The document do not contains WSApi instance');
    }
    return this.api as WSApi;
  }

  /**
   * Returns the result of `export()` without options, so that
   * `JSON.stringify(document)` gives the schema object.
   */
  toJSON(): OpraSchema.ApiDocument {
    return this.export();
  }

  /**
   * Exports the document as a plain OPRA schema object. The result can be
   * serialized with `JSON.stringify()` and passed back to
   * {@link ApiDocumentFactory.createDocument}. Built-in references are left
   * out.
   *
   * @param options - Export options, such as a scope or a language.
   * @returns The schema object.
   *
   * @example
   * ```ts
   * const schema = document.export({ scope: 'public' });
   * const json = JSON.stringify(schema);
   * ```
   */
  export(options?: ApiDocument.ExportOptions): OpraSchema.ApiDocument {
    const out = omitUndefined<OpraSchema.ApiDocument>({
      spec: OpraSchema.SpecVersion,
      id: this.id,
      url: this.url,
      info: this.exportInfo(options),
    });
    if (this.references.size) {
      let i = 0;
      const references: Record<string, OpraSchema.DocumentReference> = {};
      for (const [ns, doc] of this.references.entries()) {
        if (doc[BUILTIN]) continue;
        references[ns] = {
          id: doc.id,
          url: doc.url,
          // A reference's texts come from its *own* bundle, never this
          // document's — same rule as every other node. And when keys are
          // being collected (see `extractTranslations`), the reference
          // contributes none of its own: its bundle is extracted from its
          // own document, and letting it write here would overwrite this
          // document's `info` with the reference's.
          info: doc.exportInfo(
            options?.collect ? { ...options, collect: undefined } : options,
          ),
        };
        i++;
      }
      if (i) out.references = references;
    }
    if (this.types.size) {
      out.types = {};
      for (const v of this.types.values()) {
        if (!v.inScope(options?.scope)) continue;
        out.types[v.name!] = v.toJSON(options);
      }
    }
    if (this.api) out.api = this.api.toJSON(options);
    return out;
  }

  /**
   * Picks which of this document's own bundles serves `lang`: exact match →
   * base language (`tr-TR` → `tr`) → `defaultLanguage` → the first language
   * available (sorted, so the same request never resolves differently
   * between runs). `undefined` when this document has no translations.
   */
  resolveLanguage(lang?: string): string | undefined {
    if (!this.translations.size) return undefined;
    if (lang) {
      const wanted = lang.toLowerCase();
      if (this.translations.has(wanted)) return wanted;
      const i = wanted.indexOf('-');
      const base = i > 0 ? wanted.substring(0, i) : undefined;
      if (base && this.translations.has(base)) return base;
    }
    const fallback = this.defaultLanguage.toLowerCase();
    if (this.translations.has(fallback)) return fallback;
    return Array.from(this.translations.keys()).sort()[0];
  }

  /**
   * Returns the translation bundle that serves `lang` (see
   * `resolveLanguage()`), or `undefined` when there is none.
   *
   * @param lang - The requested language.
   */
  getTranslations(lang?: string): TranslationBundle | undefined {
    const resolved = this.resolveLanguage(lang);
    return resolved ? this.translations.get(resolved) : undefined;
  }

  /**
   * `info`'s own texts, translated when a language was asked for. Kept
   * separate from `export()` because a reference document's `info` is
   * emitted from *its* bundle, not the importing document's.
   */
  exportInfo(options?: ApiDocument.ExportOptions): OpraSchema.DocumentInfo {
    const out = cloneObject(this.info, true);
    if (options?.collect) {
      const values: Record<string, string> = {};
      for (const k of ['title', 'description', 'termsOfService'] as const) {
        values[k] = typeof out[k] === 'string' ? (out[k] as string) : '';
      }
      const node = (options.collect.bundle.info ||= {}) as Record<string, any>;
      Object.assign(node, values);
      // A license's *text* is prose too (and long enough that leaving it in
      // the source is exactly the clutter this exists to remove). Its
      // `name`/`url` are identifiers and stay where they are.
      if (typeof out.license?.content === 'string' || out.license) {
        node.license = {
          ...(typeof node.license === 'object' ? node.license : {}),
          content: out.license?.content ?? '',
        };
      }
    }
    if (!options?.lang) return out;
    const bundle = this.getTranslations(options.lang);
    const texts = bundle?.info;
    if (!texts || typeof texts === 'string') return out;
    for (const k of ['title', 'description', 'termsOfService'] as const) {
      const v = texts[k];
      if (typeof v === 'string') out[k] = v;
    }
    const license = texts.license;
    if (out.license && license && typeof license === 'object') {
      const content = license.content;
      if (typeof content === 'string' && content) out.license.content = content;
    }
    return out;
  }

  /**
   * Computes `id` again from the exported schema. Call it after changing the
   * document.
   */
  invalidate(): void {
    /* Generate id. Deliberately translation-free: `export()` only resolves
     * texts when a `lang` is given, so the id stays a function of the
     * document's *structure* — editing a translation file must not change
     * the document's identity (and with it every cache key and reference
     * id that derives from it). */
    const x = this.export({});
    delete (x as any).id;
    (this as Mutable<ApiDocument>).id = md5(JSON.stringify(x));
    /* Clear [kTypeNSMap] */
    this[kTypeNSMap] = new WeakMap<DataType, string>();
  }

  protected _findDataType(
    nameOrCtor:
      string | Type | Function | EnumType.EnumArray | EnumType.EnumObject,
    scope?: string,
    visitedRefs?: WeakMap<ApiDocument, boolean>,
  ): DataType | undefined {
    let result = this.types.get(nameOrCtor);
    if (result && result.inScope(scope)) return result;
    if (!this.references.size) return;
    // Lookup for references
    if (typeof nameOrCtor === 'string') {
      // If given string has namespace pattern (ns:type_name)
      const m = NAMESPACE_PATTERN.exec(nameOrCtor);
      if (m) {
        const ns = m[1];
        if (ns) {
          const ref = this.references.get(ns);
          if (!ref) return;
          visitedRefs = visitedRefs || new WeakMap<ApiDocument, boolean>();
          visitedRefs.set(this, true);
          visitedRefs.set(ref, true);
          return ref._findDataType(m[2], scope, visitedRefs);
        }
        nameOrCtor = m[2];
      }
    }

    // if not found, search in references (from last to first)
    visitedRefs = visitedRefs || new WeakMap<ApiDocument, boolean>();
    visitedRefs.set(this, true);
    const references = Array.from(this.references.keys()).reverse();
    /* First step, lookup for own types */
    for (const refNs of references) {
      const ref = this.references.get(refNs);
      result = ref?.types.get(nameOrCtor);
      if (result) {
        this[kTypeNSMap].set(result, ref?.[BUILTIN] ? '' : refNs);
        return result;
      }
    }
    /* If not found lookup for child references */
    for (const refNs of references) {
      const ref = this.references.get(refNs);
      visitedRefs.set(ref!, true);
      result = ref!._findDataType(nameOrCtor, scope, visitedRefs);
      if (result) {
        this[kTypeNSMap].set(result, ref?.[BUILTIN] ? '' : refNs);
        return result;
      }
    }
  }
}

/**
 * Types used by {@link ApiDocument}.
 */
export namespace ApiDocument {
  /**
   * Options for {@link ApiDocument.export} and the `toJSON()` methods of
   * document elements.
   */
  export interface ExportOptions {
    /**
     * Limits the exported types, fields and other elements to those
     * available in this scope. An element without a `scopePattern` is always
     * exported. An element with a `scopePattern` is exported only when the
     * scope matches it, so it is left out when `scope` is omitted; `'*'`
     * exports everything.
     */
    scope?: string;
    /** Language to resolve documentation texts in (see
     *  `TranslationStore`). When omitted, nothing is looked up at all and
     *  the texts written in the source itself are exported as they are —
     *  this is what keeps the document's own id independent of any
     *  translation (see `invalidate()`). */
    lang?: string;
    /** Set by `extractTranslations()` to harvest the keys this export would
     *  look up, rather than to render a schema. */
    collect?: TranslationCollector;
  }
}
