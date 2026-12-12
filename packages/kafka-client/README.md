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
consume.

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

await client.close();
```

- Keys, values and headers are sent as strings, as `@opra/kafka` reads them: a string as it is,
  a `Date` as ISO text, anything else as JSON. An `undefined` payload sends a message with no
  value.
- Topics are created on first use unless `producer.autocreateTopics` is `false`.
- An error of the producer rejects with a `ClientError` of `@opra/client`, the error as `cause`.
- To share a producer, pass it as `instance`; it must use `stringSerializers`, and `close()`
  leaves it open.
- Interceptors (`(req, next) => Promise`) wrap each publish, the first one outermost. They can
  change `req.channel`, `req.payload`, `req.key` or `req.headers`.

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
