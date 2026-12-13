export function parseRegExp(
  str: string,
  options?: {
    includeFlags?: string;
    excludeFlags?: string;
  },
): RegExp {
  const i = str.lastIndexOf('/');
  if (str.startsWith('/') && i) {
    const s = str.substring(1, i);
    let flags = str.substring(i + 1);
    if (options?.includeFlags) {
      for (const f of options.includeFlags) if (!flags.includes(f)) flags += f;
    }
    if (options?.excludeFlags) {
      for (const f of options.excludeFlags) flags = flags.replace(f, '');
    }
    return new RegExp(s, flags);
  }
  throw new TypeError(`"${str}" is not a valid RegExp string`);
}

/** A RegExp written as text: `/source/flags`. */
const REGEXP_TEXT_PATTERN = /^\/.+\/[dgimsuvy]*$/;

/**
 * Reads a channel of a schema back: a `/source/flags` text, as `RegExp.prototype.toJSON` writes
 * it (see `helpers/monkey-patches.ts`), becomes a `RegExp`; any other string stays. An array is
 * read item by item.
 *
 * @param value - A string, a `RegExp` or an array of them.
 */
export function patternFromJSON<
  T extends string | RegExp | (string | RegExp)[] | undefined,
>(value: T): T {
  if (Array.isArray(value)) return value.map(v => patternFromJSON(v)) as any;
  if (typeof value === 'string' && REGEXP_TEXT_PATTERN.test(value))
    return parseRegExp(value) as any;
  return value;
}
