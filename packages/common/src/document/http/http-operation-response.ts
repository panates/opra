import { omitUndefined } from '@jsopen/objects';
import type { Combine, StrictOmit } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { HttpMediaType } from './http-media-type.js';
import { HttpOperation } from './http-operation.js';
import type { HttpParameter } from './http-parameter.js';
import { HttpStatusRange } from './http-status-range.js';

/**
 * Types used by {@link HttpOperationResponse}.
 */
export namespace HttpOperationResponse {
  /**
   * Metadata of a response, as stored by decorators.
   */
  export interface Metadata extends Combine<
    {
      statusCode: number | string | (number | string)[];
      parameters?: HttpParameter.Metadata[];
      partial?: boolean | 'deep';
      allowNullOptionals?: boolean;
    },
    HttpMediaType.Metadata
  > {}

  /**
   * Options a response can be declared with.
   */
  export interface Options extends HttpMediaType.Options {
    /**
     * Makes every field of the response type optional. `'deep'` applies to
     * nested objects too.
     */
    partial?: boolean | 'deep';
    /**
     * Lets optional fields of the response be `null`, in nested objects too.
     * By default the server answers 500 when an optional field is `null`.
     * With `partial`, the fields it makes optional may be `null` as well.
     *
     * @example
     * ```ts
     * HttpOperation.GET().Response(HttpStatusCode.OK, {
     *   type: Place,
     *   allowNullOptionals: true,
     * })
     * ```
     */
    allowNullOptionals?: boolean;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      statusCode:
        | number
        | string
        | HttpStatusRange
        | OpraSchema.HttpStatusRange
        | (number | string | HttpStatusRange | OpraSchema.HttpStatusRange)[];
    },
    HttpMediaType.InitArguments,
    StrictOmit<Metadata, 'multipartFields'>
  > {}
}

/**
 * One declared response of an HTTP operation: the status codes it applies
 * to, its content (as an `HttpMediaType`) and the headers or cookies it
 * returns. The HTTP adapter encodes the value the handler returns with the
 * matching response.
 */
export class HttpOperationResponse extends HttpMediaType {
  /**
   * The operation the response belongs to.
   */
  declare readonly owner: HttpOperation;
  /**
   * The status codes the response applies to, as ranges. A single code is
   * a range whose `start` and `end` are equal.
   */
  statusCode: HttpStatusRange[];
  /**
   * The parameters (headers or cookies) the response returns.
   */
  parameters: HttpParameter[];
  /**
   * Makes every field of the response type optional. `'deep'` applies to
   * nested objects too.
   */
  partial?: boolean | 'deep';
  /**
   * Lets optional fields of the response be `null`, in nested objects too.
   */
  allowNullOptionals?: boolean;

  /**
   * Constructs a new instance. Responses are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param owner - The operation.
   * @param init - The init arguments. `statusCode` takes numbers, strings
   *   (`'200'` or `'200-299'`), ranges, or an array of them.
   * @throws `TypeError` if a status code string is not valid.
   */
  constructor(owner: HttpOperation, init: HttpOperationResponse.InitArguments) {
    super(owner, init);
    this.parameters = [];
    this.statusCode = (
      Array.isArray(init.statusCode) ? init.statusCode : [init.statusCode]
    ).map(x =>
      typeof x === 'object'
        ? new HttpStatusRange(x.start, x.end)
        : new HttpStatusRange(x as any),
    );
    this.partial = init.partial;
    this.allowNullOptionals = init.allowNullOptionals;
  }

  /**
   * Finds a parameter of the response. The given name is lower-cased
   * before it is compared, so it matches string names declared in lower
   * case; a `RegExp` name is tested against the lower-cased name.
   *
   * @param paramName - The parameter name.
   * @param location - Only parameters in this location are considered.
   * @returns The parameter, or `undefined` if not found.
   */
  findParameter(
    paramName: string,
    location?: OpraSchema.HttpParameterLocation,
  ): HttpParameter | undefined {
    paramName = paramName.toLowerCase();
    for (const prm of this.parameters) {
      if (
        (!location || location === prm.location) &&
        ((prm.name instanceof RegExp && prm.name.test(paramName)) ||
          prm.name === paramName)
      ) {
        return prm;
      }
    }
  }

  /** Responses live in an array and have no name — the status code is
   *  their identity. A range or a multi-status response (or two responses
   *  sharing a status but differing in content type) is exactly the case
   *  `docKey` exists for. */
  /** A response keys off its status code, which is always declared — the
   *  media-type rule it would otherwise inherit (keyed by an optional
   *  `contentType`) doesn't apply here. */
  override get docKeyUnstable(): boolean {
    return false;
  }

  protected get docKeySegment(): string[] {
    if (this.docKey) return ['responses', this.docKey];
    const codes = this.statusCode.map(x =>
      x.start === x.end ? String(x.start) : `${x.start}-${x.end}`,
    );
    return ['responses', codes.join(',') || '0'];
  }

  /**
   * Exports the response as a plain schema object. A single exact status
   * code is written as a number; otherwise `statusCode` is an array.
   *
   * @param options - Export options.
   */
  toJSON(
    options?: ApiDocument.ExportOptions,
  ): OpraSchema.HttpOperationResponse {
    const statusCode = this.statusCode.map(x => x.toJSON());
    const out = omitUndefined<OpraSchema.HttpOperationResponse>({
      ...super.toJSON(options),
      statusCode:
        statusCode.length === 1 && typeof statusCode[0] === 'number'
          ? statusCode[0]
          : statusCode,
      partial: this.partial,
      allowNullOptionals: this.allowNullOptionals,
    });
    if (this.parameters.length) {
      out.parameters = [];
      for (const prm of this.parameters) {
        out.parameters.push(prm.toJSON(options));
      }
    }
    return out;
  }
}
