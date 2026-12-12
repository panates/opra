<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/http

Standalone HTTP server adapter for the OPRA framework

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Standalone HTTP server adapter for the [OPRA](https://oprajs.com) framework. Plug your existing Express (or any compatible) application into OPRA with minimal setup.

## Features

- **`HttpAdapter`** — Abstract base for all HTTP platform adapters
- **`ExpressAdapter`** — Drop-in Express.js integration
- **`HttpHandler`** — Full request lifecycle: parsing, validation, routing, response
- **`HttpContext`** — Per-request context with typed access to params, headers, and body
- **Interceptors** — Middleware pipeline at the adapter level

## Installation

```bash
npm install @opra/http
```

## Usage

```typescript
import express from 'express';
import { ExpressAdapter } from '@opra/http';

const app = express();

const adapter = new ExpressAdapter(app, apiDocument, {
  basePath: '/api/v1',
});

await adapter.initialize();

app.listen(3000);
```

## Publishing the schemas of other APIs

An adapter publishes its document at `GET $schema`. A server often runs other APIs too (Kafka,
RabbitMQ, Socket.IO) that have no HTTP endpoint of their own. Put their documents in an
`ApiCatalog` of `@opra/core` and give it to the adapter:

```typescript
import { ApiCatalog } from '@opra/core';

const catalog = new ApiCatalog();
catalog.register(kafkaAdapter.document, { scope: kafkaAdapter.scope });
new ExpressAdapter(app, apiDocument, { catalog });
```

`ExpressAdapter` adds its own API to the catalog (and takes it out on `close()`) and serves:

- `GET $apis`: the list of the APIs, each with its name, transport, platform, title, version and
  description, and the URL of its schema.
- `GET $schema/{name}`: the schema of an API, in the scope it was registered with. `?id=` and
  `?lang=` work as on `$schema`. An unknown name answers 404, an unknown `id` 400.

`GET $schema` still serves the adapter's own document. With `schema: false` none of them is
served. The constructor throws a `TypeError` when the catalog holds another API of the same name.

A server without an `ExpressAdapter` (one that listens on HTTP only for health checks) can serve
the same routes with `createApiCatalogHandler(catalog)`, as Express middleware or as a
`node:http` request listener. There `GET $schema` serves the only API of a catalog that holds
one; with more, it answers 404 and names them.

## Node Compatibility

- node >= 20.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/http
[npm-url]: https://npmjs.org/package/@opra/http
[downloads-image]: https://img.shields.io/npm/dm/@opra/http.svg
[downloads-url]: https://npmjs.org/package/@opra/http
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
