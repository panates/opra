import { ClientError } from '@opra/client';
import { expect } from 'expect';
import {
  type KafkaInterceptorFn,
  type KafkaStringProducer,
  OpraKafkaClient,
} from '../src/index.js';
import { kafkaBrokerHost, startTestAdapter } from './_support/test-app.js';

const describeOrSkip =
  process.env.SKIP_KAFKA_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('kafka-client:OpraKafkaClient', () => {
  let app: Awaited<ReturnType<typeof startTestAdapter>>;
  let client: OpraKafkaClient;
  const uniqueKey = (s: string) => s + '-' + Date.now() + '-' + Math.random();

  before(async function () {
    this.timeout(30000);
    app = await startTestAdapter();
    client = new OpraKafkaClient({
      brokers: [kafkaBrokerHost],
      clientId: 'kafka-client-test',
    });
    /* The consumer group gets its partitions some time after start, and reads only messages
     * sent after that; send until one arrives */
    for (let i = 0; ; i++) {
      const key = uniqueKey('warm-up');
      await client.publish('kafka-client-mail', { to: 'warm@up' }, { key });
      const arrived = await app.next('sendMail', key, 1000).catch(() => null);
      if (arrived) break;
      if (i > 25) throw new Error('The consumer did not start');
    }
  });

  after(async function () {
    this.timeout(20000);
    await client?.close();
    await app?.close();
  });

  it('Should publish a message the operation decodes, with its key and headers', async () => {
    const key = uniqueKey('mail');
    const sentAt = new Date('2026-12-12T10:00:00.000Z');
    const result = await client.publish(
      'kafka-client-mail',
      { to: 'a@b.c', subject: 'Hi', sentAt },
      { key, headers: { 'trace-id': 't1', priority: 5, skipped: undefined } },
    );
    expect(result.offsets?.length).toBeGreaterThan(0);
    const ctx = await app.next('sendMail', key);
    expect({ ...ctx.payload }).toStrictEqual({
      to: 'a@b.c',
      subject: 'Hi',
      sentAt,
    });
    expect(ctx.headers).toStrictEqual({ 'trace-id': 't1', priority: 5 });
  });

  it('Should publish a string payload as it is, to a topic of a pattern', async () => {
    const key = uniqueKey('notice');
    await client.publish('kafka-client-notice-1', 'Hello', { key });
    const ctx = await app.next('notice', key);
    expect(ctx.payload).toStrictEqual('Hello');
  });

  it('Should run the interceptors in order around a publish', async () => {
    const calls: string[] = [];
    const outer: KafkaInterceptorFn = async (req, next) => {
      calls.push('outer:' + req.channel);
      const out = await next(req);
      calls.push('outer:done');
      return out;
    };
    const intercepted = new OpraKafkaClient({
      instance: client.producer,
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
    const key = uniqueKey('intercepted');
    await intercepted.publish('kafka-client-mail', { to: 'x@y.z' }, { key });
    const ctx = await app.next('sendMail', key);
    expect(ctx.headers['trace-id']).toStrictEqual('added');
    expect(calls).toStrictEqual([
      'outer:kafka-client-mail',
      'inner',
      'outer:done',
    ]);
  });

  it('Should leave open a producer it was given', async () => {
    const given = new OpraKafkaClient({ instance: client.producer });
    await given.close();
    expect(client.producer.closed).toStrictEqual(false);
  });

  it('Should wrap an error of the producer in a ClientError', async () => {
    const failure = new Error('Broker down');
    const failing = new OpraKafkaClient({
      instance: {
        send: () => Promise.reject(failure),
      } as unknown as KafkaStringProducer,
    });
    const error = await failing.publish('a-topic', { to: 'a' }).catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual(
      'Could not publish to "a-topic": Broker down',
    );
    expect(error.cause).toBe(failure);
  });

  it('Should ask for brokers when it is given no producer', () => {
    expect(() => new OpraKafkaClient({})).toThrow(/needs "brokers"/);
  });
});
