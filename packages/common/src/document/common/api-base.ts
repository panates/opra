import { omitUndefined } from '@jsopen/objects';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { CLASS_NAME_PATTERN } from '../constants.js';
import { DocumentElement } from './document-element.js';
import type { DocumentInitContext } from './document-init-context.js';
import { applyTranslations } from './translate-doc.js';

/**
 * Types used by {@link ApiBase}.
 */
export namespace ApiBase {
  /**
   * Arguments the constructor of an API class takes.
   */
  export interface InitArguments extends Pick<
    OpraSchema.Api,
    'description' | 'name'
  > {
    /**
     * The document that owns the API.
     */
    owner: ApiDocument | ApiBase;
  }
}

/**
 * The base class of `HttpApi`, `MQApi` and `WSApi`.
 */
export abstract class ApiBase extends DocumentElement {
  /**
   * The transport of the API: `'http'`, `'mq'` or `'ws'`.
   */
  abstract readonly transport: OpraSchema.Transport;
  /**
   * The document that owns the API.
   */
  declare readonly owner: ApiDocument | ApiBase;
  /**
   * The name of the API. It must start with a letter and contain only
   * letters, digits and underscores.
   */
  name: string = 'OpraApi';
  /**
   * A description of the API.
   */
  description?: string;

  /**
   * Constructs a new instance.
   *
   * @param init - The init arguments.
   */
  protected constructor(init: ApiBase.InitArguments) {
    super(init.owner);
    this.name = init.name;
    this.description = init.description;
  }

  /**
   * Exports the API as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.Api {
    return applyTranslations(
      this,
      omitUndefined<OpraSchema.Api>({
        transport: this.transport,
        name: this.name,
        description: this.description,
      }),
      options,
      ['description'],
    );
  }

  /**
   * Validates the API name and sets `name` and `description`.
   *
   * @param init - The init arguments.
   * @param context - The init context.
   * @throws `TypeError` if the name is not a valid identifier.
   */
  protected async _initialize(
    init: ApiBase.InitArguments,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    context: DocumentInitContext,
  ) {
    if (!CLASS_NAME_PATTERN.test(init.name))
      throw new TypeError(`Invalid api name (${init.name})`);
    this.name = init.name;
    this.description = init?.description;
  }
}
