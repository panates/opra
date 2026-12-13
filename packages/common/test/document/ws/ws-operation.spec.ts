import 'reflect-metadata';
import {
  type ApiDocument,
  ApiDocumentFactory,
  ApiField,
  ArrayType,
  ComplexType,
  OpraSchema,
  WSController,
  WSOperation,
  WsParam,
} from '@opra/common';
import { expect } from 'expect';

@ComplexType()
class Mail {
  @ApiField({ required: true })
  declare to: string;
}

@ComplexType()
class MailResult {
  @ApiField()
  declare id: string;
}

@WSController()
class MailController {
  @WSOperation({ event: 'send-mail', response: MailResult })
  sendMail(_ctx: any, @WsParam(Mail, { required: true }) _mail: Mail) {
    return [_ctx, _mail];
  }

  @WSOperation({ event: /^mail:.+$/i })
  anyMail() {}

  @WSOperation({ event: 'send-mails' })
  sendMails(
    _ctx: any,
    @WsParam(ArrayType(Mail)) _mails: Mail[],
    @WsParam(String) _note?: string,
  ) {
    return [_ctx, _mails, _note];
  }
}

describe('common:WSOperation', () => {
  let doc: ApiDocument;

  before(async () => {
    doc = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      types: [Mail, MailResult],
      api: {
        transport: 'ws',
        name: 'MailApi',
        controllers: [MailController],
      },
    });
  });

  it('Should keep whether an argument is required', () => {
    const operation = doc
      .getWsApi()
      .findController('Mail')!
      .operations.get('sendMail')!;
    expect(operation.arguments[0].required).toStrictEqual(true);
  });

  it('Should export the response type, the arguments and a RegExp event', () => {
    const controller = doc.getWsApi().findController('Mail')!;
    expect(controller.operations.get('sendMail')!.toJSON()).toStrictEqual({
      kind: 'WSOperation',
      event: 'send-mail',
      arguments: [{ type: 'Mail', required: true }],
      response: 'MailResult',
    });
    expect(controller.operations.get('anyMail')!.toJSON().event).toStrictEqual(
      '/^mail:.+$/i',
    );
  });

  it('Should read the operations back from the schema', async () => {
    const back = await ApiDocumentFactory.createDocument(
      JSON.parse(JSON.stringify(doc.export())),
    );
    const controller = back.getWsApi().findController('Mail')!;
    const sendMail = controller.operations.get('sendMail')!;
    expect(sendMail.response?.name).toStrictEqual('MailResult');
    expect(
      sendMail.arguments.map(a => [a.type.name, a.required]),
    ).toStrictEqual([['Mail', true]]);
    const sendMails = controller.operations.get('sendMails')!;
    expect(
      sendMails.arguments.map(a => [a.type.kind, a.required]),
    ).toStrictEqual([
      ['ArrayType', undefined],
      ['SimpleType', undefined],
    ]);
    const anyMail = controller.operations.get('anyMail')!;
    expect(anyMail.event).toBeInstanceOf(RegExp);
    expect((anyMail.event as RegExp).test('MAIL:x')).toStrictEqual(true);
  });
});
