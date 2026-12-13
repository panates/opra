<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/kafka-client

Client of OPRA message queue APIs served with @opra/kafka

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Client of message queue APIs served with [`@opra/kafka`](../kafka) for the
[OPRA](https://oprajs.com) framework: it publishes messages to the topics the API's operations
consume, and sends requests that wait for the operation's reply.

## Installation

```bash
npm install @opra/kafka-client
```

`@platformatic/kafka` comes with it.

## Usage

```typescript
import { OpraKafkaClient } from '@opra/kafka-client';

const client = new OpraKafkaClient({
  brokers: ['localhost:9092'],
  clientId: 'mail-service', // 'opra-client' by default
  producer: { acks: -1 }, // other options of the @platformatic/kafka producer
});

const result = await client.publish(
  'email-channel',
  { to: 'a@b.c', subject: 'Hello' },
  { key: 'mail-1', headers: { priority: 1 } },
);
console.log(result.offsets);

const reply = await client.request('mail-lookup', { id: 1 }, { timeout: 10_000 });

await client.close();
```

- Keys, values and headers are sent as strings, as `@opra/kafka` reads them: a string as it is,
  a `Date` as ISO text, anything else as JSON. An `undefined` payload sends a message with no
  value.
- Topics are created on first use unless `producer.autocreateTopics` is `false`.
- An error of the producer rejects with a `ClientError` of `@opra/client`, the error as `cause`.
- To share a producer, pass it as `instance`; it must use `stringSerializers`, and `close()`
  leaves it open.
- Interceptors wrap each publish and each request, the first one outermost: a function
  `(req, next) => Promise` or an object with `intercept(req, next)`. They can change
  `req.channel`, `req.payload`, `req.key` or `req.headers`. `req.rpc` is `true` for a request.
- `request(channel, payload, options)` sends a request and resolves with the operation's reply:
  its result, or `undefined` when it returns nothing or declares no response. An error reply
  (the `opra-error: true` header) rejects with a `ClientError` whose `issues` hold the errors.
  A reply that does not come within `options.timeout` (`rpc.timeout`, 30 s by default) rejects
  with a `ClientError` with no `issues`.
- The adapter writes replies to `<clientId>.replies` (`rpc.replyTopic`). `clientId` is also the
  client id of the reply consumer; without one the topic is `opra-client.replies`. Each client
  reads the topic with a consumer group of its own and takes only the replies to its own
  requests, so clients may share it. The first request waits until that consumer reads.
  Requests need `brokers` or `rpc.consumer.bootstrapBrokers`, also when a producer is given as
  `instance`.

## Node Compatibility

- node >= 22.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/kafka-client
[npm-url]: https://npmjs.org/package/@opra/kafka-client
[downloads-image]: https://img.shields.io/npm/dm/@opra/kafka-client.svg
[downloads-url]: https://npmjs.org/package/@opra/kafka-client
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
