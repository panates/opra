<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/client

Type-safe HTTP client for the OPRA framework

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

Type-safe HTTP and Socket.IO clients for the [OPRA](https://oprajs.com) framework. Built from your API document — no manual client code required.

## Features

- **`OpraHttpClient`** — Ready-to-use HTTP client backed by the Fetch API
- **`HttpClientBase`** — Extensible base class for custom client implementations
- **`FetchBackend`** — Configurable fetch backend with default headers and options
- **`OpraSocketClient`** — Client of an OPRA WebSocket API served with `@opra/socketio`
- **Interceptors** — Request/response middleware pipeline
- **Type-safe requests** — All calls are typed from the server API document

## Installation

```bash
npm install @opra/client
```

## Usage

```typescript
import { OpraHttpClient } from '@opra/client';

const client = new OpraHttpClient('https://api.example.com', {
  document: apiDocument,
});

const body = await client.request('users/findMany').getBody();
```

### With interceptors

```typescript
const client = new OpraHttpClient(baseUrl, {
  document: apiDocument,
  interceptors: [
    async (req, next) => {
      req.headers.set('Authorization', `Bearer ${token}`);
      return next(req);
    },
  ],
});
```

## WebSocket (Socket.IO)

`OpraSocketClient` calls the operations of a WebSocket API served with
[`@opra/socketio`](../socketio). Create the socket with `socket.io-client` (4.6 or later) and pass it
in: the address, authentication and reconnection settings stay in your `io()` call, and
`@opra/client` does not depend on `socket.io-client`.

```typescript
import { OpraSocketClient } from '@opra/client';
import { io } from 'socket.io-client';

const client = new OpraSocketClient(io('https://api.example.com', { auth: { token } }), {
  timeout: 10_000, // milliseconds to wait for each acknowledgement, 30000 by default
});

// Sends the event, waits for its acknowledgement and resolves with the payload
const mail = await client.request<MailResult>('send-mail', [{ to: 'a@b.c' }]);

// The whole OperationResult, for `message`, `affected` and the like
const result = await client.requestResult('send-mail', [{ to: 'a@b.c' }]);

// Events the server sends
const off = client.on<[string]>('mail-sent', id => console.log(id));
client.events<[string]>('mail-sent').subscribe(([id]) => console.log(id));
```

- A request always asks for an acknowledgement. An error the server sends rejects it with a
  `ClientError` that has the server's `issues`, as an HTTP error does.
- A request that is not acknowledged in time rejects with a `ClientError`. `timeout: 0` waits with
  no limit.
- While the socket is not connected, Socket.IO keeps a request and sends it after connecting.
  `failFast: true` rejects it at once instead.
- `emit(event, ...args)` sends with no acknowledgement; its errors are not reported.
- Interceptors (`(req, next) => Promise`) wrap each request, the first one outermost. They can
  change `req.event`, `req.args` or `req.timeout`, read the acknowledgement or send the request
  again.

## Node Compatibility

- node >= 22.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/client
[npm-url]: https://npmjs.org/package/@opra/client
[downloads-image]: https://img.shields.io/npm/dm/@opra/client.svg
[downloads-url]: https://npmjs.org/package/@opra/client
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
