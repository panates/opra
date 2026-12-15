import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { expect } from 'expect';
import MultipartStream from 'multipart-stream';
import { IncomingMessageHost, MultipartReader } from '../../src/index.js';

/**
 * Helper: build a multipart/mixed request with the given parts,
 * return an IncomingMessage ready to be passed to MultipartReader2.
 */
async function makeRequest(
  parts: {
    headers: Record<string, string>;
    body: string | Buffer;
  }[],
) {
  const ms = new MultipartStream();
  for (const part of parts) {
    ms.addPart({
      headers: part.headers,
      body: Readable.from([
        Buffer.isBuffer(part.body) ? part.body : Buffer.from(part.body),
      ]),
    });
  }

  const chunks: Buffer[] = [];
  for await (const chunk of ms) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as any));
  }
  const body = Buffer.concat(chunks);

  return IncomingMessageHost.create({
    method: 'POST',
    url: '/upload',
    headers: {
      'content-type': `multipart/mixed; boundary=${ms.boundary}`,
      'content-length': String(body.length),
    },
    body,
  });
}

describe('http:MultipartReader', () => {
  it('Should read a single file part', async () => {
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition':
            'form-data; name="file1"; filename="hello.txt"',
          'Content-Type': 'text/plain',
        },
        body: 'hello world',
      },
    ]);

    const reader = new MultipartReader(req as any);
    const item = await reader.getNext();
    expect(item).toBeDefined();
    expect(item!.kind).toBe('file');
    const file = item as MultipartReader.File;
    expect(file.field).toBe('file1');
    expect(file.filename).toBe('hello.txt');
    expect(file.type).toBe('text/plain');
    const text = await file.text();
    expect(text).toBe('hello world');

    const done = await reader.getNext();
    expect(done).toBeUndefined();

    await reader.purge();
  });

  it('Should read a field part', async () => {
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="username"',
          'Content-Type': 'text/plain',
        },
        body: 'alice',
      },
    ]);

    const reader = new MultipartReader(req as any);
    const item = await reader.getNext();
    expect(item).toBeDefined();
    expect(item!.kind).toBe('field');
    expect(item!.field).toBe('username');
    expect((item as MultipartReader.Field).value).toBe('alice');

    const done = await reader.getNext();
    expect(done).toBeUndefined();
  });

  it('Should read multiple parts via getAll()', async () => {
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="f1"; filename="a.txt"',
          'Content-Type': 'text/plain',
        },
        body: 'aaa',
      },
      {
        headers: {
          'Content-Disposition': 'form-data; name="f2"; filename="b.txt"',
          'Content-Type': 'text/plain',
        },
        body: 'bbb',
      },
    ]);

    const reader = new MultipartReader(req as any);
    const items = await reader.getAll();
    expect(items.length).toBe(2);
    expect(items[0].kind).toBe('file');
    expect(items[1].kind).toBe('file');
    expect(await (items[0] as MultipartReader.File).text()).toBe('aaa');
    expect(await (items[1] as MultipartReader.File).text()).toBe('bbb');

    await reader.purge();
  });

  it('Should getAll() return each part once after getNext()', async () => {
    const req = await makeRequest(
      ['a', 'b', 'c'].map(name => ({
        headers: {
          'Content-Disposition': `form-data; name="${name}"`,
          'Content-Type': 'text/plain',
        },
        body: name + '-value',
      })),
    );
    const reader = new MultipartReader(req as any);
    const first = await reader.getNext();
    expect(first!.field).toBe('a');
    const parts = await reader.getAll();
    expect(parts.map(p => p.field)).toStrictEqual(['a', 'b', 'c']);
    await reader.purge();
  });

  it('Should expose custom part headers (e.g. Request-Id)', async () => {
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="req"; filename="request"',
          'Content-Type': 'application/http',
          'Request-Id': '42',
        },
        body: 'GET /api/ping HTTP/1.1\r\nHost: localhost\r\n\r\n',
      },
    ]);

    const reader = new MultipartReader(req as any);
    const item = await reader.getNext();
    expect(item).toBeDefined();
    expect(item!.kind).toBe('file');
    const file = item as MultipartReader.File;
    expect(file.headers['request-id']).toBe('42');

    await reader.purge();
  });

  it('Should expose headers on all parts', async () => {
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="req"; filename="r1"',
          'Content-Type': 'application/http',
          'Request-Id': '1',
        },
        body: 'GET /api/ping HTTP/1.1\r\nHost: localhost\r\n\r\n',
      },
      {
        headers: {
          'Content-Disposition': 'form-data; name="req"; filename="r2"',
          'Content-Type': 'application/http',
          'Request-Id': '2',
        },
        body: 'GET /api/users HTTP/1.1\r\nHost: localhost\r\n\r\n',
      },
    ]);

    const reader = new MultipartReader(req as any);
    const items = await reader.getAll();
    expect(items.length).toBe(2);
    expect((items[0] as MultipartReader.File).headers['request-id']).toBe('1');
    expect((items[1] as MultipartReader.File).headers['request-id']).toBe('2');

    await reader.purge();
  });

  it('Should work with multipart/mixed content-type (no rewrite needed)', async () => {
    // Unlike busboy, multipasta reads the boundary directly from any
    // multipart/* content-type without requiring multipart/form-data.
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="data"; filename="x.bin"',
          'Content-Type': 'application/octet-stream',
        },
        body: Buffer.from([0x01, 0x02, 0x03]),
      },
    ]);

    const reader = new MultipartReader(req as any);
    const item = await reader.getNext();
    expect(item!.kind).toBe('file');
    const buf = await (item as MultipartReader.File).buffer();
    expect(buf).toEqual(Buffer.from([0x01, 0x02, 0x03]));

    await reader.purge();
  });

  it('Should support custom isFile predicate', async () => {
    // Force all parts to be treated as fields (regardless of filename)
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="note"; filename="note.txt"',
          'Content-Type': 'text/plain',
        },
        body: 'force field',
      },
    ]);

    const reader = new MultipartReader(req as any, {
      isFile: () => false,
    });
    const item = await reader.getNext();
    expect(item!.kind).toBe('field');
    expect((item as MultipartReader.Field).value).toBe('force field');
  });

  it('Should answer 413 when a part count limit is exceeded', async () => {
    const part = (name: string) => ({
      headers: { 'Content-Disposition': `form-data; name="${name}"` },
      body: 'x',
    });
    const req = await makeRequest([part('a'), part('b'), part('c')]);
    const reader = new MultipartReader(req as any, { maxParts: 2 });
    const error: any = await reader.getAll().then(
      () => undefined,
      e => e,
    );
    expect(error).toBeDefined();
    expect(error.status).toStrictEqual(413);
    expect(error.code).toStrictEqual('MULTIPART_LIMIT_REACHED');
    expect(error.details).toStrictEqual({ limit: 'MaxParts' });
  });

  it('Should answer 413 when a field is larger than the limit', async () => {
    const req = await makeRequest([
      {
        headers: { 'Content-Disposition': 'form-data; name="notes"' },
        body: 'x'.repeat(100),
      },
    ]);
    const reader = new MultipartReader(req as any, { maxFieldSize: 10 });
    const error: any = await reader.getAll().then(
      () => undefined,
      e => e,
    );
    expect(error?.status).toStrictEqual(413);
    expect(error.details).toStrictEqual({ limit: 'MaxFieldSize' });
  });

  it('Should read a file part in the charset it declares', async () => {
    const req = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="f"; filename="f.txt"',
          'Content-Type': 'text/plain; charset=latin1',
        },
        body: Buffer.from('çay', 'latin1'),
      },
      {
        headers: {
          'Content-Disposition': 'form-data; name="g"; filename="g.txt"',
          'Content-Type': 'text/plain; charset=iso-8859-9',
        },
        body: Buffer.from('tea', 'utf-8'),
      },
    ]);
    const reader = new MultipartReader(req as any);
    const [f, g] = (await reader.getAll()) as MultipartReader.File[];
    expect(f.encoding).toStrictEqual('latin1');
    expect(await f.text()).toStrictEqual('çay');
    // An encoding Node does not know falls back to utf-8 instead of throwing
    expect(await g.text()).toStrictEqual('tea');
    await reader.purge();
  });

  it('Should answer 413 when a file part is larger than the limit', async () => {
    const uncaught: any[] = [];
    const onUncaught = (e: any) => uncaught.push(e);
    process.on('uncaughtException', onUncaught);
    try {
      for (const options of [{ maxPartSize: 100 }, { maxTotalSize: 100 }]) {
        const req = await makeRequest([
          {
            headers: {
              'Content-Disposition': 'form-data; name="f"; filename="f.bin"',
              'Content-Type': 'application/octet-stream',
            },
            body: Buffer.alloc(64 * 1024, 1),
          },
        ]);
        const reader = new MultipartReader(req as any, options);
        const error: any = await reader.getAll().then(
          () => undefined,
          e => e,
        );
        expect(error?.status).toStrictEqual(413);
        const files = reader.items.filter(
          x => x.kind === 'file',
        ) as MultipartReader.File[];
        await reader.purge();
        for (const f of files)
          expect(fs.existsSync(f.storedPath)).toStrictEqual(false);
      }
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(uncaught).toStrictEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
    }
  });

  it('Should not end the process when a part is refused while a file is arriving', async () => {
    // #149: the response went out before the body ended, multipasta then
    // reported EndNotReached twice - once for the stream, once for the file
    // part - and the second error had no listener, so the process ended.
    const uncaught: any[] = [];
    const onUncaught = (e: any) => uncaught.push(e);
    process.on('uncaughtException', onUncaught);
    const mediaType: any = {
      findMultipartField: (name: string) =>
        name === 'file' ? { generateCodec: () => (v: any) => v } : undefined,
    };
    let reader: MultipartReader | undefined;
    const server = http.createServer(async (req, res) => {
      // As in the report: the body starts arriving before the reader exists
      await new Promise(resolve => setTimeout(resolve, 0));
      reader = new MultipartReader(req as any, {}, mediaType);
      try {
        res.end(String((await reader.getAll()).length));
      } catch (e: any) {
        res.statusCode = 400;
        res.end(e.message);
      }
    });
    await new Promise<void>(resolve =>
      server.listen(0, '127.0.0.1', () => resolve()),
    );
    try {
      const { port } = server.address() as AddressInfo;
      const form = new FormData();
      form.append('x', '1');
      form.append('file', new Blob([Buffer.alloc(300 * 1024, 1)]), 'big.bin');
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        method: 'POST',
        body: form,
      }).catch(() => undefined);
      expect(response?.status).toStrictEqual(400);
      expect(await response!.text()).toStrictEqual(
        'Unknown multipart field (x)',
      );
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(uncaught).toStrictEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      await reader?.purge().catch(() => undefined);
    }
  });

  it('Should reject buffer() of a file whose part was cut off', async () => {
    // The write of a part that never ended used to leave buffer() waiting
    const full = await makeRequest([
      {
        headers: {
          'Content-Disposition': 'form-data; name="f"; filename="f.bin"',
          'Content-Type': 'application/octet-stream',
        },
        body: Buffer.alloc(64 * 1024, 1),
      },
    ]);
    const body = Buffer.concat(await (full as any).toArray());
    const cut = body.subarray(0, 32 * 1024);
    const req = IncomingMessageHost.create({
      method: 'POST',
      url: '/upload',
      headers: {
        'content-type': full.headers['content-type'] as string,
        'content-length': String(cut.length),
      },
      body: cut,
    });
    const reader = new MultipartReader(req as any);
    const item = (await reader.getNext()) as MultipartReader.File;
    expect(item.kind).toBe('file');
    const result = await Promise.race([
      item.buffer().then(
        () => 'resolved',
        () => 'rejected',
      ),
      new Promise(resolve => setTimeout(() => resolve('timeout'), 1000)),
    ]);
    expect(result).toStrictEqual('rejected');
    await reader.purge();
  });
});
