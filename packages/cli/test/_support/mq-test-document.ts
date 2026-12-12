import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  MQController,
  MQOperation,
  OpraSchema,
} from '@opra/common';

@ComplexType({ description: 'A mail to send' })
export class Mail {
  @ApiField({ readonly: true })
  declare id?: string;

  @ApiField({ required: true })
  declare to: string;

  @ApiField()
  declare subject?: string;
}

@(MQController({ description: 'Mails' })
  .Header('trace-id', 'string')
  .Header(/^x-.+$/, 'string'))
export class MailController {
  /** A mail with a key and a required header; the consumer replies */
  @(MQOperation(Mail, {
    channel: 'mail-send',
    keyType: 'string',
    description: 'Sends a mail',
  })
    .Header('priority', { type: 'integer', required: true })
    .Header('trace-id', { type: 'number', description: 'Trace number' })
    .Response(Mail, { channel: 'mail-sent' }))
  sendMail() {
    return;
  }

  @MQOperation('string', { channel: ['notice-a', 'notice-b'] })
  notice() {
    return;
  }

  @MQOperation('string', { channel: /^sms-.+$/ })
  sms() {
    return;
  }

  @MQOperation('integer', { channel: 'counter' })
  count() {
    return;
  }
}

/**
 * Creates a message queue API document for a platform, read back from its schema as from a
 * file or a server.
 *
 * @param platform - The platform, such as `kafka`.
 */
export async function createMQTestDocument(platform: string) {
  const document = await ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'MailApi', version: '1' },
    types: [Mail],
    api: {
      transport: 'mq',
      platform,
      name: 'MailApi',
      controllers: [MailController],
    },
  });
  return ApiDocumentFactory.createDocument(
    JSON.parse(JSON.stringify(document.export())),
  );
}
