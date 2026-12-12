import { expect } from 'expect';
import { io, type Socket } from 'socket.io-client';
import { startTestServer } from './_support/test-app.js';

describe('socketio:SocketioAdapter', () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let socket: Socket;

  before(async () => {
    server = await startTestServer();
    socket = io(server.url, { transports: ['websocket'] });
    await new Promise<void>(resolve => socket.once('connect', () => resolve()));
  });

  after(async () => {
    socket?.close();
    await server?.close();
  });

  it('Should send the response in an OperationResult, encoded as the response type', async () => {
    const out = await socket.emitWithAck('send-mail', { to: 'a@b.c' });
    expect(out).toStrictEqual({ payload: { id: '1', to: 'a@b.c' } });
  });

  it('Should send an OperationResult the handler returns, with its payload encoded', async () => {
    const out = await socket.emitWithAck('send-mail-result', { to: 'a@b.c' });
    expect(out).toStrictEqual({
      message: 'Sent',
      affected: 1,
      payload: { id: '2', to: 'a@b.c' },
    });
  });

  it('Should send an OperationResult of an operation with no response type', async () => {
    const out = await socket.emitWithAck('count');
    expect(out).toStrictEqual({ message: 'Counted', affected: 3 });
  });

  it('Should send the error of a handler', async () => {
    const out = await socket.emitWithAck('fail');
    expect(out.payload).toBeUndefined();
    expect(out.errors[0].message).toStrictEqual('Boom');
  });

  it('Should send the error of an argument that does not decode', async () => {
    const out = await socket.emitWithAck('send-mail', { subject: 'x' });
    expect(out.errors[0].message).toMatch(/to/);
  });

  it('Should run a handler that emits to the socket', async () => {
    const notified = new Promise<any[]>(resolve =>
      socket.once('notified', (...args) => resolve(args)),
    );
    await socket.emitWithAck('notify', 'hello');
    expect(await notified).toStrictEqual(['hello', 1]);
  });
});
