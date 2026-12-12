import { ApiDocument } from '@opra/common';
import type { ILogger } from '@opra/core';
import { RabbitmqAdapter } from '@opra/rabbitmq';
import { expect } from 'expect';
import { TestMQApiDocument } from './_support/test-api/index.js';

describe('rabbitmq:RabbitmqAdapter', () => {
  let document: ApiDocument;
  const logger: ILogger = {
    log() {},
    error() {},
  };

  before(async () => {
    document = await TestMQApiDocument.create();
  });

  it('Should call the adapter "error" listener once', async () => {
    // _emitError used to call itself in a loop instead of emitting
    const adapter = new RabbitmqAdapter(document, {
      connection: process.env.RABBITMQ_HOST,
      logger,
    });
    const calls: any[][] = [];
    adapter.on('error', (...args: any[]) => calls.push(args));
    const error = new Error('test');
    (adapter as any)._emitError(error);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(calls.length).toStrictEqual(1);
    expect(calls[0][0]).toBe(error);
  });

  it('Should reject start() when it can not connect, and emit the error', async function () {
    this.timeout(60000);
    const adapter = new RabbitmqAdapter(document, {
      // Nothing listens on port 1
      connection: 'amqp://guest:guest@localhost:1',
      logger,
    });
    const errors: any[] = [];
    adapter.on('error', e => errors.push(e));
    const error = await adapter.start().catch(e => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/RabbitMQ connection error/);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(errors).toStrictEqual([error]);
    expect(adapter.status).toStrictEqual('idle');
    expect(adapter.connection).toBeUndefined();
  });

  it('Should connect to the next broker of a list when the first one is down', async function () {
    this.timeout(30000);
    const host = new URL(
      process.env.RABBITMQ_HOST || 'amqp://guest:guest@localhost:5672',
    );
    const down = new URL(host.href);
    down.port = '1';
    const adapter = new RabbitmqAdapter(document, {
      connection: [down.href, host.href],
      logger,
    });
    try {
      await adapter.start();
      expect(adapter.status).toStrictEqual('started');
    } finally {
      await adapter.close();
    }
  });
});
