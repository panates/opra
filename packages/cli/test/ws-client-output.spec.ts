import 'reflect-metadata';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ApiDocumentFactory } from '@opra/common';
import { expect } from 'expect';
import { io, type Socket } from 'socket.io-client';
import {
  createTestDocument,
  startTestServer,
} from '../../socketio/test/_support/test-app.js';
import { TsGenerator } from '../src/index.js';

const tmpDir = path.join(import.meta.dirname, '.tmp-ws-client');

describe('cli:TsGenerator WebSocket API client output', () => {
  let files: TsGenerator.GeneratedFile[];
  let warnings: string[];

  const find = (name: string) => {
    const file = files.find(
      f => f.filename === name || f.filename === '.' + name,
    );
    if (!file)
      throw new Error(`No file ${name} in ${files.map(f => f.filename)}`);
    return file.content;
  };

  /** The code of a method, from its name to the end of its body. */
  const method = (code: string, name: string) => {
    const m = new RegExp('\\n\\s*' + name + '\\(').exec(code);
    if (!m) throw new Error(`No method ${name}`);
    return code.substring(m.index, code.indexOf('\n  }', m.index) + 4);
  };

  before(async () => {
    const generator = new TsGenerator({ outDir: '/unused' });
    warnings = [];
    generator.on('warn', (msg: string) => warnings.push(msg));
    // Through the schema, as from a file or a server
    const document = await ApiDocumentFactory.createDocument(
      JSON.parse(JSON.stringify((await createTestDocument()).export())),
    );
    files = await generator.generateFiles(document);
  });

  after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it('Should generate an API class and a controller class', () => {
    const api = find('/MailApi.ts');
    expect(api).toMatch(/export class MailApi \{/);
    expect(api).toMatch(/readonly \$mail: MailController;/);
    expect(api).toMatch(/constructor\(client: OpraSocketClient\)/);
    expect(find('/index.ts')).toMatch(/MailApi/);
    // The root index names no single document
    expect(find('/index.ts')).not.toMatch(/Opra built-in types/);
    expect(find('/MailApi.ts')).toMatch(/\* MailApi\n/);
    expect(find('/api/MailController.ts')).toMatch(
      /export class MailController \{/,
    );
  });

  it('Should import the client classes from their packages', () => {
    const code = find('/api/MailController.ts');
    expect(code).toMatch(/import \{ kClient \} from '@opra\/client';/);
    expect(code).toMatch(
      /import \{ OpraSocketClient \} from '@opra\/socketio-client';/,
    );
    expect(find('/README.md')).toMatch(
      /npm install @opra\/client @opra\/common ts-gems @opra\/socketio-client/,
    );
  });

  it('Should type a required argument and the response, without read-only and write-only fields', () => {
    const sendMail = method(find('/api/MailController.ts'), 'sendMail');
    expect(sendMail).toMatch(
      /sendMail\(mail: DTO<Mail>, options\?: OpraSocketClient\.RequestOptions\): Promise<Omit<DTO<MailResult>, 'secret'>>/,
    );
    expect(sendMail).toMatch(
      /return this\[kClient\]\.request\('send-mail', \[mail\], options\);/,
    );
  });

  it('Should make an argument optional unless it is required', () => {
    const greet = method(find('/api/MailController.ts'), 'greet');
    expect(greet).toMatch(
      /greet\(arg0\?: string, arg1\?: number, options\?: OpraSocketClient\.RequestOptions\): Promise<string>/,
    );
  });

  it('Should type an array argument and an operation with no response', () => {
    const code = find('/api/MailController.ts');
    expect(method(code, 'sendMails')).toMatch(
      /sendMails\(arg0: DTO<Mail>\[\], options\?: [^)]*\): Promise<number>/,
    );
    expect(method(code, 'count')).toMatch(/\): Promise<void>/);
  });

  it('Should list an operation for an event pattern instead of a method, and warn', () => {
    const code = find('/api/MailController.ts');
    expect(code).not.toMatch(/\n\s*ping\(/);
    expect(code).toMatch(/`\/\^ping:\.\+\$\/`: Answers any ping event/);
    expect(warnings.join('\n')).toMatch(
      /No method is generated for the operation "Mail\.ping"/,
    );
  });

  describe('against a server', () => {
    let server: Awaited<ReturnType<typeof startTestServer>>;
    let socket: Socket;
    let api: any;

    before(async () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      for (const { filename: name, content } of files) {
        const filename = path.join(tmpDir, name);
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        fs.writeFileSync(filename, content);
      }
      const { MailApi } = await import(
        pathToFileURL(path.join(tmpDir, 'MailApi.ts')).href
      );
      const { OpraSocketClient } = await import('@opra/socketio-client');
      server = await startTestServer();
      socket = io(server.url, { transports: ['websocket'] });
      await new Promise<void>(resolve =>
        socket.once('connect', () => resolve()),
      );
      api = new MailApi(new OpraSocketClient(socket));
    });

    after(async () => {
      socket?.close();
      await server?.close();
    });

    it('Should call operations through the generated client', async () => {
      expect(await api.$mail.sendMail({ to: 'a@b.c' })).toStrictEqual({
        id: '1',
        to: 'a@b.c',
      });
      expect(await api.$mail.sendMails([{ to: 'a' }, { to: 'b' }])).toBe(2);
      expect(await api.$mail.count()).toBeUndefined();
    });

    it('Should leave out an optional argument', async () => {
      expect(await api.$mail.greet(undefined, 2)).toStrictEqual(
        'Hello nobody Hello nobody',
      );
      expect(await api.$mail.greet()).toStrictEqual('Hello nobody');
    });

    it('Should reject with the server error', async () => {
      await expect(api.$mail.fail()).rejects.toThrow('Boom');
    });
  });
});
