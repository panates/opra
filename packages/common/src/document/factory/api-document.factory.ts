import { updateErrorMessage } from '@jsopen/objects';
import type { PartialSome, StrictOmit, ThunkAsync } from 'ts-gems';
import { resolveThunk } from '../../helpers/index.js';
import type {
  TranslationBundle,
  TranslationStore,
} from '../../i18n/translation-store.js';
import { OpraSchema } from '../../schema/index.js';
import { ApiDocument } from '../api-document.js';
import { DocumentInitContext } from '../common/document-init-context.js';
import { OpraDocumentError } from '../common/opra-document-error.js';
import { BUILTIN, CLASS_NAME_PATTERN, kCtorMap } from '../constants.js';
import * as extendedTypes from '../data-type/extended-types/index.js';
import * as primitiveTypes from '../data-type/primitive-types/index.js';
import { DataTypeFactory } from './data-type.factory.js';
import { HttpApiFactory } from './http-api.factory.js';
import { MQApiFactory } from './mq-api.factory.js';
import { WSApiFactory } from './ws-api.factory.js';

const OPRA_SPEC_URL = 'https://oprajs.com/spec/v' + OpraSchema.SpecVersion;

/**
 * Types used by {@link ApiDocumentFactory}.
 */
export namespace ApiDocumentFactory {
  /**
   * The init object {@link ApiDocumentFactory.createDocument} builds a
   * document from.
   *
   * @remarks
   * `spec` is optional and defaults to the current OPRA spec version. `url`
   * is set automatically when the document is loaded from a URL. `info`
   * holds the title, version, description, contact and license of the API.
   */
  export interface InitArguments extends PartialSome<
    StrictOmit<OpraSchema.ApiDocument, 'id' | 'references' | 'types' | 'api'>,
    'spec'
  > {
    /**
     * Other documents this document refers to, keyed by namespace. Types of
     * a referenced document are reached as `namespace:TypeName`. The key
     * must be a valid identifier (it starts with a letter), otherwise an
     * error is reported.
     */
    references?: Record<string, ReferenceThunk>;
    /**
     * The data types of this document. Either an array of sources (decorated
     * classes, enum objects or arrays from `EnumType()`, or async thunks
     * returning one of them), or a record of `OpraSchema.DataType` objects
     * keyed by type name.
     */
    types?: DataTypeInitSources;
    /**
     * Documentation texts per language, either inline or through a store
     * that loads them (a directory of JSON files, a remote source). Every
     * language the store lists is materialized here, while this document
     * is being built, so that `export()` can stay synchronous.
     */
    translations?: Record<string, TranslationBundle>;
    /**
     * A store that loads translation bundles. Every language it lists is
     * loaded while the document is built, and the store is kept on the
     * document.
     */
    translationStore?: TranslationStore;
    /**
     * The language `export()` falls back to.
     *
     * @defaultValue `'en'`
     */
    defaultLanguage?: string;
    /**
     * The API of the document. Its `transport` (`'http'`, `'mq'` or `'ws'`)
     * selects which kind of API is created: `HttpApi`, `MQApi` or `WSApi`.
     */
    api?:
      | StrictOmit<HttpApiFactory.InitArguments, 'owner'>
      | StrictOmit<MQApiFactory.InitArguments, 'owner'>
      | StrictOmit<WSApiFactory.InitArguments, 'owner'>;
  }

  /**
   * A value a reference can be built from: a URL string (the schema is
   * fetched with `GET`), a plain `OpraSchema.ApiDocument` object, an
   * {@link ApiDocumentFactory.InitArguments} object or an existing
   * {@link ApiDocument}.
   */
  export type ReferenceSource =
    string | OpraSchema.ApiDocument | InitArguments | ApiDocument;
  /**
   * A {@link ApiDocumentFactory.ReferenceSource}, or a function (sync or
   * async) that returns one. A function lets a reference be loaded lazily.
   *
   * @example
   * ```ts
   * const document = await ApiDocumentFactory.createDocument({
   *   references: {
   *     cm: () => ApiDocumentFactory.createDocument(commonDocumentInit),
   *     remote: 'https://example.com/api/$schema',
   *   },
   *   types: [Customer],
   * });
   * // Types of a reference are reached through its namespace
   * const address = document.node.getComplexType('cm:Address');
   * ```
   */
  export type ReferenceThunk = ThunkAsync<ReferenceSource>;

  /**
   * The sources the `types` of a document can be given as.
   */
  export type DataTypeInitSources = DataTypeFactory.DataTypeSources;
}

/**
 * Builds {@link ApiDocument} instances. This is the only supported way to
 * create an `ApiDocument`; do not call `new ApiDocument()` directly.
 */
export class ApiDocumentFactory {
  private _allDocuments: Record<string, ApiDocument> = {};

  /**
   * Creates an {@link ApiDocument} from an init object, a URL or a plain
   * schema object.
   *
   * @remarks
   * Every document gets the built-in data types (`string`, `integer`,
   * `date`, `uuid` and the others) automatically, through a reference to the
   * built-in document. All issues found while the document is built are
   * collected; if there is at least one, the promise rejects with an
   * `OpraDocumentError` whose `details` array lists each issue with its
   * `message` and `path`. The error message lists the issues too, unless
   * `showErrorDetails` of a `DocumentInitContext` passed as `options` is
   * `false`.
   *
   * @param schemaOrUrl - One of: an {@link ApiDocumentFactory.InitArguments}
   *   object; a URL string, whose schema is fetched with `GET` (the `url`
   *   of the document is set to it); or a plain `OpraSchema.ApiDocument`
   *   object, for example the output of {@link ApiDocument.export}.
   * @param options - Either `{ maxErrors }`, or a `DocumentInitContext`
   *   instance. `maxErrors` is the number of issues after which collection
   *   stops; the default (`0`) stops at the first issue.
   * @returns The created document.
   * @throws `OpraDocumentError` when the schema has errors.
   *
   * @example
   * ```ts
   * const document = await ApiDocumentFactory.createDocument({
   *   info: { title: 'Customer API', version: '1.0' },
   *   types: [Customer, Address],
   *   api: {
   *     name: 'CustomerApi',
   *     transport: 'http',
   *     controllers: [CustomersController],
   *   },
   * });
   * ```
   */
  static async createDocument(
    schemaOrUrl:
      | string
      | PartialSome<OpraSchema.ApiDocument, 'spec'>
      | ApiDocumentFactory.InitArguments,
    options?:
      | Partial<Pick<DocumentInitContext, 'maxErrors' | 'showErrorDetails'>>
      | DocumentInitContext,
  ): Promise<ApiDocument> {
    const factory = new ApiDocumentFactory();
    const context: DocumentInitContext =
      options instanceof DocumentInitContext
        ? options
        : new DocumentInitContext(options);
    try {
      const document = new ApiDocument();
      await factory.initDocument(document, context, schemaOrUrl);
      if (context.error.details.length) throw context.error;
      return document;
    } catch (e: any) {
      try {
        if (!(e instanceof OpraDocumentError)) {
          context.addError(e);
        }
      } catch {
        //
      }
      if (!context.error.message) {
        const l = context.error.details.length;
        let message = `(${l}) error${l > 1 ? 's' : ''} found in document schema.`;
        if (context.showErrorDetails) {
          message += context.error.details
            .map(
              d => `\n\n  - ${d.message}` + (d.path ? `\n    @${d.path}` : ''),
            )
            .join('');
        }
        updateErrorMessage(context.error, message);
      }
      throw context.error;
    }
  }

  /**
   * Fills the document from the given init object, or from the schema
   * downloaded from the given URL.
   *
   * @param document - The document to fill.
   * @param context - The init context that collects errors.
   * @param schemaOrUrl - The init object or a URL to fetch it from.
   */
  protected async initDocument(
    document: ApiDocument,
    context: DocumentInitContext,
    schemaOrUrl: ApiDocumentFactory.InitArguments | string,
  ): Promise<void> {
    let init: ApiDocumentFactory.InitArguments;
    if (typeof schemaOrUrl === 'string') {
      const resp = await fetch(schemaOrUrl, { method: 'GET' });
      init = await resp.json();
      if (!init)
        return context.addError(
          `Invalid response returned from url: ${schemaOrUrl}`,
        );
      init.url = schemaOrUrl;
    } else init = schemaOrUrl;

    // Add builtin data types if this document is the root
    let builtinDocument: ApiDocument | undefined;
    if (!document[BUILTIN]) {
      const t = document.node.findDataType('string');
      builtinDocument = t?.node.getDocument();
      if (!builtinDocument) {
        builtinDocument = await this.createBuiltinDocument(context);
        document.references.set('opra', builtinDocument);
      }
    }

    init.spec = init.spec || OpraSchema.SpecVersion;
    document.url = init.url;
    if (init.info) document.info = { ...init.info };
    await this.loadTranslations(document, init);

    /* Add references  */
    if (init.references) {
      await context.enterAsync('.references', async () => {
        let ns: string;
        let r: any;
        for ([ns, r] of Object.entries(init.references!)) {
          r = await resolveThunk(r);
          await context.enterAsync(`[${ns}]`, async () => {
            if (!CLASS_NAME_PATTERN.test(ns))
              throw new TypeError(`Invalid namespace (${ns})`);
            if (r instanceof ApiDocument) {
              document.references.set(ns, r);
              return;
            }
            const refDoc = new ApiDocument();
            if (builtinDocument) refDoc.references.set('opra', builtinDocument);
            await this.initDocument(refDoc, context, r);
            document.references.set(ns, this._allDocuments[refDoc.id]);
          });
        }
      });
    }

    if (init.types) {
      await context.enterAsync('.types', async () => {
        await DataTypeFactory.addDataTypes(context, document, init.types!);
      });
    }

    if (init.api) {
      await context.enterAsync(`.api`, async () => {
        if (init.api && init.api.transport === 'http') {
          const api = await HttpApiFactory.createApi(context, {
            ...init.api,
            owner: document,
          });
          if (api) document.api = api;
        } else if (init.api && init.api.transport === 'mq') {
          const api = await MQApiFactory.createApi(context, {
            ...init.api,
            owner: document,
          });
          if (api) document.api = api;
        } else if (init.api && init.api.transport === 'ws') {
          const api = await WSApiFactory.createApi(context, {
            ...init.api,
            owner: document,
          });
          if (api) document.api = api;
        } else
          context.addError(
            `Unknown service transport (${init.api!.transport})`,
          );
      });
    }
    document.invalidate();
    /* Add document to global registry */
    if (!this._allDocuments[document.id])
      this._allDocuments[document.id] = document;
  }

  /**
   * Materializes every language this document can be exported in. Bundle
   * keys are lower-cased so that a request for `EN` or `tr-TR` resolves the
   * same way regardless of how the language was written.
   */
  protected async loadTranslations(
    document: ApiDocument,
    init: ApiDocumentFactory.InitArguments,
  ): Promise<void> {
    if (init.defaultLanguage) document.defaultLanguage = init.defaultLanguage;
    if (init.translations) {
      for (const [lang, bundle] of Object.entries(init.translations)) {
        document.translations.set(lang.toLowerCase(), bundle);
      }
    }
    const store = init.translationStore;
    if (!store) return;
    /* Kept on the document, not just consumed here: a bundle is read from
     * this store and must be written back to it, and the only component that
     * can state that without guessing is the document itself. */
    document.translationStore = store;
    for (const lang of await store.listLanguages()) {
      const bundle = await store.load(lang);
      if (bundle) document.translations.set(lang.toLowerCase(), bundle);
    }
  }

  /**
   * Creates the document that holds the built-in data types.
   *
   * @param context - The init context that collects errors.
   */
  protected async createBuiltinDocument(
    context: DocumentInitContext,
  ): Promise<ApiDocument> {
    const init: ApiDocumentFactory.InitArguments = {
      spec: OpraSchema.SpecVersion,
      url: OPRA_SPEC_URL,
      info: {
        version: OpraSchema.SpecVersion,
        title: 'Opra built-in types',
        license: {
          url: 'https://github.com/panates/opra/blob/main/LICENSE',
          name: 'MIT',
        },
      },
      types: [
        ...Object.values(primitiveTypes),
        ...Object.values(extendedTypes),
      ],
    };
    const document = new ApiDocument();
    document[BUILTIN] = true;
    const BigIntConstructor = Object.getPrototypeOf(BigInt(0)).constructor;
    // `Buffer` is a Node global, absent in a browser (e.g. `@opra/api-ui`'s
    // client-side codegen bundle, which calls `createDocument()` on an
    // already-exported schema) — this mapping is only ever needed to infer
    // a decorated class field's type from its `Buffer`-typed design type,
    // which a browser, never decorating classes itself, has no use for.
    const BufferConstructor =
      typeof Buffer !== 'undefined'
        ? Object.getPrototypeOf(Buffer.from([]))
        : undefined;
    const _ctorTypeMap = document.types[kCtorMap];
    _ctorTypeMap.set(Object, 'object');
    _ctorTypeMap.set(String, 'string');
    _ctorTypeMap.set(Number, 'number');
    _ctorTypeMap.set(Boolean, 'boolean');
    _ctorTypeMap.set(Object, 'any');
    _ctorTypeMap.set(Date, 'datetime');
    _ctorTypeMap.set(BigIntConstructor, 'bigint');
    _ctorTypeMap.set(ArrayBuffer, 'base64');
    if (BufferConstructor) _ctorTypeMap.set(BufferConstructor, 'base64');
    await this.initDocument(document, context, init);
    return document;
  }
}
