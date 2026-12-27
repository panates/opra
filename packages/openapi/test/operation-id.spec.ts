import 'reflect-metadata';
import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  HttpController,
  HttpOperation,
  OpraSchema,
} from '@opra/common';
import { expect } from 'expect';
import { OpenApiDocumentFactory } from '../src/index.js';

@ComplexType({ description: 'A note' })
class Note {
  @ApiField({ description: 'Note body' })
  declare text: string;
}

@HttpController({ path: 'Items' })
class ItemsController {
  @(HttpOperation.GET({ title: 'Get item' }).Response(200, {
    description: 'The item',
    type: Note,
  }))
  get() {
    //
  }
}

@HttpController({ path: 'Orders', controllers: [ItemsController] })
class OrdersController {
  @HttpOperation.GET()
  get() {
    //
  }

  @HttpOperation.POST()
  place() {
    //
  }
}

@HttpController({ path: 'Customers' })
class CustomersController {
  @HttpOperation.GET()
  get() {
    //
  }

  @HttpOperation.POST()
  Orders_get() {
    //
  }
}

function createDocument() {
  return ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'Notes API', version: 'v1' },
    types: [Note],
    api: {
      transport: 'http',
      name: 'TestApi',
      servers: [{ url: 'http://x.test', description: 'Production' }],
      sections: [{ name: 'Notes', title: 'All notes' }],
      controllers: [OrdersController, CustomersController],
    },
    translations: {
      tr: {
        info: { title: 'Notlar API' },
        types: {
          Note: {
            description: 'Bir not',
            fields: { text: { description: 'Not metni' } },
          },
        },
        api: {
          servers: { 'http://x.test': { description: 'Üretim' } },
          sections: { Notes: { title: 'Bütün notlar' } },
          controllers: {
            Orders: {
              controllers: {
                Items: {
                  operations: {
                    get: {
                      title: 'Öğeyi getir',
                      responses: { '200': { description: 'Öğe' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
}

describe('openapi:operationId', () => {
  it('Should be unique, and stay the operation name where it already is', async () => {
    const { paths } = OpenApiDocumentFactory.generate(await createDocument());
    expect(paths['/Orders'].post!.operationId).toStrictEqual('place');
    expect(paths['/Orders/Items'].get!.operationId).toStrictEqual(
      'Orders_Items_get',
    );
    expect(paths['/Customers'].get!.operationId).toStrictEqual('Customers_get');
    // `Orders_get` is the real name of another operation.
    expect(paths['/Customers'].post!.operationId).toStrictEqual('Orders_get');
    expect(paths['/Orders'].get!.operationId).toStrictEqual('Orders_get2');
  });
});

describe('openapi:lang', () => {
  it('Should use the texts of the source when no language is given', async () => {
    const out = OpenApiDocumentFactory.generate(await createDocument());
    expect(out.info.title).toStrictEqual('Notes API');
    expect(out.tags).toStrictEqual([
      { name: 'Notes', 'x-displayName': 'All notes' },
    ]);
    expect(out.components!.schemas!.Note.description).toStrictEqual('A note');
  });

  it('Should resolve every text in the requested language', async () => {
    const out = OpenApiDocumentFactory.generate(await createDocument(), {
      lang: 'tr',
    });
    expect(out.info.title).toStrictEqual('Notlar API');
    expect(out.servers![0].description).toStrictEqual('Üretim');
    expect(out.tags).toStrictEqual([
      { name: 'Notes', 'x-displayName': 'Bütün notlar' },
    ]);
    const op = out.paths['/Orders/Items'].get!;
    expect(op.summary).toStrictEqual('Öğeyi getir');
    expect(op.responses['200'].description).toStrictEqual('Öğe');
    const note = out.components!.schemas!.Note;
    expect(note.description).toStrictEqual('Bir not');
    expect(note.properties!.text.description).toStrictEqual('Not metni');
  });
});
