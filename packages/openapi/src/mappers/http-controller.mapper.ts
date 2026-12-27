import type { HttpController, HttpParameter } from '@opra/common';
import type { OpenApiGenerateContext } from '../context.js';
import type { OpenApi } from '../types/openapi.types.js';
import { mapHttpOperation } from './http-operation.mapper.js';
import { mapHttpParameter } from './http-parameter.mapper.js';

/** OPRA path templates use Express-style `:name` tokens; OpenAPI uses
 * `{name}`. The literal `@` OPRA uses to join a collection path with its
 * key parameter (e.g. `Customers@:id`) is a real path character in both,
 * so it's left untouched. */
function toOpenApiPath(rawPath: string): string {
  return rawPath.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

/**
 * Walks a controller tree (including nested sub-controllers) and fills
 * `paths` with every operation's OpenAPI Path Item.
 *
 * `.PathParam()`/`.KeyParam()` declared on a controller (e.g. the `:id` in
 * `Customers@:id`) land on `HttpController.parameters`, not on each
 * operation — so they're threaded down through `inheritedParams` and
 * merged onto every operation under that controller (and its
 * sub-controllers), rather than being missed entirely.
 *
 * `qualifiedIds` is filled with the id each operation takes when its name
 * alone is not unique, see `makeOperationIdsUnique`.
 */
export function mapHttpControllers(
  controllers: Iterable<HttpController>,
  ctx: OpenApiGenerateContext,
  paths: Record<string, OpenApi.PathItemObject>,
  qualifiedIds: Map<OpenApi.OperationObject, string>,
  parentName = '',
  inheritedParams: HttpParameter[] = [],
): void {
  for (const controller of controllers) {
    const qualifiedName = parentName + controller.name + '_';
    const ownParams = [...inheritedParams, ...controller.parameters];

    for (const operation of controller.operations.values()) {
      const mapped = mapHttpOperation(operation, ctx);
      if (!mapped) continue;

      const controllerParams = ownParams
        .map(p => mapHttpParameter(p, ctx))
        .filter((p): p is OpenApi.ParameterObject => !!p);
      if (controllerParams.length) {
        const existing = new Set(
          (mapped.operation.parameters || []).map(p => `${p.in}:${p.name}`),
        );
        mapped.operation.parameters = [
          ...controllerParams.filter(p => !existing.has(`${p.in}:${p.name}`)),
          ...(mapped.operation.parameters || []),
        ];
      }

      const path = toOpenApiPath(operation.getFullUrl());
      const pathItem = (paths[path] ||= {});
      if (pathItem[mapped.method]) {
        ctx.warn(
          `Multiple operations resolve to "${mapped.method.toUpperCase()} ${path}" — ` +
            `the earlier one was overwritten`,
        );
      }
      pathItem[mapped.method] = mapped.operation;
      qualifiedIds.set(mapped.operation, qualifiedName + operation.name);
    }

    if (controller.controllers.size) {
      mapHttpControllers(
        controller.controllers.values(),
        ctx,
        paths,
        qualifiedIds,
        qualifiedName,
        ownParams,
      );
    }
  }
}

/**
 * Makes every `operationId` unique, as OpenAPI requires. An operation whose
 * name no other operation has keeps the name as its id. The ones that share a
 * name get the names of their controllers in front: `get` of `Customers`
 * becomes `Customers_get`, and of `Orders` nested in it
 * `Customers_Orders_get`.
 */
export function makeOperationIdsUnique(
  paths: Record<string, OpenApi.PathItemObject>,
  qualifiedIds: Map<OpenApi.OperationObject, string>,
): void {
  // Only what ended up in the document counts: an operation overwritten by a
  // later one at the same `METHOD /path` takes no id.
  const byName = new Map<string, OpenApi.OperationObject[]>();
  for (const pathItem of Object.values(paths)) {
    for (const operation of Object.values(pathItem)) {
      if (!qualifiedIds.has(operation)) continue;
      const name = operation.operationId!;
      const list = byName.get(name);
      if (list) list.push(operation);
      else byName.set(name, [operation]);
    }
  }
  const used = new Set<string>();
  for (const [name, list] of byName) if (list.length === 1) used.add(name);
  for (const list of byName.values()) {
    if (list.length === 1) continue;
    for (const operation of list) {
      const base = qualifiedIds.get(operation)!;
      let id = base;
      let i = 1;
      while (used.has(id)) id = `${base}${++i}`;
      used.add(id);
      operation.operationId = id;
    }
  }
}
