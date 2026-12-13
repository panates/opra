<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/rabbitmq-client

Client of OPRA message queue APIs served with @opra/rabbitmq

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Client of message queue APIs served with [`@opra/rabbitmq`](../rabbitmq) for the
[OPRA](https://oprajs.com) framework: it publishes messages to the queues the API's operations
consume, and sends requests that wait for the operation's reply.

## Installation

```bash
npm install @opra/rabbitmq-client
```

`rabbitmq-client` comes with it.

## Usage

```typescript
import { OpraRMQClient } from '@opra/rabbitmq-client';

const client = new OpraRMQClient({ url: 'amqp://guest:guest@localhost:5672' });

await client.publish(
  'email-channel',
  { to: 'a@b.c', subject: 'Hello' },
  { headers: { priority: 1 }, durable: true },
);

const reply = await client.request('mail-lookup', { id: 1 });

await client.close();
```

- `request(channel, payload, options)` sends a request and resolves with the operation's
  reply: an object for JSON, a string for text, `undefined` for an empty reply (an operation
  that returns nothing or declares no response). An error reply (the `opra-error: true` header)
  rejects with a `ClientError` whose `issues` hold the errors. No reply within `rpc.timeout`
  (30 000 ms by default) rejects with a `ClientError` too. The timeout is set per client, not
  per request; the client sets the correlation id and the expiration of a request itself.
- A message goes through the default exchange to the queue named by the channel. Give
  `exchange`, and `routingKey` when it differs from the channel, to publish to an exchange.
- With `confirm` (the default) the broker confirms each message: `publish()` resolves, and a
  request is sent, once the broker has it.
- A string or `Buffer` payload is sent as it is, anything else as JSON. In headers,
  `undefined` values are left out and a `Date` is sent as ISO text.
- An error rejects with a `ClientError` of `@opra/client`, the error as `cause`.
- To share a connection of `rabbitmq-client`, pass it as `instance`; `close()` leaves it open.
- Interceptors wrap each publish and each request, the first one outermost: a function
  `(req, next) => Promise` or an object with `intercept(req, next)`. `req.rpc` is `true` for a
  request.

## Node Compatibility

- node >= 22.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/rabbitmq-client
[npm-url]: https://npmjs.org/package/@opra/rabbitmq-client
[downloads-image]: https://img.shields.io/npm/dm/@opra/rabbitmq-client.svg
[downloads-url]: https://npmjs.org/package/@opra/rabbitmq-client
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
