import 'reflect-metadata';
import { type ApiDocument, ApiDocumentFactory, OpraSchema } from '@opra/common';
import { expect } from 'expect';
import { parseRegExp } from '../../../src/document/utils/parse-regexp.util.js';

/** Exports a document to JSON and reads it back, as a client reads a served schema. */
async function roundTrip(doc: ApiDocument) {
  const schema: any = doc.export();
  // export() writes a reference as its id; put the referenced document in place
  for (const [ns, ref] of doc.references.entries()) {
    if (schema.references?.[ns]) schema.references[ns] = ref.export();
  }
  return ApiDocumentFactory.createDocument(JSON.parse(JSON.stringify(schema)));
}

describe('common:MQ schema round trip', () => {
  let doc: ApiDocument;

  before(async () => {
    doc = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      references: {
        m: {
          spec: OpraSchema.SpecVersion,
          types: {
            Mail: { kind: 'ComplexType', fields: { to: { type: 'string' } } },
          },
        },
      },
      api: {
        transport: 'mq',
        platform: 'kafka',
        name: 'MailApi',
        controllers: {
          Mail: {
            kind: 'MQController',
            headers: [{ name: '/^x-.+$/i', type: 'string' }],
            operations: {
              send: {
                kind: 'MQOperation',
                channel: '/^mail-.+$/',
                type: 'm:Mail',
                keyType: 'string',
                types: {
                  Note: {
                    kind: 'ComplexType',
                    fields: { text: { type: 'string' } },
                  },
                },
                response: {
                  channel: ['mail-sent', '/^mail-sent-.+$/'],
                  type: 'Note',
                },
              },
              audit: {
                kind: 'MQOperation',
                channel: ['audit', '/^audit-.+$/'],
                type: 'm:Mail',
              },
            },
          },
        },
      },
    } as any);
  });

  it('Should read a /source/flags channel of a schema as a RegExp', () => {
    const send = doc.getMqApi().findController('Mail')!.operations.get('send')!;
    expect(send.channel).toBeInstanceOf(RegExp);
    expect((send.channel as RegExp).test('mail-x')).toStrictEqual(true);
  });

  it('Should keep RegExp channels and the response channel', async () => {
    const back = await roundTrip(doc);
    const controller = back.getMqApi().findController('Mail')!;
    const send = controller.operations.get('send')!;
    expect(String(send.channel)).toStrictEqual('/^mail-.+$/');
    expect(send.channel).toBeInstanceOf(RegExp);
    expect(send.response!.channel).toStrictEqual([
      'mail-sent',
      /^mail-sent-.+$/,
    ]);
    expect(controller.operations.get('audit')!.channel).toStrictEqual([
      'audit',
      /^audit-.+$/,
    ]);
    expect(controller.headers[0].name).toStrictEqual(/^x-.+$/i);
  });

  it('Should keep the types of an operation and a type of a referenced document', async () => {
    const back = await roundTrip(doc);
    const send = back
      .getMqApi()
      .findController('Mail')!
      .operations.get('send')!;
    expect(send.types.get('Note')).toBeDefined();
    expect(send.response!.type.name).toStrictEqual('Note');
    expect(send.type.name).toStrictEqual('Mail');
    expect(send.keyType?.name).toStrictEqual('string');
    expect(
      (doc.export() as any).api.controllers.Mail.operations.send.type,
    ).toStrictEqual('m:Mail');
  });

  it('Should remove the flags parseRegExp is told to exclude', () => {
    expect(parseRegExp('/a/im', { excludeFlags: 'm' }).flags).toStrictEqual(
      'i',
    );
  });
});
