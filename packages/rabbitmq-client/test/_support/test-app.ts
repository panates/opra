import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  MQController,
  MQOperation,
  OpraSchema,
} from '@opra/common';
import { RabbitmqAdapter, type RabbitmqContext } from '@opra/rabbitmq';

export const rabbitmqHost = process.env.RABBITMQ_HOST;

@ComplexType({ description: 'A mail to send' })
export class Mail {
  @ApiField({ required: true })
  declare to: string;

  @ApiField()
  declare subject?: string;

  @ApiField()
  declare sentAt?: Date;
}

@(MQController({ description: 'Mails' }).Header('trace-id', 'string'))
export class MailController {
  @(MQOperation(Mail, { channel: 'rabbitmq-client-mail' })
    .RabbitMQ({})
    .Header('priority', 'integer'))
  sendMail(ctx: RabbitmqContext) {
    return void ctx;
  }

  @(MQOperation('string', { channel: 'rabbitmq-client-notice' }).RabbitMQ({}))
  notice(ctx: RabbitmqContext) {
    return void ctx;
  }
}

/**
 * Creates the mail API document.
 */
export async function createTestDocument() {
  return ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'MailApi', version: '1' },
    types: [Mail],
    api: {
      transport: 'mq',
      platform: RabbitmqAdapter.PlatformName,
      name: 'MailApi',
      controllers: [MailController],
    },
  });
}

/**
 * Starts a RabbitMQ adapter with the mail API. `next(operation, test)` resolves with the context
 * of the next message of the operation that passes `test`.
 */
export async function startTestAdapter() {
  const document = await createTestDocument();

  const adapter = new RabbitmqAdapter(document, {
    connection: rabbitmqHost,
    logger: { log() {}, error() {} } as any,
  });
  const received: RabbitmqContext[] = [];
  const waiters = new Set<() => void>();
  adapter.on('context-finish', (ctx: RabbitmqContext) => {
    received.push(ctx);
    waiters.forEach(w => w());
  });
  await adapter.start();
  return {
    adapter,
    next(
      operation: string,
      test: (ctx: RabbitmqContext) => boolean,
      timeout = 10000,
    ) {
      const find = () =>
        received.find(c => c.__oprDef?.name === operation && test(c));
      return new Promise<RabbitmqContext>((resolve, reject) => {
        const found = find();
        if (found) return resolve(found);
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(new Error(`No "${operation}" message arrived`));
        }, timeout);
        const check = () => {
          const ctx = find();
          if (!ctx) return;
          clearTimeout(timer);
          waiters.delete(check);
          resolve(ctx);
        };
        waiters.add(check);
      });
    },
    close: () => adapter.close(),
  };
}
