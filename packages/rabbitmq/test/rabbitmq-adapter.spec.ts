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
});
