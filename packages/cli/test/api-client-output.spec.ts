import 'reflect-metadata';
import { stripTypeScriptTypes } from 'node:module';
import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  EnumType,
  HttpController,
  HttpOperation,
  OmitType,
  OperationResult,
  OpraSchema,
} from '@opra/common';
import { expect } from 'expect';
import { TsGenerator } from '../src/index.js';
import { httpControllerNodeScript } from '../src/ts-generator/http-controller-node.js';

enum Level {
  LOW = 1,
  HIGH = 2,
}

EnumType(Level, { name: 'Level' });

enum Codes {
  ONE = '1',
  TWO = '2',
}

EnumType(Codes, { name: 'Codes' });

// The values of an array enum are its member names too
const Code = EnumType(['a-b', 'c'], { name: 'Code' });

@ComplexType({ additionalFields: ['error', 'No extra fields'] })
class Strict {
  @ApiField()
  declare a?: string;
}

@ComplexType({ additionalFields: true })
class Open {
  @ApiField()
  declare a?: string;
}

@ComplexType({ additionalFields: 'number' as any })
class Typed {
  @ApiField()
  declare a?: number;
}

@ComplexType()
class Item {
  @ApiField()
  declare _id?: string;

  @ApiField({ type: 'ObjectId' })
  declare oid?: string;

  @ApiField({ type: 'bigint' })
  declare big?: string;

  @ApiField({ type: Level })
  declare level?: Level;

  @ApiField({ readonly: true })
  declare createdBy?: string;

  @ApiField({ writeonly: true })
  declare password?: string;

  @(ApiField().Override('api', { required: true }))
  declare name?: string;

  @ApiField({ scopePattern: 'db' })
  declare dbOnly?: string;

  @ApiField()
  declare 'odd-name'?: string;
}

@HttpController({ path: 'Items' })
class ItemsController {
  @(HttpOperation.Entity.FindMany(Item).SortFields('name'))
  findMany() {}

  @HttpOperation.Entity.Update(Item)
  update() {}

  @(HttpOperation.GET({ path: 'search' })
    .Header('X-Tenant-Id', { type: 'string', required: true })
    .QueryParam('page-size', 'integer')
    .QueryParam('ids', {
      type: 'string',
      isArray: true,
      arraySeparator: ';',
    } as any)
    .Response(200, { type: Item }))
  search() {}

  @(HttpOperation.POST({
    path: 'optional',
    requestBody: { required: false },
  } as any)
    .RequestContent(Item)
    .Response(200, { type: Item }))
  optional() {}

  @(HttpOperation.POST({ path: 'embedded' })
    .RequestContent(OmitType(Item, ['_id']))
    .Response(200, { type: Item }))
  embedded() {}

  @(HttpOperation.GET({ path: 'nulls' }).Response(200, {
    type: Item,
    isArray: true,
    allowNullOptionals: true,
  }))
  nulls() {}

  @(HttpOperation.GET({ path: 'partial-nulls' }).Response(200, {
    type: Item,
    partial: 'deep',
    allowNullOptionals: true,
  }))
  partialNulls() {}

  @(HttpOperation.GET({ path: 'login' }).Response(200, {
    type: OperationResult,
  }))
  login() {}

  @(HttpOperation.GET({ path: 'pdf' }).Response(200, {
    contentType: 'application/pdf',
  } as any))
  pdf() {}

  @(HttpOperation.GET({ path: 'text' }).Response(200, {
    contentType: 'text/plain',
  } as any))
  text() {}
}

async function generate(scope?: string) {
  const document = await ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'Test', version: '1' },
    types: [Level, Code, Strict, Open, Typed, Item],
    api: {
      transport: 'http',
      name: 'TestApi',
      controllers: [ItemsController],
    },
  });
  const generator = new TsGenerator({ outDir: '/unused', scope });
  const files = await generator.generateFiles(document);
  return (name: string) => {
    const f = files.find(x => x.filename.endsWith(name));
    expect(f).toBeDefined();
    return f!.content;
  };
}

/** Cuts the text of one method out of a generated controller. */
function method(content: string, name: string): string {
  const start = content.indexOf(`  ${name}(`);
  expect(start).toBeGreaterThan(-1);
  return content.substring(start, content.indexOf('\n  };', start));
}

describe('cli:TsGenerator API client output', () => {
  let find: Awaited<ReturnType<typeof generate>>;
  let controller: string;

  before(async () => {
    find = await generate('api');
    controller = find('/ItemsController.ts');
  });

  it('Should quote names that are not identifiers', () => {
    const search = method(controller, 'search');
    expect(search).toMatch(/'page-size'\?: integer;/);
    expect(search).toMatch(/'X-Tenant-Id': string;/);
    expect(find('/types/Item.ts')).toMatch(/'odd-name'\?: string;/);
  });

  it('Should not put an optional argument before a required one', () => {
    const search = method(controller, 'search');
    expect(search).toMatch(/\$params: \{[\s\S]*?\} \| undefined,/);
    expect(search).toMatch(/\$headers: \{/);
  });

  it('Should type built-in types as they are sent in JSON', () => {
    const simpleTypes = find('/OpraBuiltInTypes/simple-types.ts');
    expect(simpleTypes).toMatch(/export type filter = string;/);
    expect(simpleTypes).toMatch(/export type ObjectId = string;/);
    const item = find('/types/Item.ts');
    expect(item).toMatch(/big\?: string;/);
    expect(item).toMatch(/oid\?: ObjectId;/);
  });

  it('Should not nest OperationResult', () => {
    const login = method(controller, 'login');
    expect(login).toMatch(/HttpRequestObservable<OperationResult>/);
  });

  it('Should write an index signature only when extra fields are allowed', () => {
    expect(find('/types/Strict.ts')).not.toMatch(/\[key: string\]/);
    expect(find('/types/Open.ts')).toMatch(/\[key: string\]: any;/);
    const typed = find('/types/Typed.ts');
    expect(typed).toMatch(/Additional fields have the type `number`/);
    expect(typed).toMatch(/\[key: string\]: any;/);
  });

  it('Should type a response with no data type by its content type', () => {
    expect(method(controller, 'pdf')).toMatch(
      /HttpRequestObservable<ArrayBuffer>/,
    );
    expect(method(controller, 'text')).toMatch(/HttpRequestObservable<string>/);
  });

  it('Should keep the values of a numeric enum numbers', async () => {
    // From the schema, as oprimp reads it from a service: no enum object is left
    const built = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      types: [Level, Codes],
    });
    const document = await ApiDocumentFactory.createDocument(
      JSON.parse(JSON.stringify(built.export())),
    );
    const files = await new TsGenerator({ outDir: '/unused' }).generateFiles(
      document,
    );
    const content = (name: string) =>
      files.find(x => x.filename.endsWith(name))!.content;
    expect(content('/enums/Level.ts')).toMatch(/LOW = 1,/);
    expect(content('/enums/Level.ts')).toMatch(/HIGH = 2,/);
    // Values that only look like numbers stay strings
    expect(content('/enums/Codes.ts')).toMatch(/ONE = '1',/);
  });

  it('Should quote an enum member name that is not an identifier', () => {
    const code = find('/enums/Code.ts');
    expect(code).toMatch(/'a-b' = 'a-b',/);
    expect(code).toMatch(/c = 'c',/);
  });

  it('Should make the body optional when the operation does not require it', () => {
    expect(method(controller, 'optional')).toMatch(/\$body\?: /);
    expect(method(controller, 'embedded')).toMatch(/\$body: /);
  });

  it('Should leave readonly fields out of a request and write-only fields out of a response', () => {
    const optional = method(controller, 'optional');
    expect(optional).toMatch(/\$body\?: Omit<DTO<Item>, 'createdBy'>/);
    expect(optional).toMatch(
      /HttpRequestObservable<Omit<DTO<Item>, 'password'>>/,
    );
  });

  it('Should let a partial update send null to clear a field', () => {
    expect(method(controller, 'update')).toMatch(/\$body: Omit<PatchDTO<Item>/);
  });

  it('Should show null in the type of a response that allows it', () => {
    expect(method(controller, 'nulls')).toMatch(
      /HttpRequestObservable<\(Omit<NullableOptionals<DTO<Item>>, 'password'>\)\[\]>/,
    );
    expect(controller).toMatch(
      /import type \{[^}]*NullableOptionals[^}]*\} from '@opra\/common'/,
    );
    expect(method(controller, 'partialNulls')).toMatch(
      /HttpRequestObservable<Omit<PatchDTO<Item>, 'password'>>/,
    );
  });

  it('Should wrap an embedded body type in DTO', () => {
    expect(method(controller, 'embedded')).toMatch(
      /\$body: Omit<DTO<Omit<Item, '_id'>>, 'createdBy'>/,
    );
  });

  it('Should type projection with the field names', () => {
    const findMany = method(controller, 'findMany');
    expect(findMany).toMatch(
      /projection\?: \('_id' \| '\+_id' \| '-_id' \| [^;]*\(string & \{\}\)\)\[\];/,
    );
  });

  it('Should join an array parameter with its own separator', () => {
    expect(method(controller, 'search')).toMatch(
      /\['ids'\]: this\._joinArray\(\$params\['ids'\], ';'\)/,
    );
  });

  it('Should leave out null and undefined params and headers', () => {
    const search = method(controller, 'search');
    expect(search).toMatch(/params: this\._compact\(/);
    expect(search).toMatch(/headers: this\._compact\(\$headers\)/);
  });

  it('Should apply the scope to fields', async () => {
    const item = find('/types/Item.ts');
    expect(item).not.toMatch(/dbOnly/);
    expect(item).toMatch(/\n\s*name: string;/);
    const unscoped = (await generate())('/types/Item.ts');
    expect(unscoped).toMatch(/dbOnly\?: string;/);
    expect(unscoped).toMatch(/name\?: string;/);
  });

  it('Should encode path values and keep a 0 key', () => {
    const js = stripTypeScriptTypes(
      httpControllerNodeScript.replace(/^import .*$/m, ''),
    ).replace(/^export /m, 'exports.HttpControllerNode = ');
    const exports: any = {};
    new Function('exports', 'kClient', js)(exports, Symbol('kClient'));
    const node = new exports.HttpControllerNode({});
    expect(node._prepareUrl('/items@:id', { id: 0 })).toStrictEqual('/items@0');
    expect(node._prepareUrl('/items@:id', { id: 'a/b c' })).toStrictEqual(
      '/items@a%2Fb%20c',
    );
    expect(node._compact({ a: 1, b: undefined, c: null })).toStrictEqual({
      a: 1,
    });
    expect(node._joinArray(['a', 'b'], ';')).toStrictEqual('a;b');
  });

  it('Should generate a client for a Kafka API', async () => {
    const { TestMQApiDocument } =
      await import('../../common/test/_support/test-mq-api/index.js');
    const document = await TestMQApiDocument.create();
    const generator = new TsGenerator({ outDir: '/unused' });
    const warnings: string[] = [];
    generator.on('warn', (msg: string) => warnings.push(msg));
    const files = await generator.generateFiles(document);
    expect(warnings).toStrictEqual([]);
    const api = files.find(f => f.filename === './TestService.ts');
    expect(api?.content).toMatch(/constructor\(client: OpraKafkaClient\)/);
  });
});
