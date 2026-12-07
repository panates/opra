/**
 * A range of HTTP status codes. Both ends are included.
 */
export interface HttpStatusRange {
  /** The first status code of the range. */
  start: number;
  /** The last status code of the range. */
  end: number;
}
