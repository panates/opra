<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/kafka

Standalone Kafka transport adapter for the OPRA framework

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Standalone Kafka transport adapter for the [OPRA](https://oprajs.com) framework. Define message queue operations with the same decorator-driven model used for HTTP — no separate consumer/handler boilerplate.

## Features

- **`KafkaAdapter`** — Platform adapter managing Kafka consumer groups and message routing
- **`KafkaContext`** — Per-message context with typed access to topic, key, payload, partition, and headers
- Consumer group configuration with session timeouts and concurrency settings
- Seamless integration with OPRA's `@MQOperation` decorators and validation pipeline

## Installation

```bash
npm install @opra/kafka
```

## Usage

```typescript
import { KafkaAdapter } from '@opra/kafka';

const adapter = new KafkaAdapter(apiDocument, {
  client: {
    clientId: 'my-service',
    bootstrapBrokers: ['localhost:9092'],
  },
  consumers: {
    'my-group': { sessionTimeout: 30000 },
  },
});

await adapter.initialize();
await adapter.start();
```

> For NestJS integration use [`@opra/nestjs-kafka`](../nestjs-kafka).

[`@opra/kafka-client`](../kafka-client) publishes messages to the operations of this adapter.

## Responses

An operation that declares a response always sends it, or an error:

- A request with the `opra-reply-to` header, such as one sent by `request()` of
  [`@opra/kafka-client`](../kafka-client), gets the response on the topic the header names,
  with the request's `opra-correlation-id` header. Its value is always JSON.
- Every other message gets it on the response's `channel` topics, written as
  `OpraKafkaClient.publish()` writes a message: a string as it is, anything else as JSON. Its
  key is the message's key unless the handler sets `context.responseKey`.
- Without a `channel`, only a request gets a response. A `channel` pattern (`RegExp`) names no
  topic to write to: `start()` (and `initialize()`) throws before contacting the broker.

The response is the handler's result, encoded as the response type without its write-only
fields: `undefined` gives a message without a value, an `OperationResult` its `payload`. The
handler sets the response headers in `context.responseHeaders`, encoded with the declared
header types. When the handler throws, the payload can not be decoded, an `OperationResult` has
errors or a `required` response header is missing (or `null`), the response is an error: the
`opra-error: true` header (`KafkaAdapter.ErrorHeader`) and an `{ "errors": [...] }` value. An
error response keeps the key of the message and has none of `context.responseKey` and
`context.responseHeaders`.

The adapter writes responses with a producer it creates from `client` on first use. An
operation without a response answers a request with a message without a value, or with its
errors, so `request()` does not wait for nothing; it sends nothing to any other message. Every consumer group of a topic reads a
request, so when two operations with a response consume the same topic, the requester takes the
first reply. The two request headers are left out of `context.headers`; `context.rawMessage`
has them.

## Node Compatibility

- node >= 20.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/kafka
[npm-url]: https://npmjs.org/package/@opra/kafka
[downloads-image]: https://img.shields.io/npm/dm/@opra/kafka.svg
[downloads-url]: https://npmjs.org/package/@opra/kafka
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
