import { ApiDocument } from '@opra/common';
import type { ILogger } from '@opra/core';
import { KafkaAdapter } from '@opra/kafka';
import { Producer, stringSerializers } from '@platformatic/kafka';
import { expect } from 'expect';
import * as sinon from 'sinon';
import { RpcController, startRpcAdapter } from './_support/rpc-api/index.js';
import { TestMQApiDocument } from './_support/test-api/index.js';

const describeOrSkip =
  process.env.SKIP_KAFKA_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('kafka:KafkaAdapter', () => {
  let document: ApiDocument;
  let adapter: KafkaAdapter;
  const logger: ILogger = {
    log() {},
    error() {},
  };

  before(async () => {
    document = await TestMQApiDocument.create();
  });

  afterEach(async () => adapter?.close());
  afterEach(() => sinon.restore());

  it('Should initialize consumers', async () => {
    adapter = new KafkaAdapter(document, {
      client: { clientId: '', bootstrapBrokers: ['localhost'] },
      logger,
      consumers: {
        'group-1': {
          sessionTimeout: 10000,
        },
      },
    });
    await adapter.initialize();
    expect((adapter as any)._consumers.size).toBeGreaterThan(0);
  });

  it('Should call the adapter "error" listener once', async () => {
    // _emitError used to call itself in a loop instead of emitting
    adapter = new KafkaAdapter(document, {
      client: { clientId: '', bootstrapBrokers: ['localhost'] },
      logger,
    });
    const listener = sinon.spy();
    adapter.on('error', listener);
    const error = new Error('test');
    (adapter as any)._emitError(error);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(listener.callCount).toStrictEqual(1);
    expect(listener.firstCall.args[0]).toBe(error);
  });

  it('Should stop handling messages once closed, even when a consumer fails to close', async function () {
    this.timeout(60000);
    const brokers = [process.env.KAFKA_BROKER || 'localhost:9092'];
    const producer = new Producer({
      clientId: 'kafka-close-test',
      bootstrapBrokers: brokers,
      serializers: stringSerializers,
      autocreateTopics: true,
    });
    const send = (topic: string, key: string, value: string) =>
      producer.send({ messages: [{ topic, key, value }] });
    const rpcAdapter = await startRpcAdapter(brokers, send);
    const consumers: any[] = Array.from(
      (rpcAdapter as any)._consumers.values(),
    );
    const errors: any[] = [];
    rpcAdapter.on('error', e => errors.push(e));
    /* The consumer refuses to close, as @platformatic/kafka does when it can not leave its
     * group */
    const stubs = consumers.map(c =>
      sinon.stub(c, 'close').rejects(new Error('Cannot leave group')),
    );
    try {
      await rpcAdapter.close(true);
      expect(errors.map(e => e.message)).toStrictEqual(['Cannot leave group']);
      const key = 'after-close-' + Date.now();
      await send('kafka-rpc-mail', key, JSON.stringify({ to: 'a@b.c' }));
      await new Promise(r => setTimeout(r, 2000));
      expect(RpcController.calls.has('sendMail:' + key)).toStrictEqual(false);
    } finally {
      stubs.forEach(s => s.restore());
      await Promise.allSettled(consumers.map(c => c.close(true)));
      await producer.close(true);
    }
  });
});
