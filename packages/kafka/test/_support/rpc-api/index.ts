import { randomUUID } from 'node:crypto';
import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  MQController,
  MQOperation,
  NotFoundError,
  OperationResult,
  OpraSchema,
} from '@opra/common';
import { KafkaAdapter, type KafkaContext } from '@opra/kafka';

@ComplexType()
export class RpcMail {
  @ApiField({ required: true })
  declare to: string;
}

@ComplexType()
export class RpcMailResult {
  @ApiField()
  declare id?: string;

  @ApiField()
  declare to?: string;

  @ApiField({ writeonly: true })
  declare secret?: string;
}

/** Operations that reply, each on its own topic, in the consumer group of the adapter. */
@MQController({ description: 'RPC tests' })
export class RpcController {
  /** `<operation>:<key>` of every message handled. */
  static calls = new Set<string>();
  /** The context headers `watch` received, by key. */
  static headers = new Map<string, Record<string, any>>();

  @(MQOperation(RpcMail, {
    channel: 'kafka-rpc-mail',
    keyType: 'string',
  }).Response(RpcMailResult))
  sendMail(ctx: KafkaContext) {
    RpcController.calls.add('sendMail:' + ctx.key);
    return { id: '1', to: ctx.payload.to, secret: 's' };
  }

  @(MQOperation('string', {
    channel: 'kafka-rpc-fail',
    keyType: 'string',
  }).Response('string'))
  fail(ctx: KafkaContext) {
    RpcController.calls.add('fail:' + ctx.key);
    throw new NotFoundError({ message: 'No mail box', code: 'NO_BOX' });
  }

  @(MQOperation('string', {
    channel: 'kafka-rpc-void',
    keyType: 'string',
  }).Response('string'))
  nothing(ctx: KafkaContext) {
    RpcController.calls.add('nothing:' + ctx.key);
  }

  /** Responds on two channels, with a required response header. */
  @(MQOperation('string', { channel: 'kafka-rpc-notify', keyType: 'string' })
    .Response(RpcMailResult, {
      channel: ['kafka-rpc-notified-1', 'kafka-rpc-notified-2'],
      keyType: 'string',
    })
    .Header('trace-id', { type: 'string', required: true }))
  notify(ctx: KafkaContext) {
    RpcController.calls.add('notify:' + ctx.key);
    if (ctx.payload === 'fail')
      throw new NotFoundError({ message: 'No notice' });
    if (ctx.payload === 'null-header') ctx.responseHeaders['trace-id'] = null;
    else if (ctx.payload !== 'no-header')
      ctx.responseHeaders['trace-id'] = 't-' + ctx.key;
    if (ctx.payload === 'custom-key') ctx.responseKey = 'custom';
    return { id: '3', to: ctx.payload, secret: 's' };
  }

  /** Declares no response, so it replies only to a request, with an empty reply. */
  @MQOperation('string', { channel: 'kafka-rpc-watch', keyType: 'string' })
  watch(ctx: KafkaContext) {
    RpcController.calls.add('watch:' + ctx.key);
    RpcController.headers.set(ctx.key, ctx.headers);
    return 'watched';
  }

  @(MQOperation('string', {
    channel: 'kafka-rpc-result',
    keyType: 'string',
  }).Response(RpcMailResult))
  result(ctx: KafkaContext) {
    RpcController.calls.add('result:' + ctx.key);
    if (ctx.payload === 'error')
      return new OperationResult({ errors: [{ message: 'In result' } as any] });
    return new OperationResult({ payload: { id: '2', secret: 's' } });
  }
}

/** The topic of each operation, for warming up the consumer group. */
export const rpcTopics: Record<string, string> = {
  sendMail: 'kafka-rpc-mail',
  fail: 'kafka-rpc-fail',
  nothing: 'kafka-rpc-void',
  result: 'kafka-rpc-result',
  watch: 'kafka-rpc-watch',
  notify: 'kafka-rpc-notify',
};

/** The response channels of `notify`. */
export const notifiedTopics = ['kafka-rpc-notified-1', 'kafka-rpc-notified-2'];

export async function createRpcDocument() {
  return ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'RpcApi', version: '1' },
    types: [RpcMail, RpcMailResult],
    api: {
      transport: 'mq',
      platform: KafkaAdapter.PlatformName,
      name: 'RpcApi',
      controllers: [RpcController],
    },
  });
}

/**
 * Starts a Kafka adapter with the RPC API and waits until its consumer group reads every
 * topic: it gets its partitions some time after start and reads only messages sent after that.
 * `send(topic, key, value)` sends a message without a reply header.
 */
export async function startRpcAdapter(
  brokers: string[],
  send: (topic: string, key: string, value: string) => Promise<unknown>,
) {
  const adapter = new KafkaAdapter(await createRpcDocument(), {
    client: {
      bootstrapBrokers: brokers,
      clientId: 'kafka-rpc-test',
      autocreateTopics: true,
    },
    /* A group of its own: a test run that was killed stays a member of the group it used, and
     * the next run with that group waits for it to time out */
    defaults: {
      consumer: {
        bootstrapBrokers: brokers,
        clientId: 'kafka-rpc-test',
        groupId: 'kafka-rpc-' + randomUUID(),
      },
    },
    logger: { log() {}, error() {} } as any,
  });
  await adapter.start();
  await Promise.all(
    Object.entries(rpcTopics).map(async ([operation, topic]) => {
      for (let i = 0; i < 30; i++) {
        const key = 'warm-up-' + Date.now() + '-' + Math.random();
        await send(topic, key, JSON.stringify({ to: 'warm@up' }));
        for (let w = 0; w < 10; w++) {
          if (RpcController.calls.has(operation + ':' + key)) return;
          await new Promise(r => setTimeout(r, 100));
        }
      }
      throw new Error(`The consumer did not read "${topic}"`);
    }),
  );
  return adapter;
}
