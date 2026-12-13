import { randomUUID } from 'node:crypto';
import {
  ApiDocumentFactory,
  MQController,
  MQOperation,
  OpraSchema,
} from '@opra/common';
import { KafkaAdapter } from '@opra/kafka';
import {
  Consumer,
  type Message,
  Producer,
  stringDeserializers,
  stringSerializers,
} from '@platformatic/kafka';
import { expect } from 'expect';
import {
  notifiedTopics,
  RpcController,
  startRpcAdapter,
} from './_support/rpc-api/index.js';

const kafkaBrokerHost = process.env.KAFKA_BROKER || 'localhost:9092';
const describeOrSkip =
  process.env.SKIP_KAFKA_TESTS === 'true' ? describe.skip : describe;
const REPLY_TOPIC = 'kafka-rpc-test.replies';

type StringMessage = Message<string, string, string, string>;

describeOrSkip('kafka:KafkaAdapter:rpc', () => {
  let adapter: KafkaAdapter;
  let producer: Producer<string, string, string, string>;
  let replyConsumer: Consumer<string, string, string, string>;
  const replies: StringMessage[] = [];
  const errors: any[] = [];

  const send = (
    topic: string,
    key: string,
    value: string,
    headers?: Record<string, string>,
  ) => producer.send({ messages: [{ topic, key, value, headers }] });

  /** Sends a request and resolves with its reply. */
  const request = async (topic: string, value: string) => {
    const correlationId = randomUUID();
    await send(topic, correlationId, value, {
      [KafkaAdapter.ReplyToHeader]: REPLY_TOPIC,
      [KafkaAdapter.CorrelationIdHeader]: correlationId,
    });
    for (let i = 0; i < 100; i++) {
      const reply = replies.find(
        m => m.headers.get(KafkaAdapter.CorrelationIdHeader) === correlationId,
      );
      if (reply) return reply;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('No reply');
  };

  before(async function () {
    this.timeout(60000);
    producer = new Producer({
      clientId: 'kafka-rpc-test',
      bootstrapBrokers: [kafkaBrokerHost],
      serializers: stringSerializers,
      autocreateTopics: true,
    });
    replyConsumer = new Consumer({
      clientId: 'kafka-rpc-test',
      bootstrapBrokers: [kafkaBrokerHost],
      groupId: 'kafka-rpc-test-' + randomUUID(),
      deserializers: stringDeserializers,
      autocreateTopics: true,
    });
    const stream = await replyConsumer.consume({
      topics: [REPLY_TOPIC, ...notifiedTopics],
      mode: 'latest',
      autocommit: false,
    });
    // Ready once it knows the end offsets; 'offsets' is missing from the typed events
    await new Promise(resolve => (stream as any).once('offsets', resolve));
    stream.on('data', m => replies.push(m));
    adapter = await startRpcAdapter([kafkaBrokerHost], (t, k, v) =>
      send(t, k, v),
    );
    adapter.on('error', e => errors.push(e));
  });

  after(async function () {
    this.timeout(20000);
    await adapter?.close(true);
    await replyConsumer?.close(true);
    await producer?.close(true);
  });

  beforeEach(() => {
    errors.length = 0;
  });

  it('Should not reply to a message that asks for no reply', async () => {
    const key = 'fire-' + randomUUID();
    const count = replies.length;
    await send('kafka-rpc-mail', key, JSON.stringify({ to: 'a@b.c' }));
    for (let i = 0; i < 100; i++) {
      if (RpcController.calls.has('sendMail:' + key)) break;
      await new Promise(r => setTimeout(r, 100));
    }
    expect(RpcController.calls.has('sendMail:' + key)).toStrictEqual(true);
    await new Promise(r => setTimeout(r, 500));
    expect(replies.length).toStrictEqual(count);
    expect(errors).toStrictEqual([]);
  });

  it('Should send an empty reply from an operation without a response, and not show it the reply headers', async () => {
    const key = 'watch-' + randomUUID();
    await send('kafka-rpc-watch', key, 'x', {
      [KafkaAdapter.ReplyToHeader]: REPLY_TOPIC,
      [KafkaAdapter.CorrelationIdHeader]: key,
      'trace-id': 't1',
    });
    let reply: StringMessage | undefined;
    for (let i = 0; i < 100 && !reply; i++) {
      reply = replies.find(
        m => m.headers.get(KafkaAdapter.CorrelationIdHeader) === key,
      );
      if (!reply) await new Promise(r => setTimeout(r, 100));
    }
    expect(RpcController.headers.get(key)).toStrictEqual({ 'trace-id': 't1' });
    expect(reply).toBeDefined();
    // The handler returns a value, but the operation declares no response
    expect(reply!.value ?? undefined).toBeUndefined();
    expect(reply!.headers.get(KafkaAdapter.ErrorHeader)).toBeUndefined();
    expect(errors).toStrictEqual([]);
  });

  it('Should not send a message from an operation without a response when nobody asked', async () => {
    const key = 'watch-' + randomUUID();
    const count = replies.length;
    await send('kafka-rpc-watch', key, 'x');
    for (let i = 0; i < 100; i++) {
      if (RpcController.calls.has('watch:' + key)) break;
      await new Promise(r => setTimeout(r, 100));
    }
    await new Promise(r => setTimeout(r, 500));
    expect(replies.length).toStrictEqual(count);
    expect(errors).toStrictEqual([]);
  });

  it('Should reply with the result encoded as the response type', async () => {
    const reply = await request(
      'kafka-rpc-mail',
      JSON.stringify({ to: 'a@b.c' }),
    );
    expect(reply.headers.get(KafkaAdapter.ErrorHeader)).toBeUndefined();
    // The write-only field is left out
    expect(JSON.parse(reply.value)).toStrictEqual({ id: '1', to: 'a@b.c' });
  });

  it('Should send an error reply when the handler throws', async () => {
    const reply = await request('kafka-rpc-fail', 'x');
    expect(reply.headers.get(KafkaAdapter.ErrorHeader)).toStrictEqual('true');
    const body = JSON.parse(reply.value);
    expect(body.errors).toHaveLength(1);
    expect(body.errors[0]).toMatchObject({
      message: 'No mail box',
      code: 'NO_BOX',
    });
    expect(body.errors[0].stack).toBeUndefined();
  });

  it('Should send an error reply when the payload can not be decoded', async () => {
    const reply = await request(
      'kafka-rpc-mail',
      JSON.stringify({ subject: 'no recipient' }),
    );
    expect(reply.headers.get(KafkaAdapter.ErrorHeader)).toStrictEqual('true');
    expect(JSON.parse(reply.value).errors[0].message).toMatch(/to/);
  });

  it('Should send a reply without a value when the handler returns nothing', async () => {
    const reply = await request('kafka-rpc-void', 'x');
    expect(reply.headers.get(KafkaAdapter.ErrorHeader)).toBeUndefined();
    expect(reply.value).toBeUndefined();
  });

  it('Should reply with the payload or the errors of an OperationResult', async () => {
    const ok = await request('kafka-rpc-result', 'ok');
    expect(JSON.parse(ok.value)).toStrictEqual({ id: '2' });
    const failed = await request('kafka-rpc-result', 'error');
    expect(failed.headers.get(KafkaAdapter.ErrorHeader)).toStrictEqual('true');
    expect(JSON.parse(failed.value).errors[0].message).toStrictEqual(
      'In result',
    );
  });

  describe('response channels', () => {
    /** Sends a message to `notify` and resolves with what it wrote to its channels. */
    const notify = async (value: string, key = 'n-' + randomUUID()) => {
      await send('kafka-rpc-notify', key, value);
      for (let i = 0; i < 100; i++) {
        const sent = replies.filter(
          m =>
            notifiedTopics.includes(m.topic) &&
            (m.key === key || m.key === 'custom') &&
            (m.key === key || m.headers.get('trace-id') === 't-' + key),
        );
        if (sent.length >= 2) return { key, sent };
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error('Nothing written to the response channels');
    };

    it('Should write the result to every response channel, with its key and headers', async () => {
      const { key, sent } = await notify('a@b.c');
      expect(sent.map(m => m.topic).sort()).toStrictEqual(notifiedTopics);
      for (const m of sent) {
        expect(m.key).toStrictEqual(key);
        expect(m.headers.get('trace-id')).toStrictEqual('t-' + key);
        expect(m.headers.get(KafkaAdapter.ErrorHeader)).toBeUndefined();
        // The write-only field is left out
        expect(JSON.parse(m.value)).toStrictEqual({ id: '3', to: 'a@b.c' });
      }
    });

    it('Should take the key the handler gives', async () => {
      const { sent } = await notify('custom-key');
      expect(sent.map(m => m.key)).toStrictEqual(['custom', 'custom']);
    });

    it('Should write an error message when the handler throws', async () => {
      const { sent } = await notify('fail');
      for (const m of sent) {
        expect(m.headers.get(KafkaAdapter.ErrorHeader)).toStrictEqual('true');
        expect(JSON.parse(m.value).errors[0].message).toStrictEqual(
          'No notice',
        );
      }
    });

    it('Should write an error message when a required response header is null', async () => {
      const { sent } = await notify('null-header');
      for (const m of sent) {
        expect(m.headers.get(KafkaAdapter.ErrorHeader)).toStrictEqual('true');
        expect(JSON.parse(m.value).errors[0].message).toMatch(
          /needs the header "trace-id"/,
        );
      }
    });

    it('Should write an error message when a required response header is missing', async () => {
      const { sent } = await notify('no-header');
      for (const m of sent) {
        expect(m.headers.get(KafkaAdapter.ErrorHeader)).toStrictEqual('true');
        expect(JSON.parse(m.value).errors[0].message).toMatch(
          /needs the header "trace-id"/,
        );
      }
    });

    it('Should reply only to the requester of a request', async () => {
      const count = replies.filter(m =>
        notifiedTopics.includes(m.topic),
      ).length;
      const reply = await request('kafka-rpc-notify', 'rpc');
      expect(reply.topic).toStrictEqual(REPLY_TOPIC);
      expect(JSON.parse(reply.value)).toStrictEqual({ id: '3', to: 'rpc' });
      await new Promise(r => setTimeout(r, 500));
      expect(
        replies.filter(m => notifiedTopics.includes(m.topic)).length,
      ).toStrictEqual(count);
    });

    it('Should not start with a response channel pattern', async () => {
      @MQController()
      class PatternController {
        @(MQOperation('string', { channel: 'kafka-rpc-pattern' }).Response(
          'string',
          { channel: /^kafka-rpc-out-.+$/ },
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
          platform: KafkaAdapter.PlatformName,
          name: 'PatternApi',
          controllers: [PatternController],
        },
      });
      const patternAdapter = new KafkaAdapter(document, {
        client: {
          // Nothing listens here: the check comes before the broker is contacted
          bootstrapBrokers: ['localhost:1'],
          retries: 0,
          clientId: 'kafka-rpc-test',
          autocreateTopics: true,
        },
        logger: { log() {}, error() {} } as any,
      });
      try {
        await expect(patternAdapter.start()).rejects.toThrow(
          /needs named topics/,
        );
      } finally {
        await patternAdapter.close(true);
      }
    });
  });
});
