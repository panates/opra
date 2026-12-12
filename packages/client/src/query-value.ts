/**
 * Converts a value to the text of a query parameter, as the OPRA server reads it: a `Date` as an
 * ISO string, an array as its items joined with commas, any other object as JSON.
 *
 * @param value - The value.
 * @returns The text, or `undefined` for `null` and `undefined`.
 */
export function toQueryValue(value: any): string | undefined {
  if (value == null) return undefined;
  if (Array.isArray(value)) {
    return value
      .filter(v => v != null)
      .map(v => toQueryValue(v))
      .join(',');
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * Sets query parameters on `target`. A `null` or `undefined` value removes the parameter.
 *
 * @param target - The parameters to change.
 * @param params - A `URLSearchParams`, a `Map` or a plain object.
 */
export function setQueryParams(target: URLSearchParams, params: any): void {
  const set = (k: any, v: any) => {
    const s = toQueryValue(v);
    if (s === undefined) target.delete(String(k));
    else target.set(String(k), s);
  };
  if (typeof params.forEach === 'function')
    params.forEach((v: any, k: any) => set(k, v));
  else Object.entries(params).forEach(([k, v]) => set(k, v));
}
