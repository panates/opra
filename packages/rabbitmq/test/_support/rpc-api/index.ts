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
import type { RabbitmqContext } from '../../../src/index.js';
import { RabbitmqAdapter } from '../../../src/index.js';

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

/** Operations that reply, each on its own queue. */
@MQController({ description: 'RPC tests' })
export class RpcController {
  static calls: string[] = [];

  @(MQOperation(RpcMail, { channel: 'rabbitmq-rpc-mail' })
    .RabbitMQ({})
    .Response(RpcMailResult))
  sendMail(ctx: RabbitmqContext) {
    RpcController.calls.push('sendMail:' + ctx.content.to);
    return {
      id: '1',
      to: ctx.content.to,
      secret: 's',
    };
  }

  @(MQOperation('string', { channel: 'rabbitmq-rpc-fail' }).RabbitMQ({}))
  fail() {
    throw new NotFoundError({ message: 'No mail box', code: 'NO_BOX' });
  }

  @(MQOperation('string', { channel: 'rabbitmq-rpc-void' }).RabbitMQ({}))
  nothing() {
    return;
  }

  @(MQOperation('string', { channel: 'rabbitmq-rpc-noresponse' }).RabbitMQ({}))
  noResponse() {
    return 'not declared';
  }

  @(MQOperation('string', { channel: 'rabbitmq-rpc-result' })
    .RabbitMQ({})
    .Response(RpcMailResult))
  result(ctx: RabbitmqContext) {
    if (ctx.content === 'error')
      return new OperationResult({ errors: [{ message: 'In result' } as any] });
    return new OperationResult({ payload: { id: '2', secret: 's' } });
  }

  /** Responds on two queues, with a required response header. */
  @(MQOperation('string', { channel: 'rabbitmq-rpc-notify' })
    .RabbitMQ({})
    .Response(RpcMailResult, {
      channel: ['rabbitmq-rpc-notified-1', 'rabbitmq-rpc-notified-2'],
    })
    .Header('trace-id', { type: 'string', required: true }))
  notify(ctx: RabbitmqContext) {
    RpcController.calls.push('notify:' + ctx.content);
    if (ctx.content === 'fail')
      throw new NotFoundError({ message: 'No notice' });
    if (ctx.content === 'null-header') ctx.responseHeaders['trace-id'] = null;
    else if (ctx.content !== 'no-header')
      ctx.responseHeaders['trace-id'] = 't-' + ctx.content;
    return { id: '3', to: ctx.content, secret: 's' };
  }

  @(MQOperation('string', { channel: 'rabbitmq-rpc-manual' })
    .RabbitMQ({})
    .Response('string'))
  async manual(ctx: RabbitmqContext) {
    await ctx.reply('manual');
    return 'ignored';
  }
}

export async function createRpcDocument() {
  return ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'RpcApi', version: '1' },
    types: [RpcMail, RpcMailResult],
    api: {
      transport: 'mq',
      platform: RabbitmqAdapter.PlatformName,
      name: 'RpcApi',
      controllers: [RpcController],
    },
  });
}
