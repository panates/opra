import type { IncomingMessage, ServerResponse } from 'node:http';
import { MimeTypes } from '@opra/common';
import type { ApiCatalog } from '@opra/core';

/**
 * Creates a request handler that publishes the schemas of an {@link ApiCatalog}, for a server
 * that has no `HttpAdapter`, such as one that runs only Kafka or RabbitMQ APIs and listens on
 * HTTP for health checks.
 *
 * @remarks
 * The handler serves, relative to where it is mounted:
 *
 * - `GET $apis`: the list of the APIs, as `HttpAdapter.sendApiList()` sends it.
 * - `GET $schema/{name}`: the schema of an API, with `?id=` and `?lang=`.
 * - `GET $schema`: the schema of the only API, when the catalog has one; otherwise
 *   `404 Not Found`, naming the APIs.
 *
 * Any other request is passed to `next` when one is given, and answered `404 Not Found`
 * otherwise. It works as Express middleware and as a plain `node:http` request listener; on
 * Fastify, mount it with `@fastify/middie`.
 *
 * @param catalog - The APIs to publish.
 * @returns The handler.
 *
 * @example
 * ```ts
 * const catalog = new ApiCatalog();
 * catalog.register(kafkaAdapter.document, { scope: kafkaAdapter.scope });
 * app.use(createApiCatalogHandler(catalog));
 * ```
 */
export function createApiCatalogHandler(catalog: ApiCatalog) {
  return (
    req: IncomingMessage,
    res: ServerResponse,
    next?: (error?: any) => void,
  ): void => {
    const url = new URL(req.url || '/', 'http://tempuri.org');
    const match = /(?:^|\/)\$(apis|schema)(?:\/([^/]+))?\/?$/.exec(
      url.pathname,
    );
    if (!match || (req.method !== 'GET' && req.method !== 'HEAD')) {
      if (next) return next();
      return sendError(res, 404, 'Not found');
    }
    const lang = url.searchParams.get('lang') || undefined;
    if (match[1] === 'apis') {
      if (match[2]) {
        if (next) return next();
        return sendError(res, 404, 'Not found');
      }
      const apis = catalog.list(lang).map(api => ({
        ...api,
        schema: '$schema/' + encodeURIComponent(api.name),
      }));
      return sendJson(res, JSON.stringify({ apis }));
    }
    let name: string;
    try {
      name = match[2] ? decodeURIComponent(match[2]) : '';
    } catch {
      return sendError(res, 400, 'Invalid API name');
    }
    if (!name) {
      const apis = catalog.list();
      if (apis.length !== 1) {
        return sendError(
          res,
          404,
          'Name the API: $schema/{name}. Published APIs: ' +
            (apis.map(x => x.name).join(', ') || 'none'),
        );
      }
      name = apis[0].name;
    }
    let text: string | undefined;
    try {
      text = catalog.exportSchema(name, {
        id: url.searchParams.get('id') || undefined,
        lang,
      });
    } catch (e: any) {
      return sendError(res, 400, e.message);
    }
    if (text === undefined)
      return sendError(res, 404, `No API named "${name}" is published`);
    sendJson(res, text);
  };
}

function sendJson(res: ServerResponse, text: string) {
  res.statusCode = 200;
  res.setHeader('content-type', MimeTypes.json);
  res.end(text);
}

/** Answers with the error body Opra uses: `{ errors: [{ message }] }`. */
function sendError(res: ServerResponse, status: number, message: string) {
  res.statusCode = status;
  res.setHeader('content-type', MimeTypes.opra_response_json);
  res.end(JSON.stringify({ errors: [{ message }] }));
}
