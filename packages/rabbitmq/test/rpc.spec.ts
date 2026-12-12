import {
  ApiDocumentFactory,
  MQController,
  MQOperation,
  OpraSchema,
} from '@opra/common';
import { expect } from 'expect';
import * as rabbit from 'rabbitmq-client';
import { RabbitmqAdapter } from '../src/index.js';
import { createRpcDocument, RpcController } from './_support/rpc-api/index.js';

const describeOrSkip =
  process.env.SKIP_RABBITMQ_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('rabbitmq:RabbitmqAdapter:rpc', () => {
  let adapter: RabbitmqAdapter;
  let connection: rabbit.Connection;
  let publisher: rabbit.Publisher;
  let rpc: rabbit.RPCClient;
  const errors: any[] = [];
  const notifiedQueues = ['rabbitmq-rpc-notified-1', 'rabbitmq-rpc-notified-2'];
  const notified: { queue: string; message: rabbit.AsyncMessage }[] = [];
  const notifiedConsumers: rabbit.Consumer[] = [];

  before(async function () {
    this.timeout(30000);
    adapter = new RabbitmqAdapter(await createRpcDocument(), {
      connection: process.env.RABBITMQ_HOST,
      logger: { log() {}, error() {} },
    });
    adapter.on('error', e => errors.push(e));
    await adapter.start();
    connection = new rabbit.Connection(process.env.RABBITMQ_HOST);
    publisher = connection.createPublisher({ confirm: true });
    rpc = connection.createRPCClient({ confirm: true, timeout: 5000 });
    for (const queue of notifiedQueues) {
      const consumer = connection.createConsumer(
        { queue, queueOptions: { durable: true } },
        async message => {
          notified.push({ queue, message });
        },
      );
      await new Promise(resolve => consumer.once('ready', resolve));
      notifiedConsumers.push(consumer);
    }
  });

  after(async function () {
    this.timeout(20000);
    await publisher?.close();
    await rpc?.close();
    for (const consumer of notifiedConsumers) await consumer.close();
    await connection?.close();
    await adapter?.close();
  });

  beforeEach(() => {
    errors.length = 0;
    RpcController.calls = [];
  });

  /** Waits until the handler has run for a mail sent to `to`. */
  const handled = async (to: string) => {
    for (let i = 0; i < 100; i++) {
      if (RpcController.calls.includes('sendMail:' + to)) return;
      await new Promise(r => setTimeout(r, 50));
    }
    throw new Error('The handler did not run');
  };

  it('Should not reply to a message that asks for no reply', async () => {
    const to = 'fire-' + Date.now();
    await publisher.send(
      { routingKey: 'rabbitmq-rpc-mail', contentType: 'application/json' },
      { to },
    );
    await handled(to);
    await new Promise(r => setTimeout(r, 200));
    expect(errors.map(e => e.message)).toStrictEqual([]);
  });

  it('Should reply with the result encoded as the response type', async () => {
    const res = await rpc.send(
      { routingKey: 'rabbitmq-rpc-mail', contentType: 'application/json' },
      { to: 'a@b.c' },
    );
    expect(res.contentType).toStrictEqual('application/json');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toBeUndefined();
    // The write-only field is left out
    expect(res.body).toStrictEqual({
      id: '1',
      to: 'a@b.c',
    });
  });

  it('Should send an error reply when the handler throws', async () => {
    const res = await rpc.send('rabbitmq-rpc-fail', 'x');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual('true');
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors[0]).toMatchObject({
      message: 'No mail box',
      code: 'NO_BOX',
    });
    expect(res.body.errors[0].stack).toBeUndefined();
  });

  it('Should send an error reply when the payload can not be decoded', async () => {
    const res = await rpc.send(
      { routingKey: 'rabbitmq-rpc-mail', contentType: 'application/json' },
      { subject: 'no recipient' },
    );
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual('true');
    expect(res.body.errors[0].message).toMatch(/to/);
  });

  it('Should send an empty reply when the handler returns nothing', async () => {
    const res = await rpc.send('rabbitmq-rpc-void', 'x');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toBeUndefined();
    expect(res.rawBody.length).toStrictEqual(0);
  });

  it('Should send an empty reply from an operation without a response', async () => {
    const res = await rpc.send('rabbitmq-rpc-noresponse', 'x');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toBeUndefined();
    expect(res.rawBody.length).toStrictEqual(0);
  });

  it('Should reply with the payload or the errors of an OperationResult', async () => {
    const ok = await rpc.send('rabbitmq-rpc-result', 'ok');
    expect(ok.body).toStrictEqual({ id: '2' });
    const failed = await rpc.send('rabbitmq-rpc-result', 'error');
    expect(failed.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual('true');
    expect(failed.body.errors[0].message).toStrictEqual('In result');
  });

  it('Should not reply again after the handler has replied itself', async () => {
    const res = await rpc.send('rabbitmq-rpc-manual', 'x');
    expect(res.rawBody.toString()).toStrictEqual('manual');
    await new Promise(r => setTimeout(r, 200));
    expect(errors).toStrictEqual([]);
  });

  describe('response channels', () => {
    /** Publishes to `notify` and resolves with the messages it sent to its queues. */
    const notify = async (content: string) => {
      const start = notified.length;
      await publisher.send('rabbitmq-rpc-notify', content);
      for (let i = 0; i < 100; i++) {
        const sent = notified.slice(start);
        if (sent.length >= 2) return sent;
        await new Promise(r => setTimeout(r, 50));
      }
      throw new Error('Nothing sent to the response channels');
    };

    it('Should send the result to every response channel, with its headers', async () => {
      const sent = await notify('a@b.c');
      expect(sent.map(m => m.queue).sort()).toStrictEqual(notifiedQueues);
      for (const { message } of sent) {
        expect(message.contentType).toStrictEqual('application/json');
        expect(message.headers?.['trace-id']).toStrictEqual('t-a@b.c');
        expect(message.headers?.[RabbitmqAdapter.ErrorHeader]).toBeUndefined();
        // The write-only field is left out
        expect(message.body).toStrictEqual({ id: '3', to: 'a@b.c' });
      }
    });

    it('Should send an error message when the handler throws', async () => {
      for (const { message } of await notify('fail')) {
        expect(message.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual(
          'true',
        );
        expect(message.body.errors[0].message).toStrictEqual('No notice');
      }
    });

    it('Should send an error message when a required response header is null', async () => {
      for (const { message } of await notify('null-header')) {
        expect(message.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual(
          'true',
        );
        expect(message.body.errors[0].message).toMatch(
          /needs the header "trace-id"/,
        );
      }
    });

    it('Should send an error message when a required response header is missing', async () => {
      for (const { message } of await notify('no-header')) {
        expect(message.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual(
          'true',
        );
        expect(message.body.errors[0].message).toMatch(
          /needs the header "trace-id"/,
        );
      }
    });

    it('Should reply only to the requester of an RPC message', async () => {
      const start = notified.length;
      const res = await rpc.send('rabbitmq-rpc-notify', 'rpc');
      expect(res.body).toStrictEqual({ id: '3', to: 'rpc' });
      expect(res.headers?.['trace-id']).toStrictEqual('t-rpc');
      await new Promise(r => setTimeout(r, 300));
      expect(notified.length).toStrictEqual(start);
    });

    it('Should not start with a response channel pattern', async () => {
      @MQController()
      class PatternController {
        @(MQOperation('string', { channel: 'rabbitmq-rpc-pattern' }).Response(
          'string',
          { channel: /^rabbitmq-out-.+$/ },
        ))
        out() {
          return 'x';
        }
      }
      const document = await ApiDocumentFactory.createDocument({
        spec: OpraSchema.SpecVersion,
        info: { title: 'PatternApi', version: '1' },
        api: {
          transport: 'mq',
          platform: RabbitmqAdapter.PlatformName,
          name: 'PatternApi',
          controllers: [PatternController],
        },
      });
      const patternAdapter = new RabbitmqAdapter(document, {
        connection: process.env.RABBITMQ_HOST,
        logger: { log() {}, error() {} },
      });
      await expect(patternAdapter.start()).rejects.toThrow(
        /needs named queues/,
      );
      expect(patternAdapter.status).toStrictEqual('idle');
      expect(patternAdapter.connection).toBeUndefined();
    });
  });
});
