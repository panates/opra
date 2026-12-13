import { ApiDocumentFactory, OpraSchema } from '@opra/common';

/** An MQ document with a field in the `internal` scope only and a referenced document. */
export async function createEventsDocument(name = 'Events') {
  return ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'Event API', version: '2.1' },
    references: {
      shared: {
        spec: OpraSchema.SpecVersion,
        info: { title: 'Shared types' },
        types: {
          Address: {
            kind: 'ComplexType',
            fields: { city: { type: 'string' } },
          },
        },
      },
    },
    types: {
      Notice: {
        kind: 'ComplexType',
        fields: {
          text: { type: 'string' },
          secret: { type: 'string', scopePattern: 'internal' },
          address: { type: 'shared:Address' },
        },
      },
    },
    api: {
      transport: 'mq',
      platform: 'kafka',
      name,
      controllers: {},
    },
  } as any);
}
