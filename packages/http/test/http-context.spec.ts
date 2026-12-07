import { ApiDocument, HttpOperation } from '@opra/common';
import {
  ExpressAdapter,
  HttpContext,
  HttpRequest,
  HttpResponse,
  IncomingMessageHost,
  ServerResponseHost,
} from '@opra/http';
import cookieParser from 'cookie-parser';
import { expect } from 'expect';
import express, { type Express } from 'express';
import { createTestApi } from './_support/test-api/index.js';

describe('http:HttpContext', () => {
  let document: ApiDocument;
  let app: Express;
  let adapter: ExpressAdapter;

  function createContext(operation: HttpOperation, request: HttpRequest) {
    const response = HttpResponse.create(ServerResponseHost.create(request));
    return new HttpContext({
      __adapter: adapter,
      __oprDef: operation,
      __contDef: operation.owner,
      platform: 'express',
      request,
      response,
    });
  }

  before(async () => {
    document = await createTestApi();
    app = express();
    app.use(cookieParser());
    adapter = new ExpressAdapter(app, document);
  });

  after(async () => adapter.close());

  it('Should getMultipartReader() use the adapter scope', async () => {
    // The reader used to get no scope, so fields were decoded unscoped
    const controller = document.getHttpApi().findController('Files');
    const operation = controller!.operations.get('post')!;
    const context = createContext(
      operation,
      HttpRequest.create(
        IncomingMessageHost.create({
          method: 'POST',
          url: '/Files',
          headers: { 'Content-Type': 'multipart/form-data; boundary=x' },
        }),
      ),
    );
    const oldScope = adapter.scope;
    adapter.scope = 'admin';
    try {
      const reader = await context.getMultipartReader();
      expect(reader.scope).toStrictEqual('admin');
    } finally {
      adapter.scope = oldScope;
    }
  });

  it('Should getBody() retrieve json body content', async () => {
    const controller = document.getHttpApi().findController('Customer');
    const operation = controller!.operations.get('update')!;
    const context = createContext(
      operation,
      HttpRequest.create(
        await IncomingMessageHost.from(
          [
            'PATCH /Customer@1 HTTP/1.1',
            'Content-Type: application/json',
            'Transfer-Encoding: chunked',
            '',
            'F',
            '{"active":true}',
            '0',
            '',
          ].join('\r\n'),
        ),
      ),
    );
    context.request.params.customerId = 1;
    await adapter.parseRequest(context);
    const body = await context.getBody();
    expect(body).toEqual({ active: true });
  });

  it('Should getBody() retrieve yaml body content', async () => {
    const controller = document.getHttpApi().findController('Customer');
    const operation = controller!.operations.get('update')!;
    const context = createContext(
      operation,
      HttpRequest.create(
        await IncomingMessageHost.from(
          [
            'PATCH /Customer@1 HTTP/1.1',
            'Content-Type: text/yaml',
            'Transfer-Encoding: chunked',
            '',
            'C',
            'active: true',
            '0',
            '',
          ].join('\r\n'),
        ),
      ),
    );
    context.request.params.customerId = 1;
    await adapter.parseRequest(context);
    const body = await context.getBody();
    expect(body).toEqual({ active: true });
  });

  it('Should validate body content', async () => {
    const controller = document.getHttpApi().findController('Customer');
    const operation = controller!.operations.get('update')!;
    const context = createContext(
      operation,
      HttpRequest.create(
        await IncomingMessageHost.from(
          [
            'PATCH /Customer HTTP/1.1',
            'Content-Type: application/json',
            'Transfer-Encoding: chunked',
            '',
            'C',
            '{"rate":"x"}',
            '0',
            '',
          ].join('\r\n'),
        ),
      ),
    );
    await expect(() => adapter.parseRequest(context)).rejects.toThrow(
      'Value must be a number',
    );
  });

  it('Should return MultipartReader if content is multipart', async () => {
    const controller = document.getHttpApi().findController('Files');
    const operation = controller!.operations.get('post')!;
    const s = [
      '--AaB03x',
      'content-disposition: form-data; name="notes"',
      '',
      'Joe Blow\r\nalmost tricked you!',
      '',
      '--AaB03x',
      'content-disposition: form-data; name="file1"; filename="file1.txt"',
      'Content-Type: text/plain',
      '',
      '... contents of file1.txt ...',
      '--AaB03x',
      'content-disposition: form-data; name="notes2"',
      '',
      'Ignore this!',
      '',
      '--AaB03x--',
    ].join('\r\n');
    const context = createContext(
      operation,
      HttpRequest.create(
        await IncomingMessageHost.from(
          [
            'PATCH /Customer HTTP/1.1',
            'Content-Type: multipart/form-data; boundary=AaB03x',
            'Content-Length: ' + s.length,
            '',
            s,
            '',
          ].join('\r\n'),
        ),
      ),
    );
    await adapter.parseRequest(context);
    const reader = await context.getMultipartReader();
    let parts = await reader.getAll();
    expect(parts).toBeDefined();
    expect(parts.length).toEqual(3);
    parts = await context.getBody();
    expect(parts).toBeDefined();
    expect(parts.length).toEqual(3);
  });
});
