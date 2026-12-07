import {
  ArithmeticExpression,
  ArrayExpression,
  BooleanLiteral,
  ComparisonExpression,
  type ComparisonOperator,
  DateLiteral,
  Expression,
  LogicalExpression,
  NullLiteral,
  NumberLiteral,
  ParenthesizedExpression,
  QualifiedIdentifier,
  StringLiteral,
  TimeLiteral,
} from './ast/index.js';

type _EntryValue =
  Expression | string | number | bigint | boolean | null | Date;
/**
 * A value accepted by the builder functions: an AST expression, a JavaScript
 * value that becomes a literal, or an array of these. Strings become string
 * literals, numbers and bigints number literals, booleans boolean literals,
 * `null` the null literal, `Date` objects date literals, and
 * arrays array expressions.
 */
export type EntryValue = _EntryValue | _EntryValue[];

/**
 * Creates an `or` expression of the given expressions.
 *
 * @param items - The expressions to combine.
 * @returns The logical expression.
 */
export function $or(...items: Expression[]): LogicalExpression {
  return new LogicalExpression({ op: 'or', items });
}

/**
 * Creates an `and` expression of the given expressions.
 *
 * @param items - The expressions to combine.
 * @returns The logical expression.
 */
export function $and(...items: Expression[]): LogicalExpression {
  return new LogicalExpression({ op: 'and', items });
}

/**
 * Creates a date literal.
 *
 * @param v - The date as a string, such as `'2024-01-31'` or
 *   `'2024-01-31T10:30:00Z'`.
 * @returns The date literal.
 * @throws `FilterValidationError` when `v` is not a valid date.
 */
export function $date(v: string): DateLiteral {
  return new DateLiteral(v);
}

/**
 * Creates a time literal.
 *
 * @param v - The time as a string in `HH:mm`, `HH:mm:ss` or `HH:mm:ss.SSS`
 *   form.
 * @returns The time literal.
 * @throws `FilterValidationError` when `v` is not a valid time.
 */
export function $time(v: string): TimeLiteral {
  return new TimeLiteral(v);
}

/**
 * Creates a number literal.
 *
 * @remarks
 * A string with a decimal point is read with `parseFloat()`. Any other string
 * must be an integer; one too large for a number becomes a bigint.
 *
 * @param v - The number, or its text.
 * @returns The number literal.
 * @throws `FilterValidationError` when a string without a decimal point is not
 *   an integer.
 */
export function $number(v: string | number | bigint): NumberLiteral {
  return new NumberLiteral(v);
}

/**
 * Creates an array expression, for the right side of `in` and `!in`.
 *
 * @param items - The items. Each is converted as described for `EntryValue`.
 * @returns The array expression.
 */
export function $array(...items: EntryValue[]): ArrayExpression {
  return new ArrayExpression(items.map(wrapEntryValue));
}

/**
 * Creates a field reference (a qualified identifier), not a string literal.
 * Dots select nested fields, as in `'address.city'`.
 *
 * @remarks
 * The comparison builders read a string on the left side as a field name, but a
 * string on the right side as a string literal. Use `$field()` to compare a
 * field with another field.
 *
 * @param v - The field name.
 * @returns The qualified identifier.
 */
export function $field(v: string): QualifiedIdentifier {
  return new QualifiedIdentifier(v);
}

/**
 * Creates a `=` comparison: the left side is equal to the right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $eq(left: EntryValue, right: EntryValue): ComparisonExpression {
  return comparisonExpression('=', left, right);
}

/**
 * Creates a `!=` comparison: the left side is not equal to the right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $ne(left: EntryValue, right: EntryValue): ComparisonExpression {
  return comparisonExpression('!=', left, right);
}

/**
 * Creates a `>` comparison: the left side is greater than the right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $gt(left: EntryValue, right: EntryValue): ComparisonExpression {
  return comparisonExpression('>', left, right);
}

/**
 * Creates a `>=` comparison: the left side is greater than or equal to the right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $gte(
  left: EntryValue,
  right: EntryValue,
): ComparisonExpression {
  return comparisonExpression('>=', left, right);
}

/**
 * Creates a `<` comparison: the left side is less than the right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $lt(left: EntryValue, right: EntryValue): ComparisonExpression {
  return comparisonExpression('<', left, right);
}

/**
 * Creates a `<=` comparison: the left side is less than or equal to the right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $lte(
  left: EntryValue,
  right: EntryValue,
): ComparisonExpression {
  return comparisonExpression('<=', left, right);
}

/**
 * Creates an `in` comparison: the left side is one of the items of the right
 * side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $in(left: EntryValue, right: EntryValue): ComparisonExpression {
  return comparisonExpression('in', left, right);
}

/**
 * Creates a `!in` comparison: the left side is none of the items of the right
 * side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $notIn(
  left: EntryValue,
  right: EntryValue,
): ComparisonExpression {
  return comparisonExpression('!in', left, right);
}

/**
 * Creates a `like` comparison: the left side matches the pattern on the right
 * side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal and an array becomes an array expression; a string is a string literal.
 * @returns The comparison expression.
 */
export function $like(
  left: EntryValue,
  right: EntryValue,
): ComparisonExpression {
  return comparisonExpression('like', left, right);
}

/**
 * Creates a `!like` comparison: the left side does not match the pattern on the
 * right side.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal; a string is a string literal.
 * @returns The comparison expression.
 */
export function $notLike(
  left: _EntryValue,
  right: _EntryValue,
): ComparisonExpression {
  return comparisonExpression('!like', left, right);
}

/**
 * Creates an `ilike` comparison: the left side matches the pattern on the right
 * side, ignoring case.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal; a string is a string literal.
 * @returns The comparison expression.
 */
export function $ilike(
  left: _EntryValue,
  right: _EntryValue,
): ComparisonExpression {
  return comparisonExpression('ilike', left, right);
}

/**
 * Creates a `!ilike` comparison: the left side does not match the pattern on
 * the right side, ignoring case.
 *
 * @param left - The left side. A string is a field name; any other value is
 *   converted as described for `EntryValue`.
 * @param right - The right side, an expression or a value. A JavaScript value becomes a literal; a string is a string literal.
 * @returns The comparison expression.
 */
export function $notILike(
  left: _EntryValue,
  right: _EntryValue,
): ComparisonExpression {
  return comparisonExpression('!ilike', left, right);
}

/**
 * Wraps an expression in parentheses.
 *
 * @param expression - The expression to wrap.
 * @returns The parenthesized expression.
 */
export function $paren(expression: Expression): ParenthesizedExpression {
  return new ParenthesizedExpression(expression);
}

/**
 * The chainable arithmetic expression `$arithmetic()` returns. Each method appends one
 * operation and returns the same expression, so calls can be chained.
 */
export type MathExpression = ArithmeticExpression & {
  /** Appends `+ expression`. */
  add(expression: EntryValue): MathExpression;
  /** Appends `- expression`. */
  sub(expression: EntryValue): MathExpression;
  /** Appends `* expression`. */
  mul(expression: EntryValue): MathExpression;
  /** Appends `/ expression`. */
  div(expression: EntryValue): MathExpression;
};

/**
 * Creates an arithmetic expression that starts with `n`.
 *
 * @remarks
 * The result has chainable `add()`, `sub()`, `mul()` and `div()` methods. Each
 * appends an operation and returns the same expression. As in the other
 * builders, a string is a string literal, so use `$field()` for fields.
 *
 * @example
 * ```ts
 * const { $arithmetic, $field } = OpraFilter;
 * const total = $arithmetic($field('price')).mul($field('quantity')).add(5);
 * ```
 *
 * @param n - The first operand.
 * @returns The arithmetic expression.
 */
export function $arithmetic(n: EntryValue): MathExpression {
  const exp = new ArithmeticExpression() as any;
  exp.add = (expression: EntryValue): MathExpression => {
    exp.append('+', _wrapEntryValue(expression));
    return exp;
  };
  exp.sub = (expression: EntryValue): MathExpression => {
    exp.append('-', _wrapEntryValue(expression));
    return exp;
  };
  exp.mul = (expression: EntryValue): MathExpression => {
    exp.append('*', _wrapEntryValue(expression));
    return exp;
  };
  exp.div = (expression: EntryValue): MathExpression => {
    exp.append('/', _wrapEntryValue(expression));
    return exp;
  };
  exp.append('+', wrapEntryValue(n));
  return exp;
}

function comparisonExpression(
  op: ComparisonOperator,
  left: EntryValue,
  right: EntryValue,
): ComparisonExpression {
  const lex =
    typeof left === 'string'
      ? new QualifiedIdentifier(left)
      : wrapEntryValue(left);
  const rex = wrapEntryValue(right);
  return new ComparisonExpression({ op, left: lex, right: rex });
}

const wrapEntryValue = (v: EntryValue): Expression =>
  Array.isArray(v) ? $array(...v.map(_wrapEntryValue)) : _wrapEntryValue(v);

const _wrapEntryValue = (v: EntryValue): Expression => {
  if (v instanceof Expression) return v;
  if (typeof v === 'boolean') return new BooleanLiteral(v);
  if (typeof v === 'number' || typeof v === 'bigint')
    return new NumberLiteral(v);
  if (v == null) return new NullLiteral();
  if (v instanceof Date) return new DateLiteral(v);
  return new StringLiteral('' + v);
};
