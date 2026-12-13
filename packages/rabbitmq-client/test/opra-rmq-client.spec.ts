import { ClientError } from '@opra/client';
import { expect } from 'expect';
import { Connection } from 'rabbitmq-client';
import { OpraRMQClient, type RMQInterceptorFn } from '../src/index.js';
import { rabbitmqHost, startTestAdapter } from './_support/test-app.js';

describe('rabbitmq-client:OpraRMQClient', () => {
  let app: Awaited<ReturnType<typeof startTestAdapter>>;
  let client: OpraRMQClient;
  const unique = (s: string) => s + '-' + Date.now() + '-' + Math.random();

  before(async function () {
    this.timeout(30000);
    app = await startTestAdapter();
    client = new OpraRMQClient({ url: rabbitmqHost });
  });

  after(async function () {
    this.timeout(20000);
    await client?.close();
    await app?.close();
  });

  it('Should publish a message the operation decodes, with its headers', async () => {
    const subject = unique('mail');
    const sentAt = new Date('2026-12-12T10:00:00.000Z');
    await client.publish(
      'rabbitmq-client-mail',
      { to: 'a@b.c', subject, sentAt },
      { headers: { 'trace-id': 't1', priority: 5, skipped: undefined } },
    );
    const ctx = await app.next('sendMail', c => c.content?.subject === subject);
    expect({ ...ctx.content }).toStrictEqual({ to: 'a@b.c', subject, sentAt });
    expect(ctx.headers).toStrictEqual({ 'trace-id': 't1', priority: 5 });
    expect(ctx.message.contentType).toStrictEqual('application/json');
  });

  it('Should publish a string payload as it is', async () => {
    const text = unique('notice');
    await client.publish('rabbitmq-client-notice', text);
    const ctx = await app.next('notice', c => c.content === text);
    expect(ctx.message.contentType).toStrictEqual('text/plain');
  });

  it('Should run the interceptors in order around a publish', async () => {
    const calls: string[] = [];
    const outer: RMQInterceptorFn = async (req, next) => {
      calls.push('outer:' + req.channel);
      const out = await next(req);
      calls.push('outer:done');
      return out;
    };
    const intercepted = new OpraRMQClient({
      instance: client.connection,
      interceptors: [
        outer,
        {
          intercept: (req, next) => {
            calls.push('inner');
            return next({ ...req, headers: { 'trace-id': 'added' } });
          },
        },
      ],
    });
    const subject = unique('intercepted');
    try {
      await intercepted.publish('rabbitmq-client-mail', {
        to: 'x@y.z',
        subject,
      });
    } finally {
      await intercepted.close();
    }
    const ctx = await app.next('sendMail', c => c.content?.subject === subject);
    expect(ctx.headers['trace-id']).toStrictEqual('added');
    expect(calls).toStrictEqual([
      'outer:rabbitmq-client-mail',
      'inner',
      'outer:done',
    ]);
    // close() of a client given the connection leaves it open
    expect(client.connection.ready).toStrictEqual(true);
  });

  it('Should wrap an error of publishing in a ClientError', async () => {
    const failure = new Error('Channel closed');
    const failing = new OpraRMQClient({
      instance: {
        createPublisher: () => ({
          send: () => Promise.reject(failure),
          close: async () => undefined,
        }),
      } as unknown as Connection,
    });
    const error = await failing.publish('a-queue', { to: 'a' }).catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual(
      'Could not publish to "a-queue": Channel closed',
    );
    expect(error.cause).toBe(failure);
  });
});
