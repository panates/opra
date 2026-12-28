import 'reflect-metadata';
import {
  ApiDocument,
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  HttpController,
  HttpOperation,
  HttpStatusCode,
  MimeTypes,
  OpraSchema,
} from '@opra/common';
import { ExpressAdapter } from '@opra/http';
import { expect } from 'expect';
import express, { type Express } from 'express';
import supertest from 'supertest';

@ComplexType()
class Region {
  @ApiField({ type: 'string' })
  declare code?: string | null;
}

@ComplexType()
class Place {
  @ApiField({ type: 'string', required: true })
  declare name: string | null;

  @ApiField({ type: 'string' })
  declare note?: string | null;

  @ApiField({ type: Region })
  declare region?: Region | null;
}

const value = { name: 'Remote', note: null, region: { code: null } };

@HttpController({ path: 'places' })
class PlacesController {
  @(HttpOperation.GET({ path: 'json' }).Response(HttpStatusCode.OK, {
    type: Place,
    contentType: MimeTypes.json,
    allowNullOptionals: true,
  }))
  json() {
    return value;
  }

  @(HttpOperation.GET({ path: 'opra' }).Response(HttpStatusCode.OK, {
    type: Place,
    contentType: MimeTypes.opra_response_json,
    allowNullOptionals: true,
  }))
  opra() {
    return value;
  }

  @(HttpOperation.GET({ path: 'list' }).Response(HttpStatusCode.OK, {
    type: Place,
    isArray: true,
    allowNullOptionals: true,
  }))
  list() {
    return [value, { name: 'Near' }];
  }

  @(HttpOperation.GET({ path: 'required' }).Response(HttpStatusCode.OK, {
    type: Place,
    allowNullOptionals: true,
  }))
  required() {
    return { name: null };
  }

  @(HttpOperation.GET({ path: 'default' }).Response(HttpStatusCode.OK, {
    type: Place,
  }))
  default() {
    return value;
  }
}

describe('http:Response allowNullOptionals', () => {
  let document: ApiDocument;
  let app: Express;
  let adapter: ExpressAdapter;

  before(async () => {
    const built = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'Test', version: '1' },
      types: [Region, Place],
      api: {
        transport: 'http',
        name: 'TestApi',
        controllers: [PlacesController],
      },
    });
    document = built;
    app = express();
    adapter = new ExpressAdapter(app, document);
  });

  after(async () => adapter.close());

  it('Should send null for optional fields, in nested objects too', async () => {
    const resp = await supertest(app).get('/places/json');
    expect(resp.status).toEqual(200);
    expect(resp.body).toEqual(value);
  });

  it('Should send null inside an OperationResult', async () => {
    const resp = await supertest(app).get('/places/opra');
    expect(resp.status).toEqual(200);
    expect(resp.body.payload).toEqual(value);
  });

  it('Should send null in the items of an array', async () => {
    const resp = await supertest(app).get('/places/list');
    expect(resp.status).toEqual(200);
    expect(resp.body).toEqual([value, { name: 'Near' }]);
  });

  it('Should still refuse null for a required field', async () => {
    const resp = await supertest(app).get('/places/required');
    expect(resp.status).toEqual(500);
  });

  it('Should refuse null for optional fields when the option is not set', async () => {
    const resp = await supertest(app).get('/places/default');
    expect(resp.status).toEqual(500);
  });

  it('Should keep the option in an exported document', async () => {
    const imported = await ApiDocumentFactory.createDocument(
      JSON.parse(JSON.stringify(document.export())),
    );
    const { operations } = imported.getHttpApi().findController('Places')!;
    expect(operations.get('json')!.responses[0].allowNullOptionals).toEqual(
      true,
    );
    expect(operations.get('default')!.responses[0].toJSON()).not.toHaveProperty(
      'allowNullOptionals',
    );
  });
});
