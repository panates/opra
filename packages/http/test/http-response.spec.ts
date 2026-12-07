import {
  HttpResponse,
  IncomingMessageHost,
  ServerResponseHost,
} from '@opra/http';
import { expect } from 'expect';

describe('http:HttpResponse', () => {
  it('Should wrap HttpResponseMessage', async () => {
    const msg = HttpResponse.create(
      ServerResponseHost.create({} as any, {
        statusCode: 200,
        statusMessage: 'OK',
      }),
    );
    expect(msg.statusCode).toStrictEqual(200);
    expect(msg.statusMessage).toStrictEqual('OK');
  });

  it('Should create with HttpResponseMessage initiator', async () => {
    const msg = HttpResponse.create(
      ServerResponseHost.create({} as any, {
        statusCode: 200,
        statusMessage: 'OK',
      }),
    );
    expect(msg.statusCode).toStrictEqual(200);
    expect(msg.statusMessage).toStrictEqual('OK');
  });

  it('Should create using init object', async () => {
    const msg = HttpResponse.create(
      ServerResponseHost.create({} as any, {
        statusCode: 200,
        statusMessage: 'OK',
        headers: ['Accept', 'text/html'],
      }),
    );
    expect(msg.statusCode).toStrictEqual(200);
    expect(msg.statusMessage).toStrictEqual('OK');
    expect(msg.getHeaders()).toEqual({ accept: 'text/html' });
  });

  it('Should create from a plain initiator object', async () => {
    // It used to throw TypeError although the signature accepts it
    const msg = HttpResponse.create({
      statusCode: 201,
      statusMessage: 'Created',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(msg.statusCode).toStrictEqual(201);
    expect(msg.statusMessage).toStrictEqual('Created');
    expect(msg.getHeader('content-type')).toStrictEqual('text/plain');
    const req = IncomingMessageHost.create({ method: 'POST', url: '/x' });
    const msg2 = HttpResponse.create({ statusCode: 204 }, req);
    expect(msg2.statusCode).toStrictEqual(204);
    expect((msg2 as any).req).toBe(req);
  });

  it('Should reject a value that is not a response or a plain object', async () => {
    expect(() => HttpResponse.create('x' as any)).toThrow(TypeError);
  });

  it('Should attachment(name) set Content-Disposition header', async () => {
    const msg = HttpResponse.create(ServerResponseHost.create({} as any));
    msg.attachment('path/to/logo.png');
    expect(msg.getHeader('Content-Disposition')).toStrictEqual(
      'attachment; filename=logo.png',
    );
  });

  it('Should cookie() set Set-Cookie header', async () => {
    const msg = HttpResponse.create(ServerResponseHost.create({} as any));
    msg.cookie('c1', 'x', { path: '/api' });
    expect(msg.getHeader('Set-Cookie')).toStrictEqual('c1=x; Path=/api');
  });

  it('Should clearCookie() delete Set-Cookie header', async () => {
    const msg = HttpResponse.create(ServerResponseHost.create({} as any));
    msg.cookie('c1', 'x', { path: '/api' });
    expect(msg.getHeader('Set-Cookie')).toStrictEqual('c1=x; Path=/api');
    msg.clearCookie('c1');
    expect(String(msg.getHeader('Set-Cookie'))).toMatch(/Expires/);
  });

  it('Should contentType(type) or type(type) set Content-Type header', async () => {
    const msg = HttpResponse.create(ServerResponseHost.create({} as any));
    msg.contentType('text/xml');
    expect(msg.getHeader('Content-Type')).toStrictEqual(
      'text/xml; charset=utf-8',
    );
    msg.contentType('text/html');
    expect(msg.getHeader('Content-Type')).toStrictEqual(
      'text/html; charset=utf-8',
    );
  });

  it('Should links() set Link header', async () => {
    const msg = HttpResponse.create(ServerResponseHost.create({} as any));
    msg.links({ next: '/next', prior: '/prior' });
    expect(msg.getHeader('Link')).toStrictEqual(
      '</next>; rel="next", </prior>; rel="prior"',
    );
  });

  it('Should redirect() set Location and statusCode', async () => {
    const msg = HttpResponse.create(ServerResponseHost.create({} as any));
    msg.redirect('www.newuri.org');
    expect(msg.getHeader('Location')).toStrictEqual('www.newuri.org');
    expect(msg.statusCode).toStrictEqual(302);
  });

  it('Should status() set status code', async () => {
    const msg = HttpResponse.create(
      ServerResponseHost.create({} as any, {
        statusCode: 200,
      }),
    );
    expect(msg.statusCode).toStrictEqual(200);
    msg.status(400);
    expect(msg.statusCode).toStrictEqual(400);
  });

  it('Should sendStatus() set status code and body as status message', async () => {
    const msg = HttpResponse.create(
      ServerResponseHost.create({} as any, { statusCode: 200 }),
    );
    expect(msg.statusCode).toStrictEqual(200);
    msg.sendStatus(400);
    expect(msg.statusCode).toStrictEqual(400);
  });

  it('Should vary() add fields to the Vary header once', async () => {
    // vary() is on the host, not on the HttpResponse interface
    const msg: any = HttpResponse.create(
      ServerResponseHost.create({} as any, { statusCode: 200 }),
    );
    msg.vary('Accept');
    msg.vary('Origin, accept');
    expect(msg.getHeader('Vary')).toStrictEqual('Accept, Origin');
    msg.vary('*');
    expect(msg.getHeader('Vary')).toStrictEqual('*');
    expect(() => msg.vary('in valid')).toThrow(TypeError);
  });
});
