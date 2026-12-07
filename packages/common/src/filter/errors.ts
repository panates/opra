/**
 * Thrown by `OpraFilter.parse()` when the text is not a valid filter. The message gives the
 * position (`at column: n`, or `at line: n column: n` for multi-line text), and `errors` holds
 * one {@link FilterParseError} with the same position as numbers.
 */
export class SyntaxError extends TypeError {}

/**
 * Thrown while a filter is parsed when a literal has an invalid value, such as a number, date,
 * time or date-time that cannot be read.
 */
export class FilterValidationError extends TypeError {
  constructor(message?: string | { message?: string }) {
    super(typeof message === 'string' ? message : message?.message);
    if (typeof message === 'object') Object.assign(this, message);
  }
}

/**
 * One parse problem of a filter text, listed in the `errors` of a {@link SyntaxError}.
 */
export class FilterParseError extends Error {
  /** The line of the problem, counted from 1. */
  declare line: number;
  /** The column of the problem, counted from 0. */
  declare column: number;

  constructor(
    message: string,
    args: {
      line: number;
      column: number;
    },
  ) {
    super(message);
    Object.assign(this, args);
  }
}
