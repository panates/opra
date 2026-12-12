import { ApiDocumentFactory, OpraSchema } from '@opra/common';
import { ApiCatalog } from '@opra/core';
import { expect } from 'expect';
import { createEventsDocument } from './_support/events-document.js';

describe('core:ApiCatalog', () => {
  it('Should list the registered APIs in their order', async () => {
    const catalog = new ApiCatalog();
    catalog.register(await createEventsDocument('Events'));
    catalog.register(await createEventsDocument('Other'), { name: 'renamed' });
    expect(catalog.size).toStrictEqual(2);
    expect(catalog.list()).toStrictEqual([
      {
        name: 'Events',
        transport: 'mq',
        platform: 'kafka',
        title: 'Event API',
        version: '2.1',
      },
      {
        name: 'renamed',
        transport: 'mq',
        platform: 'kafka',
        title: 'Event API',
        version: '2.1',
      },
    ]);
  });

  it('Should refuse a document without an API and a second API of the same name', async () => {
    const catalog = new ApiCatalog();
    const document = await createEventsDocument();
    catalog.register(document);
    // The same document again changes nothing
    catalog.register(document);
    const noApi = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
    });
    expect(() => catalog.register(noApi)).toThrow(/no API/);
    const other = await createEventsDocument();
    expect(() => catalog.register(other)).toThrow(
      'An API named "Events" is already published',
    );
    expect(catalog.unregister('Events')).toStrictEqual(true);
    catalog.register(other);
    expect(catalog.get('Events')!.document).toBe(other);
  });

  it('Should export the schema in the scope the API was registered with', async () => {
    const catalog = new ApiCatalog();
    const document = await createEventsDocument();
    catalog.register(document, { scope: 'internal' });
    catalog.register(document, { name: 'public' });
    const internal = JSON.parse(catalog.exportSchema('Events')!);
    expect(Object.keys(internal.types.Notice.fields)).toStrictEqual([
      'text',
      'secret',
      'address',
    ]);
    // The same document in another scope is not served from the first one's cache
    const pub = JSON.parse(catalog.exportSchema('public')!);
    expect(Object.keys(pub.types.Notice.fields)).toStrictEqual([
      'text',
      'address',
    ]);
    expect(internal.api).toMatchObject({ transport: 'mq', name: 'Events' });
    expect(catalog.exportSchema('nothing')).toBeUndefined();
  });

  it('Should export a referenced document by its id', async () => {
    const catalog = new ApiCatalog();
    const document = await createEventsDocument();
    catalog.register(document);
    const root = JSON.parse(catalog.exportSchema('Events')!);
    const id = root.references.shared.id;
    const shared = JSON.parse(catalog.exportSchema('Events', { id })!);
    expect(shared.info.title).toStrictEqual('Shared types');
    expect(Object.keys(shared.types)).toStrictEqual(['Address']);
    expect(() => catalog.exportSchema('Events', { id: 'nope' })).toThrow(
      RangeError,
    );
  });
});
