import zlib from 'node:zlib';
import { HttpRequest } from '@opra/http';
import { expect } from 'expect';

describe('http:BodyReader', () => {
  const text = 'Hello, body reader';

  function createRequest(encoding: string, body: Buffer) {
    return HttpRequest.create({
      method: 'POST',
      headers: [
        'Content-Type',
        'text/plain; charset=utf-8',
        'Content-Encoding',
        encoding,
        'Content-Length',
        String(body.length),
      ],
      body,
    });
  }

  it('Should decode the content encodings of a request body', async () => {
    const encoded: [string, Buffer][] = [
      ['gzip', zlib.gzipSync(text)],
      ['x-gzip', zlib.gzipSync(text)],
      ['deflate', zlib.deflateSync(text)],
      ['x-deflate', zlib.deflateSync(text)],
      ['br', zlib.brotliCompressSync(text)],
      ['base64', Buffer.from(Buffer.from(text).toString('base64'))],
      ['identity', Buffer.from(text)],
    ];
    for (const [encoding, body] of encoded) {
      const req = createRequest(encoding, body);
      const result = await req.readBody();
      expect([encoding, String(result)]).toStrictEqual([encoding, text]);
    }
  });

  it('Should decode a list of content encodings in reverse order', async () => {
    const body = zlib.gzipSync(
      Buffer.from(zlib.deflateSync(text).toString('base64')),
    );
    const req = createRequest('deflate , base64,gzip', body);
    const result = await req.readBody();
    expect(String(result)).toStrictEqual(text);
  });

  it('Should parse a long Content-Encoding header in linear time', async () => {
    const req = createRequest(
      'identity' + ' '.repeat(64 * 1024) + 'x',
      Buffer.from(text),
    );
    const t = Date.now();
    await expect(req.readBody()).rejects.toThrow(
      /unsupported content encoding/,
    );
    expect(Date.now() - t).toBeLessThan(200);
  });
});
