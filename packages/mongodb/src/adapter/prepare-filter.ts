import { OpraFilter } from '@opra/common';
import mongodb from 'mongodb';
import type { MongoAdapter } from './mongo-adapter.js';

const opMap = {
  '=': '$eq',
  '!=': '$ne',
  '>': '$gt',
  '>=': '$gte',
  '<': '$lt',
  '<=': '$lte',
  in: '$in',
  '!in': '$nin',
};

/**
 * Prepares the MongoDB filter based on the provided filters and options.
 *
 * @param filters - The filter(s) to be applied. Can be a single filter or an array of filters.
 * @param options - Additional options.
 * @returns The prepared MongoDB filter, or `undefined` if no filters are provided.
 */
export default function prepareFilter<T = any>(
  filters: MongoAdapter.FilterInput<T> | MongoAdapter.FilterInput<T>[],
  options?: {
    fieldPrefix?: string;
  },
): mongodb.Filter<T> | undefined {
  const filtersArray = Array.isArray(filters) ? filters : [filters];
  if (!filtersArray.length) return {};
  let i = 0;
  const out: any = {};
  for (const filter of filtersArray) {
    if (!filter) continue;
    let x: any;
    if (typeof filter === 'string')
      x = prepareFilterAst(OpraFilter.parse(filter));
    else if (filter instanceof OpraFilter.Expression)
      x = prepareFilterAst(filter);
    else x = filter;
    if (Array.isArray(x)) x = { $and: x };
    // A shallow copy: the filters given, such as a service's documentFilter, are not changed
    x = { ...x };

    // Merge $and arrays. An $and of $ands is the same condition, so they can be joined.
    // An $or must not be joined that way: it is ANDed like any other key below, or a later
    // filter would widen an earlier one instead of narrowing it.
    if (x.$and) {
      out.$and = out.$and || [];
      out.$and.push(...x.$and);
      delete x.$and;
    }
    for (const k of Object.keys(x)) {
      // If result object has filter field we convert it to $and
      if (Object.prototype.hasOwnProperty.call(out, k)) {
        out.$and = out.$and || [];
        out.$and.push({ [k]: out[k] });
        out.$and.push({ [k]: x[k] });
        delete out[k];
        continue;
      }
      out[k] = x[k];
    }
    i++;
  }
  return i
    ? options?.fieldPrefix
      ? addPrefix(out, options.fieldPrefix)
      : out
    : undefined;
}

function addPrefix(source: any, prefix: string): any {
  if (typeof source !== 'object') return source;
  if (Array.isArray(source)) return source.map(v => addPrefix(v, prefix));
  const out: any = {};
  for (const [k, v] of Object.entries(source)) {
    if (k.startsWith('$')) out[k] = addPrefix(v, prefix);
    else out[prefix + k] = addPrefix(v, prefix);
  }
  return out;
}

function prepareFilterAst(
  ast: OpraFilter.Expression | undefined,
  negative?: boolean,
): any {
  if (!ast) return;

  if (ast instanceof OpraFilter.ArrayExpression) {
    return ast.items.map(x => prepareFilterAst(x, negative));
  }

  if (ast instanceof OpraFilter.NegativeExpression) {
    return prepareFilterAst(ast.expression, !negative);
  }

  if (ast instanceof OpraFilter.LogicalExpression) {
    const items = ast.items
      .map(x => prepareFilterAst(x, negative))
      .filter(x => x != null) as mongodb.Filter<any>[];
    // A negated group flips its operator (De Morgan): not (a or b) is (not a) and (not b)
    if ((ast.op === 'or') !== !!negative) return { $or: items };
    return { $and: items };
  }

  if (ast instanceof OpraFilter.ParenthesizedExpression) {
    return prepareFilterAst(ast.expression, negative);
  }

  if (ast instanceof OpraFilter.ComparisonExpression) {
    const left = prepareFilterAst(ast.left, negative);

    if (ast.right instanceof OpraFilter.QualifiedIdentifier) {
      const op = opMap[ast.op];
      if (op) return { $expr: { [op]: ['$' + left, '$' + ast.right.value] } };
      /* istanbul ignore next */
      throw new Error(`Invalid filter query.`);
    }

    let right = prepareFilterAst(ast.right);
    if (right == null) {
      const op =
        ast.op === '=' ? (negative ? '!=' : '=') : negative ? '=' : '!=';
      if (op === '=')
        return { $or: [{ [left]: null }, { [left]: { $exists: false } }] };
      // `$ne: null` also excludes documents that do not have the field
      if (op === '!=') return { [left]: { $ne: null } };
    }

    if (ast.prepare) {
      const x = ast.prepare({
        left,
        right,
        op: ast.op,
        adapter: 'mongodb',
      });
      if (x) return x;
    }

    const mngOp = opMap[ast.op];
    if (mngOp) {
      if (ast.op === 'in' || ast.op === '!in')
        right = Array.isArray(right) ? right : [right];
      if (ast.op === '=' && !negative) return { [left]: right };
      return { [left]: wrapNot({ [mngOp]: right }, negative) };
    }

    switch (ast.op) {
      case 'like':
        return {
          [left]: wrapNot(
            {
              $text: {
                $search: '\\"' + right.replace(/\\"/, '"') + '\\"',
                $caseSensitive: true,
              },
            },
            negative,
          ),
        };
      case 'ilike':
        return {
          [left]: wrapNot(
            {
              $text: {
                $search: '\\"' + right.replace(/\\"/, '"') + '\\"',
              },
            },
            negative,
          ),
        };
      case '!like':
        return {
          [left]: wrapNot(
            {
              $text: {
                $search: '\\"' + right.replace(/\\"/, '"') + '\\"',
                $caseSensitive: true,
              },
            },
            !negative,
          ),
        };
      case '!ilike':
        return {
          [left]: wrapNot(
            {
              $text: {
                $search: '\\"' + right.replace(/\\"/, '"') + '\\"',
              },
            },
            !negative,
          ),
        };
      default:
        break;
    }

    throw new Error(
      `Unimplemented ComparisonExpression operation (right side is ${ast.right.kind})`,
    );
  }

  if (
    ast instanceof OpraFilter.QualifiedIdentifier ||
    ast instanceof OpraFilter.Literal
  ) {
    return ast.value;
  }

  throw new Error(`${ast.kind} is not implemented yet`);
}

const wrapNot = (o: object, negative?: boolean) => (negative ? { $not: o } : o);
