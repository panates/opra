import { ClientError } from '@opra/client';
import { expect } from 'expect';
import { firstValueFrom, take, toArray } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import { startTestServer } from '../../socketio/test/_support/test-app.js';
import {
  OpraSocketClient,
  type SocketInterceptorFn,
  type SocketLike,
} from '../src/index.js';

describe('socketio-client:OpraSocketClient', () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let socket: Socket;
  let client: OpraSocketClient;

  before(async () => {
    server = await startTestServer();
    socket = io(server.url, { transports: ['websocket'] });
    await new Promise<void>(resolve => socket.once('connect', () => resolve()));
    client = new OpraSocketClient(socket);
  });

  after(async () => {
    socket?.close();
    await server?.close();
  });

  it('Should connect to a URL and close the socket it created', async () => {
    const own = new OpraSocketClient(server.url, {
      socket: { transports: ['websocket'] },
    });
    try {
      expect(await own.request('send-mail', [{ to: 'a@b.c' }])).toStrictEqual({
        id: '1',
        to: 'a@b.c',
      });
      expect(own.connected).toStrictEqual(true);
    } finally {
      own.close();
    }
    expect(own.connected).toStrictEqual(false);
    expect((own.socket as Socket).active).toStrictEqual(false);
  });

  it('Should leave open a socket it was given', () => {
    const given = new OpraSocketClient(socket);
    given.close();
    expect(socket.connected).toStrictEqual(true);
  });

  it('Should take a socket.io-client socket as a SocketLike', () => {
    const asSocketLike: SocketLike = socket;
    expect(asSocketLike).toBe(socket);
  });

  it('Should resolve with the payload of the result', async () => {
    const out = await client.request('send-mail', [{ to: 'a@b.c' }]);
    expect(out).toStrictEqual({ id: '1', to: 'a@b.c' });
  });

  it('Should resolve with the whole result from requestResult()', async () => {
    const out = await client.requestResult('send-mail-result', [
      { to: 'a@b.c' },
    ]);
    expect(out).toStrictEqual({
      message: 'Sent',
      affected: 1,
      payload: { id: '2', to: 'a@b.c' },
    });
  });

  it('Should resolve with undefined for an operation that returns nothing', async () => {
    expect(await client.request('notify', ['x'])).toBeUndefined();
  });

  it('Should reject with a ClientError when the handler fails', async () => {
    const error: ClientError = await client.request('fail').catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual('Boom');
    expect(error.issues[0].message).toStrictEqual('Boom');
  });

  it('Should reject with a ClientError when an argument does not decode', async () => {
    const error: ClientError = await client
      .request('send-mail', [{ subject: 'x' }])
      .catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.issues.length).toBeGreaterThan(0);
  });

  it('Should reject when the acknowledgement does not come in time', async () => {
    const error: ClientError = await client
      .request('slow', [], { timeout: 50 })
      .catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual('Request "slow" timed out after 50 ms');
    // A longer timeout waits for it
    await client.request('slow', [], { timeout: 2000 });
  });

  it('Should reject at once with failFast when the socket is not connected', async () => {
    const offline = io(server.url, {
      transports: ['websocket'],
      autoConnect: false,
    });
    try {
      const failing = new OpraSocketClient(offline, { failFast: true });
      await expect(failing.request('count')).rejects.toThrow(
        /not connected; request "count" is not sent/,
      );
      // Without failFast, Socket.IO keeps the request and sends it after connecting
      const waiting = new OpraSocketClient(offline);
      const pending = waiting.requestResult('count');
      offline.connect();
      expect((await pending).message).toStrictEqual('Counted');
    } finally {
      offline.close();
    }
  });

  it('Should run the interceptors in order around the request', async () => {
    const calls: string[] = [];
    const outer: SocketInterceptorFn = async (req, next) => {
      calls.push('outer:' + req.event);
      const ack = await next(req);
      calls.push('outer:done');
      return ack;
    };
    const inner = {
      intercept: async (req: any, next: any) => {
        calls.push('inner');
        // Changes the request
        return next({ ...req, args: [{ to: 'changed@b.c' }] });
      },
    };
    const intercepted = new OpraSocketClient(socket, {
      interceptors: [outer, inner],
    });
    const out = await intercepted.request('send-mail', [{ to: 'a@b.c' }]);
    expect(out.to).toStrictEqual('changed@b.c');
    expect(calls).toStrictEqual(['outer:send-mail', 'inner', 'outer:done']);
  });

  it('Should let an interceptor send a request again', async () => {
    let attempts = 0;
    const retry: SocketInterceptorFn = async (req, next) => {
      attempts++;
      try {
        return await next(req);
      } catch {
        attempts++;
        return next({ ...req, timeout: 2000 });
      }
    };
    const retrying = new OpraSocketClient(socket, {
      timeout: 50,
      interceptors: [retry],
    });
    await retrying.request('slow');
    expect(attempts).toStrictEqual(2);
  });

  it('Should listen to events the server sends', async () => {
    const received: any[][] = [];
    const off = client.on<[string, number]>('notified', (text, count) =>
      received.push([text, count]),
    );
    await client.request('notify', ['first']);
    off();
    await client.request('notify', ['second']);
    expect(received.length).toStrictEqual(1);
    expect(received[0][0]).toStrictEqual('first');
  });

  it('Should give server events as an observable while subscribed', async () => {
    const events = firstValueFrom(
      client.events<[string, number]>('notified').pipe(take(2), toArray()),
    );
    await client.request('notify', ['a']);
    await client.request('notify', ['b']);
    const out = await events;
    expect(out.map(x => x[0])).toStrictEqual(['a', 'b']);
    // The subscription ended, so the listener is gone
    expect(socket.listeners('notified').length).toStrictEqual(0);
  });

  it('Should send an event with no acknowledgement', async () => {
    const before = server.controller.notified.length;
    const notified = firstValueFrom(client.events('notified'));
    client.emit('notify', 'no-ack');
    await notified;
    expect(server.controller.notified.length).toStrictEqual(before + 1);
  });
});
