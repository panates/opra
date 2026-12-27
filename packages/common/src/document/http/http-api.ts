import type { StrictOmit, Type } from 'ts-gems';
import { ResponsiveMap } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { ApiBase } from '../common/api-base.js';
import {
  applyTranslations,
  type TranslatableField,
} from '../common/translate-doc.js';
import { HttpController } from './http-controller.js';
import type { HttpOperation } from './http-operation.js';

/**
 * Types used by {@link HttpApi}.
 */
export namespace HttpApi {
  /**
   * A server/section as *declared*: the schema shape plus an optional,
   * never-exported `docKey`. Servers especially need one — their `url` is
   * often environment-dependent, so it makes a poor documentation key.
   */
  export interface ServerInit extends OpraSchema.HttpServer {
    docKey?: string;
  }

  /**
   * A section as declared, with an optional, never-exported `docKey`.
   */
  export interface SectionInit extends OpraSchema.HttpSection {
    docKey?: string;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments
    extends
      ApiBase.InitArguments,
      StrictOmit<OpraSchema.HttpApi, 'controllers' | 'servers' | 'sections'> {
    transport: 'http';
    servers?: ServerInit[];
    sections?: SectionInit[];
  }
}

/**
 * The HTTP API of a document: the registry of its HTTP controllers.
 *
 * @remarks
 * Get it with `document.httpApi` or `document.getHttpApi()`.
 */
export class HttpApi extends ApiBase {
  // noinspection JSUnusedGlobalSymbols
  protected _controllerReverseMap: WeakMap<Type, HttpController | null> =
    new WeakMap();
  /**
   * The document that owns the API.
   */
  declare readonly owner: ApiDocument;
  /**
   * Always `'http'`.
   */
  readonly transport = 'http';
  /**
   * The root controllers, keyed by name (case-insensitive).
   */
  controllers: ResponsiveMap<HttpController> = new ResponsiveMap();
  /**
   * The base URL of the API, as declared. It is exported with the schema;
   * `getFullUrl()` of controllers and operations does not include it.
   */
  url?: string;
  /**
   * The servers the API is served from.
   */
  servers?: HttpApi.ServerInit[];
  /**
   * Sections that group operations in the documentation.
   */
  sections?: HttpApi.SectionInit[];

  /**
   * Constructs a new instance. HTTP APIs are created by
   * `ApiDocumentFactory`.
   *
   * @param init - The init arguments.
   */
  constructor(init: HttpApi.InitArguments) {
    super(init);
    this.url = init.url;
    this.servers = init.servers?.map(s => ({ ...s }));
    this.sections = init.sections?.map(g => ({ ...g }));
  }

  /**
   * Finds a controller by its class, searching nested controllers too.
   *
   * @param controller - The controller class.
   * @returns The controller, or `undefined` if not found.
   */
  findController(controller: Type): HttpController | undefined;
  /**
   * Finds a controller by its name, or by a path of names for nested
   * controllers (`'customers/addresses'`; a leading `/` is ignored). Names
   * are matched case-insensitively.
   *
   * @param resourcePath - The name or name path.
   * @returns The controller, or `undefined` if not found.
   */
  findController(resourcePath: string): HttpController | undefined;
  findController(arg0: string | Type): HttpController | undefined {
    return HttpController.prototype.findController.call(this, arg0 as any);
  }

  /**
   * Finds an operation of a controller.
   *
   * @param controller - The controller class.
   * @param operationName - The operation name.
   * @returns The operation, or `undefined` if the controller or the
   *   operation is not found.
   */
  findOperation(
    controller: Type,
    operationName: string,
  ): HttpOperation | undefined;
  /**
   * Finds an operation of a controller.
   *
   * @param resourcePath - The controller name or name path (see
   *   `findController()`).
   * @param operationName - The operation name.
   * @returns The operation, or `undefined` if the controller or the
   *   operation is not found.
   *
   * @example
   * ```ts
   * const op = document.getHttpApi().findOperation('customers', 'findMany');
   * ```
   */
  findOperation(
    resourcePath: string,
    operationName: string,
  ): HttpOperation | undefined;
  findOperation(
    arg0: string | Type,
    operationName: string,
  ): HttpOperation | undefined {
    const controller = this.findController(arg0 as any);
    return controller?.operations.get(operationName);
  }

  protected get docKeySegment(): string {
    return 'api';
  }

  /**
   * Exports the API as a plain schema object, with all controllers.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpApi {
    const schema = super.toJSON(options);
    const out: OpraSchema.HttpApi = {
      ...schema,
      transport: this.transport,
      url: this.url,
      servers: this.exportPlainList(
        this.servers,
        'servers',
        s => s.url,
        options,
      ),
      sections: this.exportPlainList(
        this.sections,
        'sections',
        s => s.name,
        options,
        ['title', 'description'],
      ),
      controllers: {},
    };
    for (const v of this.controllers.values()) {
      out.controllers[v.name] = v.toJSON(options);
    }
    return out;
  }

  /**
   * `servers`/`sections` are plain objects rather than document elements,
   * so they get their texts through this api's own key plus one container
   * level. `docKey` is stripped here — it is an authoring aid, not part of
   * the published schema.
   */
  protected exportPlainList<
    T extends { title?: string; description?: string; docKey?: string },
  >(
    items: T[] | undefined,
    container: string,
    keyOf: (item: T) => string | undefined,
    options?: ApiDocument.ExportOptions,
    fields: TranslatableField[] = ['description'],
  ): T[] | undefined {
    if (!items) return undefined;
    return items.map((item, i) => {
      const { docKey, ...rest } = item;
      return applyTranslations(
        this,
        rest as T,
        options,
        fields,
        [container, docKey || keyOf(item) || String(i)],
        // A server's `url` is usually environment-dependent, so keying
        // documentation by it is fragile — flagged unless a `docKey` says
        // otherwise. A section's `name` is a real identifier.
        container === 'servers' && !docKey,
      );
    });
  }
}
