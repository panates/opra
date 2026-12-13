import { omitUndefined } from '@jsopen/objects';
import type { Combine, Type, TypeThunkAsync } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { DataType } from '../data-type/data-type.js';
import { patternFromJSON } from '../utils/parse-regexp.util.js';
import type { MQHeader } from './mq-header.js';
import type { MQOperation } from './mq-operation.js';

/**
 * Types used by {@link MQOperationResponse}.
 */
export namespace MQOperationResponse {
  /**
   * Metadata of a response, as stored by decorators.
   */
  export interface Metadata extends Combine<
    {
      type?: TypeThunkAsync | string;
      keyType?: TypeThunkAsync | string;
      headers?: MQHeader.Metadata[];
    },
    OpraSchema.MQOperationResponse
  > {
    /**
     * The TypeScript design type of the payload.
     */
    designType?: Type;
    /**
     * The TypeScript design type of the key.
     */
    keyDesignType?: Type;
  }

  /**
   * Options a response can be declared with.
   */
  export interface Options extends Combine<
    {
      keyType?: Type | string;
    },
    Pick<Metadata, 'channel' | 'description'>
  > {}

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      type?: DataType | string | Type;
      keyType?: DataType | string | Type;
    },
    Pick<Metadata, 'channel' | 'description' | 'designType' | 'keyDesignType'>
  > {}
}

/**
 * The response message of a message queue operation: the message the
 * operation sends back, with its channel, payload type, key type and
 * headers.
 */
export class MQOperationResponse extends DocumentElement {
  protected get docKeySegment(): string {
    return 'response';
  }

  /**
   * The operation the response belongs to.
   */
  declare readonly owner: MQOperation;
  /**
   * The channel or channels the response is sent to: the adapter sends the
   * result of every message there, or an error message when the operation
   * fails. A request that names its own reply address (RPC) gets the response
   * there instead. When `undefined`, only such a request gets a response. A
   * pattern (`RegExp`) names no channel to send to, and the adapter refuses to
   * start with one.
   */
  channel?: string | RegExp | (string | RegExp)[];
  /**
   * A description of the response.
   */
  description?: string;
  /**
   * The data type of the payload. Defaults to `any`.
   */
  type: DataType;
  /**
   * The data type of the message key.
   */
  keyType?: DataType;
  /**
   * The headers of the response message.
   */
  headers: MQHeader[] = [];
  /**
   * The TypeScript design type of the payload.
   */
  designType?: Type;
  /**
   * The TypeScript design type of the key.
   */
  keyDesignType?: Type;

  /**
   * Constructs a new instance. Responses are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param owner - The operation.
   * @param initArgs - The init arguments.
   * @throws `TypeError` if `type` or `keyType` does not resolve to a type.
   */
  constructor(
    owner: MQOperation,
    initArgs?: MQOperationResponse.InitArguments,
  ) {
    super(owner);
    // A schema writes a RegExp channel as /source/flags text
    this.channel = patternFromJSON(initArgs?.channel);
    this.description = initArgs?.description;
    if (initArgs?.type) {
      this.type =
        initArgs?.type instanceof DataType
          ? initArgs.type
          : this.owner.node.getDataType(initArgs.type);
    } else this.type = this.owner.node.getDataType('any');
    if (initArgs?.keyType) {
      this.keyType =
        initArgs?.keyType instanceof DataType
          ? initArgs.keyType
          : this.owner.node.getDataType(initArgs.keyType);
    }
    this.designType = initArgs?.designType;
    this.keyDesignType = initArgs?.keyDesignType;
  }

  /**
   * Finds a header of the response. String names are matched
   * case-insensitively; a header with a `RegExp` name matches every name
   * the pattern accepts.
   *
   * @param paramName - The header name.
   * @returns The header, or `undefined` if not found.
   */
  findHeader(paramName: string): MQHeader | undefined {
    const paramNameLower = paramName.toLowerCase();
    let prm: any;
    for (prm of this.headers) {
      if (typeof prm.name === 'string') {
        prm._nameLower = prm._nameLower || prm.name.toLowerCase();
        if (prm._nameLower === paramNameLower) return prm;
      }
      if (prm.name instanceof RegExp && prm.name.test(paramName)) return prm;
    }
  }

  /**
   * Exports the response as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.MQOperationResponse {
    /* A named type is written with the namespace of its document, an embedded one in place */
    const typeRef = (type: DataType): any =>
      type.name ? this.node.getDataTypeNameWithNs(type) : type.toJSON(options);
    const out = applyTranslations(
      this,
      omitUndefined<OpraSchema.MQOperationResponse>({
        description: this.description,
        channel: this.channel,
        type: typeRef(this.type),
        keyType: this.keyType ? typeRef(this.keyType) : undefined,
      }),
      options,
      ['description'],
    );
    if (this.headers.length) {
      out.headers = [];
      for (const prm of this.headers) {
        out.headers.push(prm.toJSON(options));
      }
    }
    return out;
  }
}
