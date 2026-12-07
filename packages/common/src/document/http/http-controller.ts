import nodePath from 'node:path';
import { omitUndefined } from '@jsopen/objects';
import type { Combine, ThunkAsync, Type } from 'ts-gems';
import { asMutable } from 'ts-gems';
import { ResponsiveMap } from '../../helpers/index.js';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DataTypeMap } from '../common/data-type-map.js';
import { DocumentElement } from '../common/document-element.js';
import { applyTranslations } from '../common/translate-doc.js';
import { CLASS_NAME_PATTERN, DECORATOR, kDataTypeMap } from '../constants.js';
import type { EnumType } from '../data-type/enum-type.js';
import { HttpControllerDecoratorFactory } from '../decorators/http-controller.decorator.js';
import {
  colorFgMagenta,
  colorFgYellow,
  colorReset,
  nodeInspectCustom,
} from '../utils/inspect.util.js';
import type { HttpApi } from './http-api.js';
import type { HttpOperation } from './http-operation.js';
import { HttpParameter } from './http-parameter.js';

/**
 * Types used by {@link HttpController}.
 */
export namespace HttpController {
  /**
   * Metadata of a controller, as stored by the `HttpController()` decorator.
   */
  export interface Metadata extends Pick<
    OpraSchema.HttpController,
    'description' | 'path' | 'sections'
  > {
    name: string;
    controllers?: (Type | ((parent: any) => any))[];
    types?: ThunkAsync<Type | EnumType.EnumObject | EnumType.EnumArray>[];
    operations?: Record<string, HttpOperation.Metadata>;
    parameters?: HttpParameter.Metadata[];
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Options of the `HttpController()` decorator.
   */
  export interface Options extends Partial<
    Pick<OpraSchema.HttpController, 'description' | 'path' | 'sections'>
  > {
    /**
     * The controller name. Defaults to the class name without the
     * `Controller` suffix.
     */
    name?: string;
    /**
     * Child controllers, as classes or functions returning an instance.
     */
    controllers?: (Type | ((parent: any) => any))[];
    /** Authoring-only; never exported. See `DocumentElement#docKey`. */
    docKey?: string;
  }

  /**
   * Arguments the constructor takes.
   */
  export interface InitArguments extends Combine<
    {
      instance?: object;
      ctor?: Type;
    },
    Pick<Metadata, 'name' | 'description' | 'path' | 'sections' | 'docKey'>
  > {}
}

/**
 * The static side of {@link HttpController}: its constructor and its use
 * as a class decorator.
 */
export interface HttpControllerStatic extends HttpControllerDecoratorFactory {
  /**
   * Constructs a new instance. Controllers are created by
   * `ApiDocumentFactory` while a document is built.
   *
   * @param owner - The API or the parent controller.
   * @param args - The init arguments.
   * @throws `TypeError` if the name is not a valid identifier.
   */
  new (
    owner: HttpApi | HttpController,
    args: HttpController.InitArguments,
  ): HttpController;

  prototype: HttpController;
}

/**
 * An HTTP controller: a resource that holds operations, nested controllers,
 * parameters shared by its operations, and local data types. The path of a
 * nested controller is appended to the path of its parent.
 *
 * @remarks
 * Declare a controller by decorating a class with `HttpController()`. At
 * run time, get it from `document.getHttpApi().findController()`.
 */
export interface HttpController extends HttpControllerClass {}

export const HttpController = function (
  this: HttpController | void,
  ...args: any[]
) {
  // ClassDecorator
  if (!this) return HttpController[DECORATOR].apply(undefined, args);

  // Constructor
  const [owner, initArgs] = args as [
    HttpApi | HttpController,
    HttpController.InitArguments,
  ];
  DocumentElement.call(this, owner);
  if (!CLASS_NAME_PATTERN.test(initArgs.name))
    throw new TypeError(`Invalid resource name (${initArgs.name})`);
  const _this = asMutable(this);
  _this.kind = OpraSchema.HttpController.Kind;
  _this.types = _this.node[kDataTypeMap] = new DataTypeMap();
  _this.operations = new ResponsiveMap();
  _this.controllers = new ResponsiveMap();
  _this.parameters = [];
  _this.name = initArgs.name;
  _this.description = initArgs.description;
  _this.docKey = initArgs.docKey;
  _this.sections = initArgs.sections ? [...initArgs.sections] : undefined;
  _this.path = initArgs.path ?? initArgs.name;
  _this.instance = initArgs.instance;
  _this.ctor = initArgs.ctor;
  (_this as any)._controllerReverseMap = new WeakMap();
  (_this as any)._initialize?.(initArgs);
} as HttpControllerStatic;

class HttpControllerClass extends DocumentElement {
  declare protected _controllerReverseMap: WeakMap<Type, HttpController | null>;

  protected get docKeySegment(): string[] {
    return ['controllers', this.docKey || this.name];
  }

  /**
   * Always `'HttpController'`.
   */
  declare readonly kind: OpraSchema.HttpController.Kind;
  /**
   * The controller name.
   */
  declare readonly name: string;
  /**
   * A description of the controller.
   */
  declare description?: string;
  /**
   * What this controller's operations belong to unless they say
   * otherwise — see `HttpOperation#sections`, which is where the
   * inheritance is actually resolved.
   */
  declare sections?: string[];
  /**
   * The path of the controller, relative to its parent. Defaults to the
   * name.
   */
  declare path: string;
  /**
   * The controller instance whose methods handle the operations. It is set
   * by the platform adapter.
   */
  declare instance?: any;
  /**
   * The decorated controller class.
   */
  declare ctor?: Type;
  /**
   * Parameters shared by all operations of this controller and of its
   * nested controllers.
   */
  declare parameters: HttpParameter[];
  /**
   * The operations, keyed by name (case-insensitive).
   */
  declare operations: ResponsiveMap<HttpOperation>;
  /**
   * The nested controllers, keyed by name (case-insensitive).
   */
  declare controllers: ResponsiveMap<HttpController>;
  /**
   * The data types declared locally on this controller.
   */
  declare types: DataTypeMap;

  /**
   * Whether this controller is a root controller, that is, it has no parent controller.
   */
  get isRoot(): boolean {
    return !(this.owner instanceof HttpController);
  }

  /**
   * Finds a nested controller by its class, searching all levels.
   *
   * @param controller - The controller class.
   * @returns The controller, or `undefined` if not found.
   */
  findController(controller: Type): HttpController | undefined;
  /**
   * Finds a nested controller by its name, or by a path of names for nested
   * controllers (`'customers/addresses'`; a leading `/` is ignored). Names
   * are matched case-insensitively.
   *
   * @param resourcePath - The name or name path.
   * @returns The controller, or `undefined` if not found.
   */
  findController(resourcePath: string): HttpController | undefined;
  findController(arg0: string | Type): HttpController | undefined {
    if (typeof arg0 === 'function') {
      /* Check for cached mapping */
      let controller = this._controllerReverseMap.get(arg0);
      if (controller != null) return controller;
      /* Lookup for ctor in all controllers */
      for (const c of this.controllers.values()) {
        if (c.ctor === arg0) {
          this._controllerReverseMap.set(arg0, c);
          return c;
        }
        if (c.controllers.size) {
          controller = c.findController(arg0);
          if (controller) {
            this._controllerReverseMap.set(arg0, controller);
            return controller;
          }
        }
      }
      this._controllerReverseMap.set(arg0, null);
      return;
    }
    if (arg0.startsWith('/')) arg0 = arg0.substring(1);
    if (arg0.includes('/')) {
      const a = arg0.split('/');
      let r: HttpController | undefined = this;
      while (r && a.length > 0) {
        r = r.controllers.get(a.shift()!);
      }
      return r;
    }
    return this.controllers.get(arg0);
  }

  /**
   * Finds a parameter declared on this controller or on a parent
   * controller. String names are matched case-insensitively; a parameter
   * with a `RegExp` name matches every name the pattern accepts.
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
    if (
      this.node.parent &&
      this.node.parent.element instanceof HttpController
    ) {
      return this.node.parent.element.findParameter(paramName, location);
    }
  }

  /**
   * Returns the full path of the controller: the paths of its parent
   * controllers and its own, joined from `/`. The `url` of the `HttpApi` is
   * not included.
   *
   * @example
   * ```ts
   * // A "addresses" controller nested in "customers"
   * addressesController.getFullUrl(); // '/customers/addresses'
   * ```
   */
  getFullUrl(): string {
    return nodePath.posix.join(
      this.owner instanceof HttpController ? this.owner.getFullUrl() : '/',
      this.path,
    );
  }

  toString(): string {
    return `[HttpController ${this.name}]`;
  }

  /**
   * Exports the controller as a plain schema object, with its operations,
   * nested controllers, types and parameters.
   *
   * @param options - Export options.
   */
  toJSON(options?: ApiDocument.ExportOptions): OpraSchema.HttpController {
    const out = applyTranslations(
      this,
      omitUndefined<OpraSchema.HttpController>({
        kind: this.kind,
        description: this.description,
        sections: this.sections,
        path: this.path,
      }),
      options,
      ['description'],
    );
    if (this.operations.size) {
      out.operations = {};
      for (const v of this.operations.values()) {
        out.operations[v.name] = v.toJSON(options);
      }
    }
    if (this.controllers.size) {
      out.controllers = {};
      for (const v of this.controllers.values()) {
        out.controllers[v.name] = v.toJSON(options);
      }
    }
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
    return out;
  }

  protected [nodeInspectCustom](): string {
    return `[${colorFgYellow}HttpController${colorFgMagenta + this.name + colorReset}]`;
  }
}

HttpController.prototype = HttpControllerClass.prototype;
Object.assign(HttpController, HttpControllerDecoratorFactory);
HttpController[DECORATOR] = HttpControllerDecoratorFactory;
