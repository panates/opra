import type { estypes } from '@elastic/elasticsearch';
import { OpraFilter } from '@opra/common';
import type { ExecutionContext } from '@opra/core';
import type { HttpContext } from '@opra/http';
import _prepareFilter from './adapter-utils/prepare-filter.js';
import _preparePatch from './adapter-utils/prepare-patch.js';
import _prepareProjection from './adapter-utils/prepare-projection.js';
import _prepareSort from './adapter-utils/prepare-sort.js';

/**
 * Types and helpers that connect OPRA requests, filters, projections and sort
 * orders to Elasticsearch.
 */
export namespace ElasticAdapter {
  /**
   * The filter forms the Elastic services accept:
   *
   * - an Elasticsearch query object (`QueryDslQueryContainer`);
   * - an OPRA filter string, such as `'status="active" and age>=18'`;
   * - a parsed `OpraFilter.Expression`;
   * - `undefined`, for no filter.
   *
   * @example
   * ```ts
   * await service.findMany({ filter: { term: { status: 'active' } } });
   * await service.findMany({ filter: 'status="active" and age>=18' });
   * ```
   */
  export type FilterInput =
    OpraFilter.Expression | estypes.QueryDslQueryContainer | string | undefined;

  /**
   * Converts a filter input, or an array of them, into an Elasticsearch
   * query. A string is parsed as an OPRA filter. Empty entries are skipped and
   * several filters are combined in a `bool.must` query.
   *
   * @param filters - A `FilterInput` or an array of them.
   * @returns The Elasticsearch query, or `undefined` if no filter is given.
   */
  export const prepareFilter = _prepareFilter;
  /**
   * Converts a patch document into a painless script that applies it, as
   * used by update-by-query. A `null` value removes the field. A nested object
   * is merged field by field, unless its key starts with `*`, in which case
   * the field is replaced as a whole.
   *
   * @param doc - The patch document.
   * @returns The Elasticsearch script.
   */
  export const preparePatch = _preparePatch;
  /**
   * Converts an OPRA fields projection into an Elasticsearch `_source` filter
   * with `includes` and `excludes`.
   *
   * @param dataType - The complex type of the documents.
   * @param projection - The fields projection, as a string or an array.
   * @param scope - The scope used to select the fields.
   * @returns The `_source` filter, or `undefined` if every field is returned.
   */
  export const prepareProjection = _prepareProjection;
  /**
   * Converts OPRA sort fields into an Elasticsearch sort array. A leading `-`
   * sorts descending; no prefix or `+` sorts ascending.
   *
   * @param sort - The sort fields.
   * @returns The Elasticsearch sort array, or `undefined` if none is given.
   *
   * @example
   * ```ts
   * ElasticAdapter.prepareSort(['-createdAt', 'name']);
   * // [{ createdAt: { order: 'desc' } }, { name: { order: 'asc' } }]
   * ```
   */
  export const prepareSort = _prepareSort;

  /**
   * A request that `parseRequest` has transformed into an Elastic service
   * call.
   */
  export interface TransformedRequest {
    /** The service method to call. */
    method:
      | 'create'
      | 'delete'
      | 'deleteMany'
      | 'get'
      | 'replace'
      | 'findMany'
      | 'update'
      | 'updateMany';
    /** The id of the target document, for operations on one document. */
    key?: any;
    /** The request body, for create, replace and update operations. */
    data?: any;
    /**
     * The options for the service method, such as `filter`, `projection`,
     * `sort`, `limit` and `skip`.
     */
    options: any;
  }

  /**
   * Parses the execution context and transforms it into an `ElasticAdapter.TransformedRequest`.
   *
   * @remarks
   * Supports the `Entity.Create`, `Entity.Get`, `Entity.FindMany`,
   * `Entity.Update`, `Entity.UpdateMany`, `Entity.Delete`, `Entity.DeleteMany`
   * and `Entity.Replace` operations. For `Entity.FindMany` the projection,
   * sort and limit fall back to the operation's defaults, and the limit to 10
   * when the operation has none.
   *
   * @param context - The execution context to parse.
   * @returns A promise that resolves to the transformed request.
   * @throws {@link TypeError} if the context is not an `HttpContext`.
   * @throws {@link Error} if the operation is not compatible with the Elastic adapter.
   */
  export async function parseRequest(
    context: ExecutionContext,
  ): Promise<TransformedRequest> {
    if (context.transport !== 'http') {
      throw new TypeError('ElasticAdapter can parse only HttpContext');
    }
    const ctx = context as HttpContext;
    const { __oprDef } = ctx;
    if (
      __oprDef?.composition?.startsWith('Entity.') &&
      __oprDef.compositionOptions?.type
    ) {
      const controller = __oprDef.owner;
      switch (__oprDef.composition) {
        case 'Entity.Create': {
          const data = await ctx.getBody<any>();
          const options = {
            projection: ctx.queryParams.projection,
          };
          return {
            method: 'create',
            data,
            options,
          } satisfies TransformedRequest;
        }
        case 'Entity.Delete': {
          const keyParam =
            __oprDef.parameters.find(p => p.keyParam) ||
            controller.parameters.find(p => p.keyParam);
          const key = keyParam && ctx.pathParams[String(keyParam.name)];
          const options = {
            filter: ctx.queryParams.filter,
          };
          return {
            method: 'delete',
            key,
            options,
          } satisfies TransformedRequest;
        }
        case 'Entity.DeleteMany': {
          const options = {
            filter: ctx.queryParams.filter,
          };
          return { method: 'deleteMany', options } satisfies TransformedRequest;
        }
        case 'Entity.FindMany': {
          const options = {
            filter: ctx.queryParams.filter,
            // The operation's declared defaults apply when the request gives none - as in the
            // SQB and Mongo adapters. Without them, an operation's `defaultSort` was silently
            // ignored and its `defaultLimit` never applied.
            projection:
              ctx.queryParams.projection ||
              __oprDef.compositionOptions.defaultProjection,
            count: ctx.queryParams.count,
            // A list request is always paged. The service applies no limit of its own any more,
            // so an operation that declares no `defaultLimit` falls back to the page size the
            // service used to impose.
            limit:
              ctx.queryParams.limit ||
              __oprDef.compositionOptions.defaultLimit ||
              10,
            skip: ctx.queryParams.skip,
            sort:
              ctx.queryParams.sort || __oprDef.compositionOptions.defaultSort,
          };
          return { method: 'findMany', options } satisfies TransformedRequest;
        }
        case 'Entity.Get': {
          const keyParam =
            __oprDef.parameters.find(p => p.keyParam) ||
            controller.parameters.find(p => p.keyParam);
          const key = keyParam && ctx.pathParams[String(keyParam.name)];
          const options = {
            projection: ctx.queryParams.projection,
            filter: ctx.queryParams.filter,
          };
          return { method: 'get', key, options } satisfies TransformedRequest;
        }
        case 'Entity.Replace': {
          const data = await ctx.getBody<any>();
          const keyParam =
            __oprDef.parameters.find(p => p.keyParam) ||
            controller.parameters.find(p => p.keyParam);
          const key = keyParam && ctx.pathParams[String(keyParam.name)];
          const options = {
            projection: ctx.queryParams.projection,
            filter: ctx.queryParams.filter,
          };
          return {
            method: 'replace',
            key,
            data,
            options,
          } satisfies TransformedRequest;
        }
        case 'Entity.Update': {
          const data = await ctx.getBody<any>();
          const keyParam =
            __oprDef.parameters.find(p => p.keyParam) ||
            controller.parameters.find(p => p.keyParam);
          const key = keyParam && ctx.pathParams[String(keyParam.name)];
          const options = {
            projection: ctx.queryParams.projection,
            filter: ctx.queryParams.filter,
          };
          return {
            method: 'update',
            key,
            data,
            options,
          } satisfies TransformedRequest;
        }
        case 'Entity.UpdateMany': {
          const data = await ctx.getBody<any>();
          const options = {
            filter: ctx.queryParams.filter,
          };
          return {
            method: 'updateMany',
            data,
            options,
          } satisfies TransformedRequest;
        }
        default:
          break;
      }
    }
    throw new Error(`This operation is not compatible to Elastic adapter`);
  }
}
