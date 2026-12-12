<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/socketio-client

Client of OPRA WebSocket APIs served with @opra/socketio

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Client of WebSocket APIs served with [`@opra/socketio`](../socketio) for the
[OPRA](https://oprajs.com) framework. `oprimp` of [`@opra/cli`](../cli) generates typed API
classes on top of it.

## Installation

```bash
npm install @opra/socketio-client
```

`socket.io-client` comes with it.

## Usage

```typescript
import { OpraSocketClient } from '@opra/socketio-client';

const client = new OpraSocketClient('https://api.example.com', {
  socket: { auth: { token } }, // options of io() of socket.io-client
  timeout: 10_000, // milliseconds to wait for each acknowledgement, 30000 by default
});

// Sends the event, waits for its acknowledgement and resolves with the payload
const mail = await client.request<MailResult>('send-mail', [{ to: 'a@b.c' }]);

// The whole OperationResult, for `message`, `affected` and the like
const result = await client.requestResult('send-mail', [{ to: 'a@b.c' }]);

// Events the server sends
const off = client.on<[string]>('mail-sent', id => console.log(id));
client.events<[string]>('mail-sent').subscribe(([id]) => console.log(id));

client.close();
```

- The client connects to the URL itself, and `close()` closes that socket. To share a socket,
  pass it instead of the URL: `new OpraSocketClient(io(url))`; `close()` leaves it open.
- A request always asks for an acknowledgement. An error the server sends rejects it with a
  `ClientError` of `@opra/client` that has the server's `issues`, as an HTTP error does.
- A request that is not acknowledged in time rejects with a `ClientError`. `timeout: 0` waits with
  no limit.
- While the socket is not connected, Socket.IO keeps a request and sends it after connecting.
  `failFast: true` rejects it at once instead.
- `emit(event, ...args)` sends with no acknowledgement; its errors are not reported.
- Interceptors wrap each request, the first one outermost: a function `(req, next) => Promise`
  or an object with `intercept(req, next)`. They can
  change `req.event`, `req.args` or `req.timeout`, read the acknowledgement or send the request
  again.

## Node Compatibility

- node >= 22.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/socketio-client
[npm-url]: https://npmjs.org/package/@opra/socketio-client
[downloads-image]: https://img.shields.io/npm/dm/@opra/socketio-client.svg
[downloads-url]: https://npmjs.org/package/@opra/socketio-client
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
