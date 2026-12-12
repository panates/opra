import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  MQController,
  MQOperation,
  OpraSchema,
} from '@opra/common';
import { KafkaAdapter, type KafkaContext } from '@opra/kafka';

export const kafkaBrokerHost = process.env.KAFKA_BROKER || 'localhost:9092';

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
  @(MQOperation(Mail, { channel: 'kafka-client-mail', keyType: 'string' })
    .Kafka({ consumer: 'kafka-client' })
    .Header('priority', 'integer'))
  sendMail(ctx: KafkaContext) {
    return ctx.key;
  }

  @(MQOperation('string', { channel: /^kafka-client-notice-.+$/ }).Kafka({
    consumer: 'kafka-client',
  }))
  notice(ctx: KafkaContext) {
    return ctx.key;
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
      platform: KafkaAdapter.PlatformName,
      name: 'MailApi',
      controllers: [MailController],
    },
  });
}

/**
 * Starts a Kafka adapter with the mail API. `next(operation, key)` resolves with the context of
 * the next message the operation handles with that key.
 */
export async function startTestAdapter() {
  const document = await createTestDocument();
  const adapter = new KafkaAdapter(document, {
    client: {
      bootstrapBrokers: [kafkaBrokerHost],
      clientId: 'kafka-client-test',
    },
    logger: { log() {}, error() {} } as any,
  });
  const received: KafkaContext[] = [];
  const waiters = new Set<() => void>();
  adapter.on('context-finish', (ctx: KafkaContext) => {
    received.push(ctx);
    waiters.forEach(w => w());
  });
  await adapter.start();
  return {
    adapter,
    document,
    next(operation: string, key: string, timeout = 10000) {
      const find = () =>
        received.find(c => c.__oprDef?.name === operation && c.key === key);
      return new Promise<KafkaContext>((resolve, reject) => {
        const found = find();
        if (found) return resolve(found);
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(new Error(`No "${operation}" message with key "${key}"`));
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
    close: () => adapter.close(true),
  };
}
