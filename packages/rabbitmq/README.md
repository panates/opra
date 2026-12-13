<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/rabbitmq

Standalone RabbitMQ transport adapter for the OPRA framework

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Standalone RabbitMQ transport adapter for the [OPRA](https://oprajs.com) framework. Handle queue messages with OPRA's operation model — validation, content-type parsing, and routing included.

## Features

- **`RabbitmqAdapter`** — Platform adapter for RabbitMQ connection and queue subscription management
- **`RabbitmqContext`** — Per-message context with typed access to queue, consumer, content, headers, and reply function
- Content-type aware message parsing (JSON, plain text, binary)
- Content encodings: gzip, deflate, brotli (`br`) and base64
- Queue configuration and dead-letter exchange support

## Installation

```bash
npm install @opra/rabbitmq
```

## Usage

```typescript
import { RabbitmqAdapter } from '@opra/rabbitmq';

const adapter = new RabbitmqAdapter(apiDocument, {
  connection: 'amqp://guest:guest@localhost:5672', // or a list of URLs, or connection options
});

await adapter.start();
```

> For NestJS integration use [`@opra/nestjs-rabbitmq`](../nestjs-rabbitmq).

[`@opra/rabbitmq-client`](../rabbitmq-client) publishes messages to the operations of this adapter.

## Responses

An operation that declares a response always sends it, or an error:

- A message with `replyTo`, such as one sent by `request()` of
  [`@opra/rabbitmq-client`](../rabbitmq-client), gets it as the reply. Any operation replies
  to such a message; one that declares no response replies with an empty body, or with its
  errors.
- Every other message gets it on the queues of the response's `channel`, through the default
  exchange. The adapter declares those queues (durable) before their first message, since the
  default exchange drops a message to a queue that does not exist.
- Without a `channel`, only a message with `replyTo` gets a response. A `channel` pattern
  (`RegExp`) names no queue, and `start()` throws before connecting.

The response is the handler's result, encoded as the response type without its write-only
fields: a string goes as `text/plain`, other values as JSON, `undefined` as an empty body, an
`OperationResult` as its `payload`. The handler sets the response headers in
`context.responseHeaders`, encoded with the declared header types. When the handler throws,
the payload can not be decoded, an `OperationResult` has errors or a `required` response header
is missing (or `null`), the response is an error: the `opra-error: 'true'` header
(`RabbitmqAdapter.ErrorHeader`) and an `{ "errors": [...] }` body. A handler that replies itself with `context.reply()` gets no
second reply.

## Node Compatibility

- node >= 20.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/rabbitmq
[npm-url]: https://npmjs.org/package/@opra/rabbitmq
[downloads-image]: https://img.shields.io/npm/dm/@opra/rabbitmq.svg
[downloads-url]: https://npmjs.org/package/@opra/rabbitmq
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
