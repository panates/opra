import {
  applyTranslations,
  type DataType,
  type DocumentElement,
  type TranslatableField,
} from '@opra/common';
import type { OpenApi } from './types/openapi.types.js';

/**
 * Shared, mutable state threaded through every mapper call while generating
 * a single OpenAPI document: the target version, the `components.schemas`
 * map being filled in, name-collision bookkeeping for `$ref`s, and warnings
 * collected for OPRA constructs that have no exact OpenAPI equivalent.
 *
 * `OpenApiDocumentFactory` creates one for each document it generates and
 * passes it to its internal mappers. You do not need it to generate a
 * document.
 */
export class OpenApiGenerateContext {
  /** Target OpenAPI version. */
  readonly version: '3.0' | '3.1';
  /** Only types, fields and parameters visible in this scope are included.
   *  All are included when not set. */
  readonly scope?: string;
  /** Language the documentation texts are resolved in. The texts written in
   *  the source are used when not set. */
  readonly lang?: string;
  /** The `components.schemas` map being built, keyed by component name. */
  readonly schemas: Record<string, OpenApi.SchemaObject> = {};
  /** Warnings collected so far. See `OpenApiDocumentFactory.GenerateResult`. */
  readonly warnings: string[] = [];
  private readonly _schemaNames = new Map<DataType, string>();
  private readonly _namesInUse = new Set<string>();

  /**
   * Creates a new context.
   *
   * @param options - The target OpenAPI `version` (default `'3.0'`), the
   *   `scope` filter and the documentation language, `lang`.
   */
  constructor(options?: {
    version?: '3.0' | '3.1';
    scope?: string;
    lang?: string;
  }) {
    this.version = options?.version || '3.0';
    this.scope = options?.scope;
    this.lang = options?.lang;
  }

  /**
   * Resolves the documentation texts of an element in `lang`, from the
   * translations of the document that declares the element.
   *
   * @param element - The element the texts belong to.
   * @param texts - The texts written in the source.
   * @param fields - The names of the texts to resolve.
   * @param extraSegments - Key segments below the element's own key, for a
   *   plain object that is not an element itself, such as a section.
   * @returns `texts`, with the translated ones replaced.
   */
  translate<T extends Partial<Record<TranslatableField, any>>>(
    element: DocumentElement,
    texts: T,
    fields: TranslatableField[] = ['description'],
    extraSegments?: string[],
  ): T {
    return applyTranslations(
      element,
      texts,
      { lang: this.lang },
      fields,
      extraSegments,
    );
  }

  /**
   * Adds a warning to `warnings`.
   *
   * @param message - The warning text.
   */
  warn(message: string): void {
    this.warnings.push(message);
  }

  /**
   * Returns the `$ref`-safe component name for a named DataType, registering
   * it (and reserving the name) on first use. Anonymous types (no `.name`)
   * return `undefined` — callers should inline those instead of referencing.
   *
   * When two different types have the same name, the later one gets a
   * numeric suffix: `Name2`, `Name3` and so on.
   *
   * @param dataType - The data type.
   * @returns The component name, or `undefined` for an anonymous type.
   */
  getSchemaName(dataType: DataType): string | undefined {
    if (!dataType.name) return undefined;
    const existing = this._schemaNames.get(dataType);
    if (existing) return existing;
    let name = dataType.name;
    let i = 1;
    while (this._namesInUse.has(name)) {
      name = `${dataType.name}${++i}`;
    }
    this._namesInUse.add(name);
    this._schemaNames.set(dataType, name);
    return name;
  }

  /**
   * Tells whether `schemas` already has a component with this name.
   *
   * @param name - The component name.
   * @returns `true` if the schema exists.
   */
  hasSchema(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.schemas, name);
  }
}
