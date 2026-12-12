import 'reflect-metadata';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ApiDocument, ApiDocumentFactory } from '@opra/common';
import { expect } from 'expect';
import * as kafkaRpc from '../../kafka/test/_support/rpc-api/index.js';
import * as kafkaApp from '../../kafka-client/test/_support/test-app.js';
import { createRpcDocument } from '../../rabbitmq/test/_support/rpc-api/index.js';
import * as rmqApp from '../../rabbitmq-client/test/_support/test-app.js';
import { TsGenerator } from '../src/index.js';
import { createMQTestDocument } from './_support/mq-test-document.js';

/** Generates the files of a document, collecting the warnings. */
async function generate(document: ApiDocument) {
  const generator = new TsGenerator({ outDir: '/unused' });
  const warnings: string[] = [];
  generator.on('warn', (msg: string) => warnings.push(msg));
  const files = await generator.generateFiles(document);
  const find = (name: string) => {
    const file = files.find(
      f => f.filename === name || f.filename === '.' + name,
    );
    if (!file)
      throw new Error(`No file ${name} in ${files.map(f => f.filename)}`);
    return file.content;
  };
  return { files, warnings, find };
}

/** The code of a method, from its name to the end of its body. */
function method(code: string, name: string) {
  const m = new RegExp('\\n\\s*' + name + '\\(').exec(code);
  if (!m) throw new Error(`No method ${name}`);
  return code.substring(m.index, code.indexOf('\n  }\n', m.index) + 4);
}

/** Writes generated files to a directory and imports its API class. */
async function importApi(
  dir: string,
  files: TsGenerator.GeneratedFile[],
  className: string,
) {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const { filename: name, content } of files) {
    const filename = path.join(dir, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
  }
  const mod = await import(
    pathToFileURL(path.join(dir, className + '.ts')).href
  );
  return mod[className];
}

describe('cli:TsGenerator message queue API client output', () => {
  describe('Kafka', () => {
    let out: Awaited<ReturnType<typeof generate>>;
    let controller: string;

    before(async () => {
      out = await generate(await createMQTestDocument('kafka'));
      controller = out.find('/api/MailController.ts');
    });

    it('Should generate an API class on OpraKafkaClient', () => {
      const api = out.find('/MailApi.ts');
      expect(api).toMatch(/export class MailApi \{/);
      expect(api).toMatch(/readonly \$mail: MailController;/);
      expect(api).toMatch(/constructor\(client: OpraKafkaClient\)/);
      expect(api).toMatch(
        /import \{ OpraKafkaClient \} from '@opra\/kafka-client';/,
      );
      expect(controller).toMatch(/import \{ kClient \} from '@opra\/client';/);
      expect(out.find('/README.md')).toMatch(
        /npm install @opra\/client @opra\/common ts-gems @opra\/kafka-client/,
      );
      expect(out.warnings).toStrictEqual([]);
    });

    it('Should type the payload, key and headers, a required header making options required', () => {
      const sendMail = method(controller, 'sendMail');
      expect(sendMail).toMatch(
        /sendMail\(payload: Omit<DTO<Mail>, 'id'>, options: OpraKafkaClient\.RequestOptions<string, \{/,
      );
      expect(sendMail).toMatch(/\n\s+priority: integer;/);
      // The operation's header overrides the controller's one of the same name
      expect(sendMail).toMatch(/\n\s+'trace-id'\?: number;/);
      expect(sendMail).toMatch(/Headers named by \/\^x-\.\+\$\/i/);
      expect(sendMail).toMatch(/\n\s+\[name: string\]: unknown;/);
    });

    it('Should call request() for an operation with a response, typed by it', () => {
      const sendMail = method(controller, 'sendMail');
      expect(sendMail).toMatch(
        /\}> & \{ headers: object \}\): Promise<DTO<Mail>> \{/,
      );
      expect(sendMail).toMatch(
        /return this\[kClient\]\.request\('mail-send', payload, options\);/,
      );
      expect(controller).toMatch(/Waits for the reply of the consumer\./);
      // An operation without a response publishes
      expect(method(controller, 'count')).toMatch(
        /\): Promise<OpraKafkaClient\.PublishResult> \{/,
      );
    });

    it('Should let the caller choose one of the channels of a list, the first by default', () => {
      const notice = method(controller, 'notice');
      expect(notice).toMatch(/options\?: OpraKafkaClient\.PublishOptions/);
      expect(notice).toMatch(/& \{ channel\?: 'notice-a' \| 'notice-b' \}/);
      expect(notice).toMatch(
        /const \{ channel = 'notice-a', \.\.\.rest \} = options \?\? \{\};/,
      );
      expect(controller).toMatch(/- `notice-a`\n\s+\* - `notice-b`/);
    });

    it('Should take the channel as the first argument of a pattern operation', () => {
      const sms = method(controller, 'sms');
      expect(sms).toMatch(/sms\(channel: string, payload: string, options\?/);
      expect(sms).toMatch(
        /return this\[kClient\]\.publish\(channel, payload, options\);/,
      );
      expect(controller).toMatch(/- `\/\^sms-\.\+\$\/`/);
    });

    it('Should type the key as a string when the operation declares no key type', () => {
      expect(method(controller, 'count')).toMatch(
        /count\(payload: integer, options\?: OpraKafkaClient\.PublishOptions<string, \{/,
      );
    });
  });

  describe('RabbitMQ', () => {
    let out: Awaited<ReturnType<typeof generate>>;
    let controller: string;

    before(async () => {
      out = await generate(await createMQTestDocument('rabbitmq'));
      controller = out.find('/api/MailController.ts');
    });

    it('Should generate methods on OpraRMQClient, with headers and no key', () => {
      expect(out.find('/MailApi.ts')).toMatch(
        /import \{ OpraRMQClient \} from '@opra\/rabbitmq-client';/,
      );
      expect(out.find('/README.md')).toMatch(
        /npm install @opra\/client @opra\/common ts-gems @opra\/rabbitmq-client/,
      );
      expect(method(controller, 'sendMail')).toMatch(
        /sendMail\(payload: Omit<DTO<Mail>, 'id'>, options: OpraRMQClient\.RequestOptions<\{/,
      );
      // A request has no correlation id or expiration of its own; a publish does
      expect(method(controller, 'notice')).toMatch(
        /options\?: OpraRMQClient\.PublishOptions/,
      );
      expect(method(controller, 'notice')).toMatch(
        /\}> & \{ channel\?: 'notice-a' \| 'notice-b' \}\): Promise<void> \{/,
      );
      expect(controller).toMatch(/The headers, queue and other fields/);
    });

    it('Should call request() for an operation with a response, typed by it', () => {
      const sendMail = method(controller, 'sendMail');
      expect(sendMail).toMatch(
        /\}> & \{ headers: object \}\): Promise<DTO<Mail>> \{/,
      );
      expect(sendMail).toMatch(
        /return this\[kClient\]\.request\('mail-send', payload, options\);/,
      );
      expect(controller).toMatch(/Waits for the reply of the consumer\./);
      expect(controller).toMatch(/@returns The payload of the reply\./);
      // An operation without a response publishes
      expect(method(controller, 'count')).toMatch(
        /this\[kClient\]\.publish\('counter'/,
      );
    });
  });

  it('Should generate only the types of a platform no client serves, and warn', async () => {
    const out = await generate(await createMQTestDocument('nats'));
    expect(out.files.some(f => /MailApi/.test(f.filename))).toBe(false);
    expect(out.find('/models/types/Mail.ts')).toMatch(/export interface Mail/);
    expect(out.warnings.join('\n')).toMatch(
      /no client package serves the "nats" platform/,
    );
  });

  describe('against Kafka', function () {
    if (process.env.SKIP_KAFKA_TESTS === 'true') return;
    const tmpDir = path.join(import.meta.dirname, '.tmp-kafka-client');
    let app: Awaited<ReturnType<typeof kafkaApp.startTestAdapter>>;
    let client: any;
    let api: any;
    const unique = (s: string) => s + '-' + Date.now() + '-' + Math.random();

    before(async function () {
      this.timeout(40000);
      const document = await ApiDocumentFactory.createDocument(
        JSON.parse(
          JSON.stringify((await kafkaApp.createTestDocument()).export()),
        ),
      );
      const { files } = await generate(document);
      const MailApi = await importApi(tmpDir, files, 'MailApi');
      const { OpraKafkaClient } = await import('@opra/kafka-client');
      client = new OpraKafkaClient({ brokers: [kafkaApp.kafkaBrokerHost] });
      api = new MailApi(client);
      app = await kafkaApp.startTestAdapter();
      await app.ready(key => api.$mail.sendMail({ to: 'warm@up' }, { key }));
    });

    after(async function () {
      this.timeout(20000);
      await client?.close();
      await app?.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('Should publish through the generated client', async () => {
      const key = unique('generated');
      await api.$mail.sendMail(
        { to: 'a@b.c', subject: 'Hi' },
        { key, headers: { 'trace-id': 't1', priority: 3 } },
      );
      const ctx = await app.next('sendMail', key);
      expect({ ...ctx.payload }).toStrictEqual({ to: 'a@b.c', subject: 'Hi' });
      expect(ctx.headers).toStrictEqual({ 'trace-id': 't1', priority: 3 });
    });

    it('Should publish to the channel given to a pattern operation', async () => {
      const key = unique('generated-notice');
      await api.$mail.notice('kafka-client-notice-1', 'Hello', { key });
      const ctx = await app.next('notice', key);
      expect(ctx.payload).toStrictEqual('Hello');
    });
  });

  describe('against RabbitMQ', function () {
    const tmpDir = path.join(import.meta.dirname, '.tmp-rmq-client');
    let app: Awaited<ReturnType<typeof rmqApp.startTestAdapter>>;
    let client: any;
    let api: any;

    before(async function () {
      this.timeout(30000);
      const document = await ApiDocumentFactory.createDocument(
        JSON.parse(
          JSON.stringify((await rmqApp.createTestDocument()).export()),
        ),
      );
      const { files } = await generate(document);
      const MailApi = await importApi(tmpDir, files, 'MailApi');
      const { OpraRMQClient } = await import('@opra/rabbitmq-client');
      client = new OpraRMQClient({ url: rmqApp.rabbitmqHost });
      api = new MailApi(client);
      app = await rmqApp.startTestAdapter();
    });

    after(async function () {
      this.timeout(20000);
      await client?.close();
      await app?.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('Should publish through the generated client', async () => {
      const subject = 'generated-' + Date.now() + '-' + Math.random();
      await api.$mail.sendMail(
        { to: 'a@b.c', subject },
        { headers: { 'trace-id': 't1', priority: 3 } },
      );
      const ctx = await app.next(
        'sendMail',
        c => c.content?.subject === subject,
      );
      expect({ ...ctx.content }).toStrictEqual({ to: 'a@b.c', subject });
      expect(ctx.headers).toStrictEqual({ 'trace-id': 't1', priority: 3 });
    });
  });

  describe('requests against Kafka', function () {
    if (process.env.SKIP_KAFKA_TESTS === 'true') return;
    const tmpDir = path.join(import.meta.dirname, '.tmp-kafka-rpc-client');
    let adapter: any;
    let client: any;
    let api: any;

    before(async function () {
      this.timeout(60000);
      const document = await ApiDocumentFactory.createDocument(
        JSON.parse(
          JSON.stringify((await kafkaRpc.createRpcDocument()).export()),
        ),
      );
      const { files } = await generate(document);
      const RpcApi = await importApi(tmpDir, files, 'RpcApi');
      const { OpraKafkaClient } = await import('@opra/kafka-client');
      client = new OpraKafkaClient({
        brokers: [kafkaApp.kafkaBrokerHost],
        clientId: 'cli-kafka-rpc',
      });
      adapter = await kafkaRpc.startRpcAdapter(
        [kafkaApp.kafkaBrokerHost],
        (topic, key, value) => client.publish(topic, value, { key }),
      );
      api = new RpcApi(client);
    });

    after(async function () {
      this.timeout(20000);
      await client?.close();
      await adapter?.close(true);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('Should resolve with the reply through the generated client', async function () {
      this.timeout(30000);
      expect(await api.$rpc.sendMail({ to: 'a@b.c' })).toStrictEqual({
        id: '1',
        to: 'a@b.c',
      });
    });

    it('Should reject with the errors the consumer replies with', async () => {
      await expect(api.$rpc.result('error')).rejects.toThrow('In result');
    });
  });

  describe('requests against RabbitMQ', function () {
    const tmpDir = path.join(import.meta.dirname, '.tmp-rmq-rpc-client');
    let adapter: any;
    let client: any;
    let api: any;

    before(async function () {
      this.timeout(30000);
      const document = await ApiDocumentFactory.createDocument(
        JSON.parse(JSON.stringify((await createRpcDocument()).export())),
      );
      const { files } = await generate(document);
      const RpcApi = await importApi(tmpDir, files, 'RpcApi');
      const { OpraRMQClient } = await import('@opra/rabbitmq-client');
      const { RabbitmqAdapter } = await import('@opra/rabbitmq');
      adapter = new RabbitmqAdapter(await createRpcDocument(), {
        connection: rmqApp.rabbitmqHost,
        logger: { log() {}, error() {} } as any,
      });
      await adapter.start();
      client = new OpraRMQClient({
        url: rmqApp.rabbitmqHost,
        rpc: { timeout: 5000 },
      });
      api = new RpcApi(client);
    });

    after(async function () {
      this.timeout(20000);
      await client?.close();
      await adapter?.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('Should resolve with the reply through the generated client', async () => {
      expect(await api.$rpc.sendMail({ to: 'a@b.c' })).toStrictEqual({
        id: '1',
        to: 'a@b.c',
      });
    });

    it('Should reject with the errors the consumer replies with', async () => {
      await expect(api.$rpc.result('error')).rejects.toThrow('In result');
    });
  });
});
