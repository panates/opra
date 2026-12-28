import 'reflect-metadata';
import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  HttpController,
  HttpOperation,
  HttpStatusCode,
  OpraSchema,
} from '@opra/common';
import { ExpressAdapter, HttpContext } from '@opra/http';
import { expect } from 'expect';
import express, { type Express } from 'express';
import supertest from 'supertest';

@ComplexType()
class User {
  @ApiField({ type: 'string' })
  declare name?: string;

  @ApiField({ type: 'integer' })
  declare level?: number;

  @ApiField({ type: 'string', writeonly: true })
  declare password?: string;

  @ApiField({ type: () => User })
  declare manager?: User;
}

const user = (name: string, manager?: any) => ({
  name,
  password: 'secret-' + name,
  manager,
});

@HttpController({ path: 'users' })
class UsersController {
  @(HttpOperation.GET().Response(HttpStatusCode.OK, { type: User }))
  get() {
    return user('a', user('b', user('c', user('d'))));
  }

  @(HttpOperation.POST()
    .RequestContent(User)
    .Response(HttpStatusCode.OK, { type: User }))
  async post(ctx: HttpContext) {
    return ctx.getBody();
  }
}

describe('http:A type that refers to itself', () => {
  let app: Express;
  let adapter: ExpressAdapter;

  before(async () => {
    const document = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'Test', version: '1' },
      types: [User],
      api: {
        transport: 'http',
        name: 'TestApi',
        controllers: [UsersController],
      },
    });
    app = express();
    adapter = new ExpressAdapter(app, document);
  });

  after(async () => adapter.close());

  it('Should not send a write-only field at any depth', async () => {
    const resp = await supertest(app).get('/users');
    expect(resp.status).toEqual(200);
    expect(resp.body).toEqual({
      name: 'a',
      manager: { name: 'b', manager: { name: 'c', manager: { name: 'd' } } },
    });
  });

  it('Should validate the request body at any depth', async () => {
    const body = (level: any) => ({
      name: 'a',
      manager: { name: 'b', manager: { name: 'c', manager: { level } } },
    });
    const ok = await supertest(app).post('/users').send(body(1));
    expect(ok.status).toEqual(200);
    expect(ok.body).toEqual(body(1));
    const bad = await supertest(app).post('/users').send(body('abc'));
    expect(bad.status).toEqual(400);
  });
});
