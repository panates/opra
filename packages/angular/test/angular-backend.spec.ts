import '@angular/compiler';
import {
  HttpHeaderResponse,
  HttpHeaders,
  HttpResponse as NgHttpResponse,
} from '@angular/common/http';
import { HttpEventType, type HttpResponseHeaderEvent } from '@opra/client';
import { expect } from 'expect';
import { lastValueFrom, of, toArray } from 'rxjs';
import { AngularBackend } from '../src/angular-backend.js';

describe('angular:AngularBackend', () => {
  function createBackend(events: any[]) {
    const backend = new AngularBackend({} as any, 'http://localhost');
    (backend as any).send = () => of(...events);
    return backend;
  }

  it('Should build the ResponseHeader event from the response headers', async () => {
    const backend = createBackend([
      new HttpHeaderResponse({
        headers: new HttpHeaders({ 'X-Response': 'yes' }),
        status: 200,
        statusText: 'OK',
      }),
      new NgHttpResponse({ status: 200, statusText: 'OK' }),
    ]);
    const events = await lastValueFrom(
      backend
        .handle({
          url: '/x',
          method: 'GET',
          headers: new Headers({ 'X-Request': 'req' }),
        })
        .pipe(toArray()),
    );
    const headerEvent = events.find(
      e => e.type === HttpEventType.ResponseHeader,
    ) as HttpResponseHeaderEvent;
    expect(headerEvent).toBeDefined();
    expect(headerEvent.response.headers.get('X-Response')).toStrictEqual('yes');
    expect(headerEvent.response.headers.get('X-Request')).toBeNull();
  });
});
