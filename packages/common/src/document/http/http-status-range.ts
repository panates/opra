import { OpraSchema } from '../../schema/index.js';

const STATUS_RANGE_PATTERN = /^([1-6]\d{2})(?:-([1-6]\d{2}))?$/;

/**
 * An inclusive range of HTTP status codes, such as `200-299`. A single
 * status code is a range whose `start` and `end` are equal.
 */
export class HttpStatusRange {
  /**
   * The first status code of the range.
   */
  start: number = 0;
  /**
   * The last status code of the range (inclusive).
   */
  end: number = 0;

  /**
   * Creates a range from a string: a single code (`'404'`) or a range
   * (`'400-499'`). Codes must be between 100 and 699.
   *
   * @param value - The string.
   * @throws `TypeError` if the string is not a valid code or range. Forms
   *   such as `'2xx'` are not accepted.
   */
  constructor(value: string);
  /**
   * Creates a range from numbers.
   *
   * @param start - The first status code.
   * @param end - The last status code. Defaults to `start`.
   */
  constructor(start: number, end?: number);
  /**
   * Creates a range from an object with `start` and `end`.
   *
   * @param init - The object.
   */
  constructor(init: Pick<HttpStatusRange, 'start' | 'end'>);
  constructor(arg0: any, arg1?: number) {
    if (arg0 && typeof arg0 === 'object') {
      this.start = arg0.start || 0;
      this.end = arg0.end || 0;
    }
    if (typeof arg0 === 'number') {
      this.start = arg0;
      this.end = arg1 || this.start;
    }
    if (typeof arg0 === 'string') {
      const m = STATUS_RANGE_PATTERN.exec(arg0);
      if (!m) throw new TypeError(`"${arg0}" is not a valid Status Code range`);
      this.start = parseInt(m[1], 10);
      this.end = m[2] ? parseInt(m[2], 10) : this.start;
    }
  }

  /**
   * Returns whether the status code is in the range.
   *
   * @param statusCode - The status code.
   */
  includes(statusCode: number): boolean {
    return statusCode >= this.start && statusCode <= this.end;
  }

  /**
   * Returns whether the range overlaps the range from `start` to `end`.
   *
   * @param start - The first code of the other range.
   * @param end - The last code of the other range.
   */
  intersects(start: number, end: number): boolean {
    return end >= this.start && start <= this.end;
  }

  /**
   * Returns `'404'` for a single code, or `'400-499'` for a range.
   */
  toString(): string {
    if (this.start === this.end) return String(this.start);
    return String(this.start) + '-' + String(this.end);
  }

  /**
   * Returns the status code as a number for a single code, otherwise a
   * `{ start, end }` object.
   */
  toJSON(): OpraSchema.HttpStatusRange | number {
    return !this.end || this.start === this.end
      ? this.start
      : { start: this.start, end: this.end };
  }
}
