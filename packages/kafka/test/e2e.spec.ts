import { faker } from '@faker-js/faker';
import { ApiDocument } from '@opra/common';
import type { ILogger } from '@opra/core';
import { KafkaAdapter } from '@opra/kafka';
import { Producer, stringSerializers } from '@platformatic/kafka';
import { expect } from 'expect';
import { TestController } from './_support/test-api/api/test-controller.js';
import { TestMQApiDocument } from './_support/test-api/index.js';
import { waitForMessage } from './_support/wait-for-message.js';

const kafkaBrokerHost = process.env.KAFKA_BROKER || 'localhost:9092';
const describeOrSkip =
  process.env.SKIP_KAFKA_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('kafka:e2e', () => {
  let document: ApiDocument;
  let adapter: KafkaAdapter;
  let producer: Producer<string, string, string, string>;
  const logger: ILogger = {
    log() {},
    error() {},
  };

  before(async () => {
    producer = new Producer({
      clientId: 'opra-test',
      bootstrapBrokers: [kafkaBrokerHost],
      serializers: stringSerializers,
      autocreateTopics: true,
    });
  });

  before(async () => {
    document = await TestMQApiDocument.create();
    adapter = new KafkaAdapter(document, {
      client: {
        bootstrapBrokers: [kafkaBrokerHost!],
        clientId: 'opra-test',
        autocreateTopics: true,
      },
      logger,
    });
    await adapter.start();
  });

  after(async function () {
    await adapter?.close(true);
    producer?.close(true);
  }).timeout(20000);

  beforeEach(() => {
    TestController.received.clear();
  });

  it('Should receive message from different groupId', async () => {
    const key = faker.string.alpha(5);
    const payload = {
      from: faker.internet.email(),
      to: faker.internet.email(),
      message: faker.string.alpha(5),
    };
    const [ctx1, ctx2] = await Promise.all([
      waitForMessage(adapter, 'mailChannel1', key),
      waitForMessage(adapter, 'mailChannel2', key),
      new Promise((resolve, reject) => {
        setTimeout(() => {
          producer
            .send({
              messages: [
                {
                  key,
                  topic: 'email-channel-1',
                  value: JSON.stringify({
                    ...payload,
                    extraField: 12345,
                  }),
                  headers: {
                    header1: 'header1-value',
                    header2: '1234',
                  },
                },
              ],
            })
            .then(resolve)
            .catch(reject);
        }, 250);
      }),
    ]);
    expect(ctx1).toBeDefined();
    expect(ctx1?.key).toStrictEqual(key);
    expect(ctx1?.payload).toEqual(payload);
    expect(ctx1?.headers).toEqual({
      header1: 'header1-value',
      header2: 1234,
    });
    expect(ctx2).toBeDefined();
    expect(ctx2?.key).toStrictEqual(key);
    expect(ctx2?.payload).toEqual(payload);
    expect(ctx2?.headers).toEqual({
      header1: 'header1-value',
      header2: 1234,
    });
    expect(TestController.operationsReceived(key)).toEqual([
      'mailChannel1',
      'mailChannel2',
    ]);
  });

  it('Should listen regexp channel', async () => {
    const key = faker.string.alpha(5);
    const payload = {
      from: faker.internet.email(),
      to: faker.internet.email(),
      message: faker.string.alpha(5),
    };
    const [ctx1] = await Promise.all([
      waitForMessage(adapter, 'smsChannel2', key),
      new Promise((resolve, reject) => {
        setTimeout(() => {
          producer
            .send({
              messages: [
                {
                  topic: 'sms-channel-2',
                  key,
                  value: JSON.stringify({
                    ...payload,
                    extraField: 12345,
                  }),
                },
              ],
            })
            .then(resolve)
            .catch(reject);
        }, 250);
      }),
    ]);
    expect(ctx1).toBeDefined();
    expect(ctx1?.key).toStrictEqual(key);
    expect(ctx1?.payload).toEqual(payload);
    expect(TestController.operationsReceived(key)).toEqual(['smsChannel2']);
  }).slow(800);

  it('Should run interceptors and let them stop a message', async () => {
    // The adapter used to store its interceptors but never run them
    const sendSms = (key: string) =>
      producer.send({
        messages: [
          {
            topic: 'sms-channel-2',
            key,
            value: JSON.stringify({
              from: faker.internet.email(),
              to: faker.internet.email(),
              message: faker.string.alpha(5),
            }),
          },
        ],
      });
    const seen: string[] = [];
    const stopKey = faker.string.alpha(6);
    const passKey = faker.string.alpha(6);
    const interceptor = async (ctx: any, next: () => Promise<any>) => {
      seen.push(String(ctx.key));
      if (String(ctx.key) !== stopKey) await next();
    };
    adapter.interceptors.push(interceptor);
    try {
      await Promise.all([
        waitForMessage(adapter, 'smsChannel2', passKey),
        new Promise(resolve => setTimeout(resolve, 250)).then(() =>
          sendSms(passKey),
        ),
      ]);
      await Promise.all([
        waitForMessage(adapter, 'smsChannel2', stopKey),
        sendSms(stopKey),
      ]);
    } finally {
      adapter.interceptors.splice(adapter.interceptors.indexOf(interceptor), 1);
    }
    expect(seen).toEqual([passKey, stopKey]);
    expect(TestController.operationsReceived(passKey)).toEqual(['smsChannel2']);
    expect(TestController.operationsReceived(stopKey)).toEqual([]);
  }).slow(800);

  it('Should receive message from same groupId', async () => {
    const key = faker.string.alpha(5);
    const payload = {
      from: faker.internet.email(),
      to: faker.internet.email(),
      message: faker.string.alpha(5),
    };
    const [ctx1, ctx2] = await Promise.all([
      waitForMessage(adapter, 'smsChannel1', key),
      waitForMessage(adapter, 'smsChannel2', key),
      new Promise((resolve, reject) => {
        setTimeout(() => {
          producer
            .send({
              messages: [
                {
                  topic: 'sms-channel-1',
                  key,
                  value: JSON.stringify({
                    ...payload,
                    extraField: 12345,
                  }),
                },
              ],
            })
            .then(resolve)
            .catch(reject);
        }, 250);
      }),
    ]);
    expect(ctx1).toBeDefined();
    expect(ctx1?.key).toStrictEqual(key);
    expect(ctx1?.payload).toEqual(payload);
    expect(ctx2).toBeDefined();
    expect(ctx2?.key).toStrictEqual(key);
    expect(ctx2?.payload).toEqual(payload);
    expect(TestController.operationsReceived(key)).toEqual([
      'smsChannel1',
      'smsChannel2',
    ]);
  }).slow(800);
});
