import { ApiDocument, HttpHeaderCodes, OpraSchema } from '@opra/common';
import { expect } from 'expect';
import type { Observable } from 'rxjs';
import { finalize } from 'rxjs';
import type {
  FetchBackend,
  HttpEvent,
  HttpEventType,
  HttpHandler,
} from '../src/index.js';
import {
  FetchBackend as FetchBackendClass,
  HttpObserveType,
  HttpResponse,
  OpraHttpClient,
} from '../src/index.js';
import type { MockServer } from './_support/create-mock-server.js';
import { createMockServer } from './_support/create-mock-server.js';

describe('client:OpraClient', () => {
  let app: MockServer;
  let client: OpraHttpClient;

  after(() => app.server.close());

  before(async () => {
    app = await createMockServer();
    client = new OpraHttpClient(app.baseUrl, { document: app.api });
  });

  it('Should retrieve api document schema', async () => {
    expect(await client.fetchDocument()).toBeInstanceOf(ApiDocument);
  });

  it('Should getSchema() reject promise on error', async () => {
    const xClient = new OpraHttpClient('http://127.0.0.1:1001');
    await expect(() => xClient.fetchDocument()).rejects.toThrow(
      'Error fetching api schema',
    );
  });

  it('Should return OPRA headers', async () => {
    const resp = await client
      .request('auth/login', { params: { user: 'john' } })
      .getResponse();
    expect(app.lastResponse.get(HttpHeaderCodes.X_Opra_Version)).toStrictEqual(
      OpraSchema.SpecVersion,
    );
    expect(app.lastRequest.query.user).toStrictEqual('john');
    expect(resp.headers.get(HttpHeaderCodes.X_Opra_Version)).toStrictEqual(
      OpraSchema.SpecVersion,
    );
  });

  it('Should return body if observe=body or undefined', async () => {
    const body = await client
      .request('auth/login', { params: { user: 'john' } })
      .getBody();
    expect(app.lastRequest).toBeDefined();
    expect(app.lastRequest.method).toStrictEqual('GET');
    expect(app.lastRequest.url).toStrictEqual('/auth/login?user=john');
    expect(body).toEqual({ user: 'john', token: '123456' });
  });

  it('Should leave out undefined params and serialize the others for the server', async () => {
    await client
      .request('auth/login', {
        params: {
          user: 'john',
          limit: undefined,
          skip: null,
          projection: ['a', 'b'],
          since: new Date('2024-01-02T03:04:05.000Z'),
          filter: { a: 1 },
        } as any,
      })
      .getBody();
    const url = new URL(app.lastRequest.url, 'http://x');
    expect(url.searchParams.has('limit')).toStrictEqual(false);
    expect(url.searchParams.has('skip')).toStrictEqual(false);
    expect(url.searchParams.get('projection')).toStrictEqual('a,b');
    expect(url.searchParams.get('since')).toStrictEqual(
      '2024-01-02T03:04:05.000Z',
    );
    expect(url.searchParams.get('filter')).toStrictEqual('{"a":1}');
  });

  it('Should serialize a param the same way when given by name', async () => {
    await client
      .request('auth/login')
      .param('projection', ['a', 'b'])
      .param('user', 'john')
      .getBody();
    const url = new URL(app.lastRequest.url, 'http://x');
    expect(url.searchParams.get('projection')).toStrictEqual('a,b');
  });

  it('Should return Response object if observe=response or undefined', async () => {
    const resp = await client
      .request('auth/login', { params: { user: 'john' } })
      .getResponse();
    expect(app.lastRequest).toBeDefined();
    expect(app.lastRequest.method).toStrictEqual('GET');
    expect(app.lastRequest.url).toStrictEqual('/auth/login?user=john');
    expect(resp).toBeInstanceOf(HttpResponse);
    expect(resp.body).toEqual({ user: 'john', token: '123456' });
  });

  it('Should run interceptor chain', async () => {
    const callStack: string[] = [];
    const client2 = new OpraHttpClient(app.baseUrl, {
      document: app.api,
      interceptors: [
        {
          intercept(
            request: FetchBackend.RequestInit,
            next: HttpHandler,
          ): Observable<HttpEvent> {
            callStack.push('a1');
            return next.handle(request).pipe(
              finalize(() => {
                callStack.push('a2');
              }),
            );
          },
        },
        {
          intercept(
            request: FetchBackend.RequestInit,
            next: HttpHandler,
          ): Observable<HttpEvent> {
            callStack.push('b1');
            return next.handle(request).pipe(
              finalize(() => {
                callStack.push('b2');
              }),
            );
          },
        },
      ],
    });
    await client2.request('Customers@1').getResponse();
    expect(callStack).toEqual(['a1', 'b1', 'b2', 'a2']);
  });

  it('Should run functional interceptors', async () => {
    const callStack: string[] = [];
    const client2 = new OpraHttpClient(app.baseUrl, {
      document: app.api,
      interceptors: [
        (request, next) => {
          callStack.push('f1');
          return next(request).pipe(finalize(() => callStack.push('f2')));
        },
        {
          intercept(
            request: FetchBackend.RequestInit,
            next: HttpHandler,
          ): Observable<HttpEvent> {
            callStack.push('o1');
            return next
              .handle(request)
              .pipe(finalize(() => callStack.push('o2')));
          },
        },
      ],
    });
    await client2.request('Customers@1').getResponse();
    expect(callStack).toEqual(['f1', 'o1', 'o2', 'f2']);
  });

  it('Should subscribe events', done => {
    const expectedEvents = ['Sent', 'ResponseHeader', 'Response'];
    const receivedEvents: HttpEventType[] = [];
    client
      .request('auth/login', { params: { user: 'john' } })
      .observe(HttpObserveType.Events)
      .subscribe({
        next: event => {
          receivedEvents.push(event.type);
        },
        complete: () => {
          try {
            expect(expectedEvents).toStrictEqual(receivedEvents);
          } catch (e) {
            return done(e);
          }
          done();
        },
        error: done,
      });
  });

  it('Should let request values win over the defaults', async () => {
    const backend = new FetchBackendClass(app.baseUrl, {
      defaults: {
        credentials: 'include',
        cache: 'no-store',
        headers: new Headers(),
        params: new URLSearchParams(),
      },
    });
    const request: Request = (backend as any).prepareRequest({
      url: 'auth/login',
      method: 'GET',
      credentials: 'omit',
    });
    expect(request.credentials).toStrictEqual('omit');
    expect(request.cache).toStrictEqual('no-store');
  });

  it('Should apply defaults.reportProgress', done => {
    const client2 = new OpraHttpClient(app.baseUrl, {
      document: app.api,
      defaults: {
        reportProgress: true,
        headers: new Headers(),
        params: new URLSearchParams(),
      },
    } as any);
    const receivedEvents: HttpEventType[] = [];
    client2
      .request('auth/login', { params: { user: 'john' } })
      .observe(HttpObserveType.Events)
      .subscribe({
        next: event => {
          receivedEvents.push(event.type);
        },
        complete: () => {
          try {
            expect(receivedEvents).toContain('DownloadProgress');
          } catch (e) {
            return done(e);
          }
          done();
        },
        error: done,
      });
  });
});
