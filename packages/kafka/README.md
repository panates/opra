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

## Replies

A message with the `opra-reply-to` header, such as one sent by `request()` of
[`@opra/kafka-client`](../kafka-client), gets a reply on the topic the header names when its
operation declares a response. The reply carries the request's `opra-correlation-id` header,
and its value is JSON:

- The handler's result, encoded as the operation's response type without its write-only fields.
  `undefined` gives a message without a value. For an `OperationResult`, its `payload`.
- When the handler throws, the payload can not be decoded or an `OperationResult` has errors,
  an error reply: the `opra-error: true` header (`KafkaAdapter.ErrorHeader`) and an
  `{ "errors": [...] }` value.

The adapter writes replies with a producer it creates from `client` on the first reply. A
message without `opra-reply-to`, or one whose operation declares no response, gets no reply;
the handler's result is ignored. Every consumer group of a topic reads a request, so when two
operations with a response consume the same topic, the requester takes the first reply. The two
headers are left out of `context.headers`; `context.rawMessage` has them.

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
