import 'reflect-metadata';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
  type ApiDocument,
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  OpraSchema,
} from '@opra/common';
import { ApiCatalog } from '@opra/core';
import { createApiCatalogHandler } from '@opra/http';
import { expect } from 'expect';
import { loadDocument } from '../src/docs-extractor/load-document.js';
import { exportSchema, TsGenerator } from '../src/index.js';
import { exportSchemaCommand } from '../src/source/export-schema-command.js';
import { getSourceKind, loadSource } from '../src/source/load-source.js';

/* Inside the package, not in `os.tmpdir()`: the module is imported for real, so it has to sit
 * where this repository's TypeScript loader and decorator settings apply. */
const ROOT = path.join(import.meta.dirname, '.tmp-source');
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

/** A module with a document that references another document. */
const MODULE_SOURCE = `import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  HttpController,
  HttpOperation,
  OpraSchema,
} from '@opra/common';

@ComplexType({ description: 'An address' })
class Address {
  @ApiField() declare city?: string;
}

@ComplexType({ description: 'A customer' })
class Customer {
  @ApiField() declare name?: string;
  @ApiField({ scopePattern: 'db' }) declare dbOnly?: string;
  @ApiField({ type: Address }) declare address?: Address;
}

@HttpController({ path: 'Customers' })
class CustomersController {
  @(HttpOperation.GET().Response(200, { type: Customer }))
  get() {}
}

const models = await ApiDocumentFactory.createDocument({
  spec: OpraSchema.SpecVersion,
  info: { title: 'Models' },
  url: 'http://models.test',
  types: [Address],
});

export const doc = await ApiDocumentFactory.createDocument({
  spec: OpraSchema.SpecVersion,
  info: { title: 'CustomerApi' },
  references: { m: models },
  types: [Customer],
  api: { transport: 'http', name: 'CustomerApi', controllers: [CustomersController] },
});
`;

async function generate(document: ApiDocument) {
  const files = await new TsGenerator({ outDir: '/unused' }).generateFiles(
    document,
  );
  return files
    .map(f => f.filename + '\n' + f.content)
    .sort()
    .join('\n');
}

describe('cli:document sources', () => {
  let moduleRef: string;

  before(() => {
    fs.mkdirSync(ROOT, { recursive: true });
    const file = path.join(ROOT, 'doc.ts');
    fs.writeFileSync(file, MODULE_SOURCE, 'utf-8');
    moduleRef = file + '#doc';
  });

  after(() => fs.rmSync(ROOT, { force: true, recursive: true }));

  it('Should tell a URL, a schema file and a module apart', () => {
    expect(getSourceKind('http://localhost:3001')).toStrictEqual('url');
    expect(getSourceKind('HTTPS://api.test/v1')).toStrictEqual('url');
    expect(getSourceKind('./schema/api.json')).toStrictEqual('file');
    expect(getSourceKind('./api-document.ts#Doc')).toStrictEqual('module');
    expect(getSourceKind('./dist/api-document.js')).toStrictEqual('module');
  });

  it('Should export the referenced documents into the schema', async () => {
    const document = await loadDocument(moduleRef);
    const schema: any = exportSchema(document);
    expect(schema.references.m.types.Address).toBeDefined();
    // Read back with no service, the reference resolves
    const back = await ApiDocumentFactory.createDocument(
      JSON.parse(JSON.stringify(schema)),
    );
    expect(back.node.getComplexType('m:Address')).toBeDefined();
  });

  it('Should export a document referenced twice once', () => {
    const shared = fakeDocument('shared');
    const a = fakeDocument('a', { s: shared });
    const root = fakeDocument('root', { a, s: shared });
    const schema: any = exportSchema(root as any);
    expect(schema.references.s).toBe(schema.references.a.references.s);
  });

  it('Should throw on circular references', () => {
    const a = fakeDocument('a');
    const b = fakeDocument('b', { a });
    a.references.set('b', b);
    expect(() => exportSchema(a as any)).toThrow(/Circular/);
  });

  it('Should give the same document from a module, a schema file and a URL', async () => {
    const fromModule = (await loadSource(moduleRef)).document;

    const schemaFile = path.join(ROOT, 'schema.json');
    await exportSchemaCommand(moduleRef, schemaFile);
    const fromFile = (await loadSource(schemaFile)).document;

    const server = await serveSchema(await loadDocument(moduleRef));
    try {
      const { document: fromUrl, kind } = await loadSource(server.url);
      expect(kind).toStrictEqual('url');
      const expected = await generate(fromModule);
      expect(await generate(fromFile)).toStrictEqual(expected);
      expect(await generate(fromUrl)).toStrictEqual(expected);
    } finally {
      server.close();
    }
  });

  it('Should read an API from the catalog a service publishes', async () => {
    const fromModule = (await loadSource(moduleRef)).document;
    const server = await serveCatalog(await loadDocument(moduleRef));
    try {
      const { document } = await loadSource(server.url, { api: 'Customers' });
      expect(await generate(document)).toStrictEqual(
        await generate(fromModule),
      );
      // The links of the generated code point at the schema of that API
      const files = await new TsGenerator({
        serviceUrl: server.url,
        api: 'Customers',
        importExt: true,
      }).generateFiles(document);
      const text = files.map(f => f.content).join('\n');
      expect(text).toContain(server.url + '/$schema/Customers');
      expect(text).not.toContain(server.url + '/$schema`');
      await expect(loadSource(server.url, { api: 'Nothing' })).rejects.toThrow(
        /404|No API named/,
      );
    } finally {
      server.close();
    }
  });

  it('Should list the APIs and generate each into its own directory from the command line', async function () {
    this.timeout(60000);
    const server = await serveCatalog(await loadDocument(moduleRef));
    const run = (...args: string[]) =>
      new Promise<{ code: number; stdout: string; stderr: string }>(resolve => {
        execFile(
          process.execPath,
          [
            '--import',
            '@swc-node/register/esm-register',
            path.join(REPO_ROOT, 'packages/cli/src/oprimp-cli.ts'),
            ...args,
          ],
          { cwd: REPO_ROOT, encoding: 'utf-8', env: { ...process.env } },
          (error, stdout, stderr) =>
            resolve({ code: (error as any)?.code ?? 0, stdout, stderr }),
        );
      });
    try {
      let result = await run('apis', server.url, '--no-color');
      expect(result.code).toStrictEqual(0);
      expect(result.stdout).toMatch(/Customers \(http\)/);
      expect(result.stdout).toMatch(/Copy \(http\)/);
      const outDir = path.join(ROOT, 'catalog-client');
      fs.rmSync(outDir, { recursive: true, force: true });
      result = await run(
        'generate',
        server.url,
        outDir,
        '--api',
        'Customers',
        'Copy',
        '--no-color',
      );
      expect(result.stderr).toStrictEqual('');
      expect(result.code).toStrictEqual(0);
      for (const api of ['Customers', 'Copy']) {
        expect(
          fs.existsSync(
            path.join(outDir, api, 'api', 'CustomersController.ts'),
          ),
        ).toStrictEqual(true);
      }
      result = await run('generate', moduleRef, outDir, '--api', 'Customers');
      expect(result.code).toStrictEqual(1);
      expect(result.stderr).toMatch(/--api option needs a service url/);
    } finally {
      server.close();
    }
  });

  it('Should apply the scope to a module', async () => {
    const plain = await generate((await loadSource(moduleRef)).document);
    expect(plain).not.toMatch(/dbOnly/);
    const db = await generate(
      (await loadSource(moduleRef, { scope: 'db' })).document,
    );
    expect(db).toMatch(/dbOnly\?: string;/);
  });

  it('Should write the scope given to schema:export into the file', async () => {
    const dbFile = path.join(ROOT, 'db.json');
    await exportSchemaCommand(moduleRef, dbFile, { scope: 'db' });
    expect(await generate((await loadSource(dbFile)).document)).toMatch(
      /dbOnly\?: string;/,
    );
    const plainFile = path.join(ROOT, 'plain.json');
    await exportSchemaCommand(moduleRef, plainFile);
    expect(await generate((await loadSource(plainFile)).document)).not.toMatch(
      /dbOnly/,
    );
  });

  it('Should write the same schema file every time', async () => {
    const file = path.join(ROOT, 'out', 'nested', 'schema.json');
    const first = await exportSchemaCommand(moduleRef, file);
    expect(fs.readFileSync(file, 'utf-8')).toStrictEqual(first);
    expect(await exportSchemaCommand(moduleRef, file)).toStrictEqual(first);
    expect(first.endsWith('}\n')).toStrictEqual(true);
  });

  it('Should take a document built with another copy of @opra/common only when asked', async () => {
    const real = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'Other' },
      types: [Tag],
    });
    // Not an instance of this copy's ApiDocument, as a project's own copy gives
    const foreign = {
      id: real.id,
      references: new Map(),
      export: (options?: any) => real.export(options),
    };
    const file = path.join(ROOT, 'foreign.ts');
    fs.writeFileSync(
      file,
      `export const doc = globalThis.__foreignDocument;\n`,
      'utf-8',
    );
    (globalThis as any).__foreignDocument = foreign;
    try {
      await expect(loadDocument(file + '#doc')).rejects.toThrow(
        /No ApiDocument found/,
      );
      const loaded = await loadDocument(file + '#doc', { anyCopy: true });
      expect(loaded).toBe(foreign);
      const { document } = await loadSource(file + '#doc');
      expect(document.node.getComplexType('Tag')).toBeDefined();
    } finally {
      delete (globalThis as any).__foreignDocument;
    }
  });

  it('Should name the source in its errors', async () => {
    await expect(loadSource(path.join(ROOT, 'missing.json'))).rejects.toThrow(
      /Could not read the schema file ".*missing\.json"/,
    );
    const badJson = path.join(ROOT, 'bad.json');
    fs.writeFileSync(badJson, '{ not json', 'utf-8');
    await expect(loadSource(badJson)).rejects.toThrow(
      /Could not read the schema file/,
    );
    const notSchema = path.join(ROOT, 'not-schema.json');
    fs.writeFileSync(
      notSchema,
      JSON.stringify({
        spec: OpraSchema.SpecVersion,
        types: { X: { kind: 'NoSuchKind' } },
      }),
      'utf-8',
    );
    await expect(loadSource(notSchema)).rejects.toThrow(
      /is not a valid OPRA schema/,
    );
  });

  it('Should run generate and schema:export from the command line', function () {
    this.timeout(60000);
    const run = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [
          '--import',
          '@swc-node/register/esm-register',
          path.join(REPO_ROOT, 'packages/cli/src/oprimp-cli.ts'),
          ...args,
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8', env: { ...process.env } },
      );
    const schemaFile = path.join(ROOT, 'cli', 'schema.json');
    const outDir = path.join(ROOT, 'cli', 'client');
    let result = run('schema:export', moduleRef, schemaFile, '--no-color');
    expect(result.stderr).toStrictEqual('');
    expect(result.status).toStrictEqual(0);
    result = run('generate', schemaFile, outDir, '--no-color');
    expect(result.status).toStrictEqual(0);
    expect(
      fs.existsSync(path.join(outDir, 'api', 'CustomersController.ts')),
    ).toStrictEqual(true);
    result = run('generate', path.join(ROOT, 'missing.json'), outDir);
    expect(result.status).toStrictEqual(1);
    expect(result.stderr).toMatch(/Could not read the schema file/);
    result = run('-v');
    expect(result.status).toStrictEqual(0);
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
    // The docs commands report a failure in the exit code too
    result = run('docs:extract', path.join(ROOT, 'missing.ts'), '--no-color');
    expect(result.status).toStrictEqual(1);
  });
});

@ComplexType()
class Tag {
  @ApiField() declare name?: string;
}

/** A document-shaped object for exportSchema(): only what it reads. */
function fakeDocument(id: string, references: Record<string, any> = {}) {
  const refs = new Map<string, any>(Object.entries(references));
  return {
    id,
    references: refs,
    export: () => ({
      spec: OpraSchema.SpecVersion,
      id,
      references: refs.size
        ? Object.fromEntries([...refs.keys()].map(ns => [ns, { id: ns }]))
        : undefined,
    }),
  };
}

/** Publishes a document under two names with `createApiCatalogHandler`. */
async function serveCatalog(document: ApiDocument) {
  const catalog = new ApiCatalog();
  catalog.register(document, { name: 'Customers' });
  catalog.register(document, { name: 'Copy' });
  const server = http.createServer(createApiCatalogHandler(catalog));
  await new Promise<void>(resolve => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => server.close(),
  };
}

/** Serves `$schema` the way an OPRA HTTP service does: a document by `id`, the root by default. */
async function serveSchema(root: ApiDocument) {
  const byId = new Map<string, ApiDocument>();
  const collect = (doc: ApiDocument) => {
    byId.set(doc.id, doc);
    for (const ref of doc.references.values()) collect(ref);
  };
  collect(root);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const doc = byId.get(url.searchParams.get('id') || '') || root;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(doc.export()));
  });
  await new Promise<void>(resolve => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => server.close(),
  };
}
