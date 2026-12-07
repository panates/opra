import { ApiDocument } from '@opra/common';
import type { ILogger } from '@opra/core';
import { KafkaAdapter } from '@opra/kafka';
import { expect } from 'expect';
import * as sinon from 'sinon';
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
});
