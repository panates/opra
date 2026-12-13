import { ClientError } from '@opra/client';
import type { KafkaAdapter } from '@opra/kafka';
import { expect } from 'expect';
import { startRpcAdapter } from '../../kafka/test/_support/rpc-api/index.js';
import { type KafkaInterceptorFn, OpraKafkaClient } from '../src/index.js';
import { kafkaBrokerHost } from './_support/test-app.js';

const describeOrSkip =
  process.env.SKIP_KAFKA_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('kafka-client:OpraKafkaClient:request', () => {
  let adapter: KafkaAdapter;
  let client: OpraKafkaClient;

  before(async function () {
    this.timeout(60000);
    const warmUp = new OpraKafkaClient({
      brokers: [kafkaBrokerHost],
      clientId: 'kafka-client-rpc',
    });
    adapter = await startRpcAdapter([kafkaBrokerHost], (topic, key, value) =>
      warmUp.publish(topic, value, { key }),
    );
    await warmUp.close();
  });

  after(async function () {
    this.timeout(20000);
    await client?.close();
    await adapter?.close(true);
  });

  it('Should resolve with the reply to the first request of a new client', async function () {
    this.timeout(30000);
    // No warm-up: the first request waits until the reply consumer reads
    client = new OpraKafkaClient({
      brokers: [kafkaBrokerHost],
      clientId: 'kafka-client-rpc',
    });
    const reply = await client.request('kafka-rpc-mail', { to: 'a@b.c' });
    expect(reply).toStrictEqual({ id: '1', to: 'a@b.c' });
  });

  it('Should resolve with undefined for a reply without a value', async () => {
    expect(await client.request('kafka-rpc-void', 'x')).toBeUndefined();
  });

  it('Should reject with the errors of an error reply', async () => {
    const error = await client.request('kafka-rpc-fail', 'x').catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual('No mail box');
    expect(error.issues[0]).toMatchObject({ code: 'NO_BOX' });
    const failed = await client
      .request('kafka-rpc-result', 'error')
      .catch(e => e);
    expect(failed.message).toStrictEqual('In result');
  });

  it('Should give each client the replies to its own requests', async function () {
    this.timeout(30000);
    // Same clientId, so the same reply topic
    const other = new OpraKafkaClient({
      brokers: [kafkaBrokerHost],
      clientId: 'kafka-client-rpc',
    });
    try {
      const results = await Promise.all([
        ...[1, 2, 3].map(i =>
          client.request('kafka-rpc-mail', { to: 'c' + i }),
        ),
        ...[1, 2, 3].map(i => other.request('kafka-rpc-mail', { to: 'o' + i })),
      ]);
      expect(results.map(r => r.to)).toStrictEqual([
        'c1',
        'c2',
        'c3',
        'o1',
        'o2',
        'o3',
      ]);
    } finally {
      await other.close();
    }
  });

  it('Should reject when no reply comes in time', async () => {
    const error = await client
      .request('kafka-rpc-nobody-listens', 'x', { timeout: 500 })
      .catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual(
      'No reply from "kafka-rpc-nobody-listens" in 500 ms',
    );
  });

  it('Should not leave an unhandled rejection when the timeout fires while sending', async function () {
    this.timeout(30000);
    let delay = 0;
    class Slow extends OpraKafkaClient {
      protected override async _produce(req: any) {
        await new Promise(r => setTimeout(r, delay));
        return super._produce(req);
      }
    }
    const slow = new Slow({
      brokers: [kafkaBrokerHost],
      clientId: 'kafka-client-rpc',
    });
    const unhandled: any[] = [];
    const listener = (e: any) => unhandled.push(e);
    try {
      // Ready to read replies first, so that the timeout fires while sending
      await slow.request('kafka-rpc-void', 'x');
      delay = 400;
      process.on('unhandledRejection', listener);
      const error = await slow
        .request('kafka-rpc-void', 'x', { timeout: 200 })
        .catch(e => e);
      expect(error).toBeInstanceOf(ClientError);
      expect(error.message).toMatch(/No reply/);
      expect(unhandled).toStrictEqual([]);
    } finally {
      process.off('unhandledRejection', listener);
      await slow.close();
    }
  });

  it('Should count the wait for the reply consumer against the timeout', async () => {
    class Stalled extends OpraKafkaClient {
      protected override _getReplyListener() {
        return new Promise<never>(() => undefined);
      }
    }
    const stalled = new Stalled({ instance: client.producer });
    const error = await stalled
      .request('kafka-rpc-void', 'x', { timeout: 200 })
      .catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual(
      'No reply from "kafka-rpc-void" in 200 ms',
    );
  });

  it('Should tell interceptors whether a message is a request', async () => {
    const seen: any[] = [];
    const interceptor: KafkaInterceptorFn = (req, next) => {
      seen.push(req.rpc);
      return next(req);
    };
    const intercepted = new OpraKafkaClient({
      brokers: [kafkaBrokerHost],
      clientId: 'kafka-client-rpc',
      interceptors: [interceptor],
    });
    try {
      await intercepted.publish('kafka-rpc-void', 'x');
      await intercepted.request('kafka-rpc-void', 'x');
      expect(seen).toStrictEqual([undefined, true]);
    } finally {
      await intercepted.close();
    }
  });

  it('Should ask for brokers to read replies from', async () => {
    const given = new OpraKafkaClient({ instance: client.producer });
    const error = await given.request('kafka-rpc-void', 'x').catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toMatch(/need "brokers"/);
  });
});
