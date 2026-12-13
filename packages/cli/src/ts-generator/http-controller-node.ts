export const httpControllerNodeScript = `import { kClient, OpraHttpClient } from '@opra/client';

const PARAM_PATTERN = /:(\\w+)/g;

export class HttpControllerNode {
  readonly [kClient]: OpraHttpClient;

  constructor(client: OpraHttpClient) {
    this[kClient] = client;
  }

  /**
   * Puts the path parameters into the URL, encoded.
   */
  protected _prepareUrl(url: string, params: Record<string, any>): string {
    return url.replace(PARAM_PATTERN, (_s, name: string) => {
      const value = params[name];
      return value == null ? '' : encodeURIComponent(String(value));
    });
  }

  /**
   * Returns a copy of the object without its null and undefined values.
   */
  protected _compact<T extends object>(obj?: T): T | undefined {
    if (!obj) return obj;
    const out: any = {};
    for (const [k, v] of Object.entries(obj)) if (v != null) out[k] = v;
    return out;
  }

  /**
   * Joins an array parameter with the separator the server expects.
   */
  protected _joinArray(value: any, separator: string): any {
    return Array.isArray(value) ? value.join(separator) : value;
  }
}
`;
