import nodePath from 'node:path';
import { omitUndefined } from '@jsopen/objects';
import type { Combine, StrictOmit, ThunkAsync, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { cloneObject } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DataTypeMap } from '../common/data-type-map.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { CLASS_NAME_PATTERN, DECORATOR, kDataTypeMap } from '../constants.js';
import type { DataType } from '../data-type/data-type.js';
import type { EnumType } from '../data-type/enum-type.js';
import {
  type HttpOperationDecorator,
  HttpOperationDecoratorFactory,
} from '../decorators/http-operation.decorator.js';
import type { HttpController } from './http-controller.js';
import type { HttpOperationResponse } from './http-operation-response.js';
import type { HttpParameter } from './http-parameter.js';
import type { HttpRequestBody } from './http-request-body.js';

/**
 * Types used by {@link HttpOperation}.
 */
export namespace HttpOperation {
  /**
   * Metadata of an operation, as stored by the `HttpOperation()` decorator.
   */
  export interface Metadata extends Pick<
    OpraSchema.HttpOperation,
    | 'title'
    | 'description'
    | 'sections'
    | 'method'
    | 'path'
    | 'mergePath'
    | 'composition'
    | 'compositionOptions'
  > {
    types?: ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>[];
    parameters?: HttpParameter.Metadata[];
    responses?: HttpOperationResponse.Metadata[];
    requestBody?: HttpRequestBody.Metadata;
    immediateFetch?: boolean;
    allowPatchOperators?: boolean;
    allowNullOptionals?: boolean;
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Options of the `HttpOperation()` decorator.
   */
  export interface Options extends Partial<
    Pick<
      Metadata,
      | 'path'
      | 'mergePath'
      | 'title'
      | 'description'
      | 'sections'
      | 'method'
      | 'immediateFetch'
      | 'allowPatchOperators'
      | 'allowNullOptionals'
      | 'docKey'
    >
  > {
    requestBody?: HttpRequestBody.Options;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      name: string;
      types?: DataType[];
    },
    Pick<
      Metadata,
      | 'title'
      | 'description'
      | 'sections'
      | 'method'
      | 'path'
      | 'mergePath'
      | 'composition'
      | 'compositionOptions'
      | 'immediateFetch'
      | 'allowPatchOperators'
      | 'allowNullOptionals'
      | 'docKey'
    >
  > {}
}

/**
 * The static side of {@link HttpOperation}: its constructor, its use as a
 * method decorator, and one shortcut decorator per HTTP method.
 */
export interface HttpOperationStatic {
  /**
   * Constructs a new instance. Operations are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param controller - The controller.
   * @param args - The init arguments.
   * @throws `TypeError` if the name is not a valid identifier.
   */
  new (
    controller: HttpController,
    args: HttpOperation.InitArguments,
  ): HttpOperation;

  /**
   * Method decorator that declares a controller method as an operation.
   * The method defaults to `GET`.
   *
   * @param options - Operation options.
   */ <T extends HttpOperation.Options>(options?: T): HttpOperationDecorator;

  prototype: HttpOperation;

  /**
   * Declares a `GET` operation. Same as `HttpOperation({ method: 'GET' })`.
   *
   * @param options - Operation options.
   */
  GET(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `DELETE` operation. Same as `HttpOperation({ method: 'DELETE' })`.
   *
   * @param options - Operation options.
   */
  DELETE(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `HEAD` operation. Same as `HttpOperation({ method: 'HEAD' })`.
   *
   * @param options - Operation options.
   */
  HEAD(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `OPTIONS` operation. Same as `HttpOperation({ method: 'OPTIONS' })`.
   *
   * @param options - Operation options.
   */
  OPTIONS(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `PATCH` operation. Same as `HttpOperation({ method: 'PATCH' })`.
   *
   * @param options - Operation options.
   */
  PATCH(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `POST` operation. Same as `HttpOperation({ method: 'POST' })`.
   *
   * @param options - Operation options.
   */
  POST(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `PUT` operation. Same as `HttpOperation({ method: 'PUT' })`.
   *
   * @param options - Operation options.
   */
  PUT(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `QUERY` operation. Same as `HttpOperation({ method: 'QUERY' })`.
   *
   * @param options - Operation options.
   */
  QUERY(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;

  /**
   * Declares a `SEARCH` operation. Same as `HttpOperation({ method: 'SEARCH' })`.
   *
   * @param options - Operation options.
   */
  SEARCH(
    options?: StrictOmit<HttpOperation.Options, 'method'>,
  ): HttpOperationDecorator;
}

/**
 * One HTTP endpoint of a controller: method, path, parameters, request body
 * and responses.
 *
 * @remarks
 * Declare an operation by decorating a controller method with
 * `HttpOperation()`, a method shortcut such as `HttpOperation.GET()`, or an
 * entity template such as `HttpOperation.Entity.FindMany()`. At run time,
 * get it from `document.getHttpApi().findOperation()`.
 */
export interface HttpOperation extends HttpOperationClass {}

export const HttpOperation = function (this: HttpOperation, ...args: any[]) {
  // Decorator
  if (!this) {
    const [options] = args as [options: HttpOperation.Options];
    const decoratorChain: Function[] = [];
    return (HttpOperation[DECORATOR] as HttpOperationDecoratorFactory).call(
      undefined,
      decoratorChain,
      options,
    );
  }

  // Constructor
  const [resource, initArgs] = args as [
    HttpController,
    HttpOperation.InitArguments,
  ];
  DocumentElement.call(this, resource);
  if (!CLASS_NAME_PATTERN.test(initArgs.name))
    throw new TypeError(`Invalid operation name (${initArgs.name})`);
  const _this = asMutable(this);
  _this.parameters = [];
  _this.responses = [];
  _this.types = _this.node[kDataTypeMap] = new DataTypeMap();
  _this.name = initArgs.name;
  _this.path = initArgs.path;
  _this.mergePath = initArgs.mergePath;
  _this.method = initArgs.method || 'GET';
  _this.title = initArgs.title;
  _this.description = initArgs.description;
  _this.docKey = initArgs.docKey;
  _this.sections = initArgs.sections;
  _this.composition = initArgs.composition;
  _this.compositionOptions = initArgs.compositionOptions
    ? cloneObject(initArgs.compositionOptions)
    : undefined;
} as HttpOperationStatic;

class HttpOperationClass extends DocumentElement {
  /**
   * The controller the operation belongs to.
   */
  declare readonly owner: HttpController;
  /**
   * The operation name (the method name by default).
   */
  declare readonly name: string;

  protected get docKeySegment(): string[] {
    return ['operations', this.docKey || this.name];
  }

  /**
   * What this operation itself declared, which is not always what it is
   * in — see the accessor below.
   */
  protected _ownSections?: string[];

  /**
   * The sections this operation is in: its own if it named any, and
   * otherwise its controller's, walking up through nested controllers to
   * the first one that declares any.
   *
   * Resolved here rather than at each reader, because every reader wants
   * the same answer — the api-ui groups by it, the OpenAPI mapper writes
   * it out as the operation's `tags` — and a declaration one or two
   * controllers up is not something any of them should have to go
   * looking for. Declaring sections on an operation replaces the
   * inherited list rather than adding to it: a resource whose operations
   * mostly belong together usually has one or two that belong somewhere
   * else entirely, and "somewhere else as well" is spelled by naming
   * both.
   */
  get sections(): string[] | undefined {
    if (this._ownSections) return this._ownSections;
    /* Up through nested controllers only: once the chain runs out `owner`
       is the HttpApi, and an api's own `sections` are the section
       *definitions* (name/description/icon), not a membership list. */
    let owner: any = this.owner;
    while (owner?.kind === OpraSchema.HttpController.Kind) {
      if (owner.sections?.length) return owner.sections;
      owner = owner.owner;
    }
  }

  set sections(value: string[] | undefined) {
    this._ownSections = value ? [...value] : undefined;
  }

  /**
   * The HTTP method, such as `'GET'` or `'POST'`. Defaults to `'GET'`.
   */
  declare method: OpraSchema.HttpMethod;
  /**
   * A short title of the operation.
   */
  declare title?: string;
  /**
   * A description of the operation.
   */
  declare description?: string;
  /**
   * The path of the operation, relative to the controller.
   */
  declare path?: string;
  /**
   * When `true`, `path` is appended to the controller path without a `/`
   * separator (used for key paths such as `@:id`).
   */
  declare mergePath?: boolean;
  /**
   * The data types declared locally on this operation.
   */
  declare types: DataTypeMap;
  /**
   * The parameters of the operation. Parameters of the controller are
   * found with `findParameter()` on the controller.
   */
  declare parameters: HttpParameter[];
  /**
   * The declared responses.
   */
  declare responses: HttpOperationResponse[];
  /**
   * The request body, if the operation accepts one.
   */
  declare requestBody?: HttpRequestBody;
  /**
   * The name of the entity template the operation was declared with, such
   * as `'Entity.FindMany'`.
   */
  declare composition?: string;
  /**
   * Options of the entity template, such as the sort and filter settings.
   */
  declare compositionOptions?: Record<string, any>;

  /**
   * Finds a parameter declared on the operation. String names are matched
   * case-insensitively; a parameter with a `RegExp` name matches every name
   * the pattern accepts. Controller parameters are not searched.
   *
   * @param paramName - The parameter name.
   * @param location - Only parameters in this location (`'path'`,
   *   `'query'`, `'header'` or `'cookie'`) are considered.
   * @returns The parameter, or `undefined` if not found.
   */
  findParameter(
    paramName: string,
    location?: OpraSchema.HttpParameterLocation,
  ): HttpParameter | undefined {
    const paramNameLower = paramName.toLowerCase();
    let prm: any;
    for (prm of this.parameters) {
      if (location && location !== prm.location) continue;
      if (typeof prm.name === 'string') {
        prm._nameLower = prm._nameLower || prm.name.toLowerCase();
        if (prm._nameLower === paramNameLower) return prm;
      }
      if (prm.name instanceof RegExp && prm.name.test(paramName)) return prm;
    }
  }

  /**
   * Returns the full path of the operation: the controller path followed
   * by the operation path. With `mergePath`, the paths are concatenated
   * without a separator.
   *
   * @example
   * ```ts
   * // Controller "customers", operation path "@:id" with mergePath
   * operation.getFullUrl(); // '/customers@:id'
   * ```
   */
  getFullUrl(): string {
    const out = this.owner.getFullUrl();
    if (out) {
      if (this.path) {
        if (this.mergePath) return out + this.path;
        return nodePath.posix.join(out, this.path);
      }
      return out;
    }
    return this.path || '/';
  }

  /**
   * Exports the operation as a plain schema object.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpOperation {
    const out = applyTranslations(
      this,
      omitUndefined<OpraSchema.HttpOperation>({
        kind: OpraSchema.HttpOperation.Kind,
        title: this.title,
        description: this.description,
        sections: this.sections,
        method: this.method,
        path: this.path,
        mergePath: this.mergePath,
        composition: this.composition,
        requestBody: this.requestBody?.toJSON(options),
      }),
      options,
      ['title', 'description'],
    );
    if (this.types.size) {
      out.types = {};
      for (const v of this.types.values()) {
        out.types[v.name!] = v.toJSON(options);
      }
    }
    if (this.parameters.length) {
      out.parameters = [];
      for (const prm of this.parameters) {
        out.parameters.push(prm.toJSON(options));
      }
    }
    if (this.responses.length)
      out.responses = this.responses.map(r => r.toJSON(options));
    return out;
  }
}

HttpOperation.prototype = HttpOperationClass.prototype;
HttpOperation[DECORATOR] = HttpOperationDecoratorFactory;

HttpOperation.GET = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'GET' });
};

HttpOperation.DELETE = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'DELETE' });
};

HttpOperation.HEAD = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'HEAD' });
};

HttpOperation.OPTIONS = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'OPTIONS' });
};

HttpOperation.PATCH = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'PATCH' });
};

HttpOperation.POST = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'POST' });
};

HttpOperation.PUT = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'PUT' });
};

HttpOperation.QUERY = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'QUERY' });
};

HttpOperation.SEARCH = function (
  options?: StrictOmit<HttpOperation.Options, 'method'>,
): HttpOperationDecorator {
  return HttpOperationDecoratorFactory([], { ...options, method: 'SEARCH' });
};
