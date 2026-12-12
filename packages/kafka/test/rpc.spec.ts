import { randomUUID } from 'node:crypto';
import { KafkaAdapter } from '@opra/kafka';
import {
  Consumer,
  type Message,
  Producer,
  stringDeserializers,
  stringSerializers,
} from '@platformatic/kafka';
import { expect } from 'expect';
import { RpcController, startRpcAdapter } from './_support/rpc-api/index.js';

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
      topics: [REPLY_TOPIC],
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

  it('Should not reply from an operation without a response, nor show it the reply headers', async () => {
    const key = 'watch-' + randomUUID();
    const count = replies.length;
    await send('kafka-rpc-watch', key, 'x', {
      [KafkaAdapter.ReplyToHeader]: REPLY_TOPIC,
      [KafkaAdapter.CorrelationIdHeader]: key,
      'trace-id': 't1',
    });
    for (let i = 0; i < 100; i++) {
      if (RpcController.calls.has('watch:' + key)) break;
      await new Promise(r => setTimeout(r, 100));
    }
    expect(RpcController.headers.get(key)).toStrictEqual({ 'trace-id': 't1' });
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
});
