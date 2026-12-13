import 'reflect-metadata';
import {
  type ApiDocument,
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  EnumType,
  HttpController,
  HttpOperation,
  OpraSchema,
  RequiredType,
} from '@opra/common';
import { expect } from 'expect';
import { TsGenerator } from '../src/index.js';
import { escapeTsDocText } from '../src/ts-generator/utils/tsdoc.js';

enum Quote {
  SINGLE = "it's",
}

EnumType(Quote, {
  name: 'Quote',
  meanings: { SINGLE: 'Has a `{quote}` and a @ sign' },
});

@ComplexType({
  description:
    'First paragraph with {braces}, an @sign and a */ sequence.\n\n- item one\n- item two',
})
class Pet {
  @ApiField({ description: 'Counter', default: 0 })
  declare counter?: number;

  @ApiField({ deprecated: 'Use `counter`' })
  declare oldCounter?: number;

  @ApiField({ examples: ['Rex'] })
  declare name?: string;

  @ApiField({ fixed: 'pet' })
  declare kind?: string;

  @ApiField({ fixed: 0 })
  declare version?: number;

  @ApiField({ writeonly: true })
  declare secret?: string;

  @ApiField({ type: 'Quote' })
  declare quote?: Quote;
}

@ComplexType({ description: 'A pet with a required name' })
class NamedPet extends RequiredType(Pet, ['name']) {}

@ComplexType({ description: 'A pet with every field required' })
class FullPet extends RequiredType(Pet) {}

@HttpController({ path: 'Pets', description: 'Pets collection' })
class PetsController {
  @(HttpOperation.GET()
    .QueryParam('limit', { type: 'integer', default: 10 })
    .Header('X-Tenant', { type: 'string', required: true }))
  findMany() {
    //
  }
}

describe('cli:TsGenerator TSDoc output', () => {
  let document: ApiDocument;
  let files: { filename: string; content: string }[];
  const find = (name: string) => {
    const f = files.find(x => x.filename.endsWith(name));
    expect(f).toBeDefined();
    return f!.content;
  };

  before(async () => {
    document = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'TestApi', version: 'v1' },
      types: [Quote, Pet, NamedPet, FullPet],
      api: {
        transport: 'http',
        name: 'TestApi',
        controllers: [PetsController],
      },
    });
    files = await new TsGenerator({
      outDir: '/unused',
      serviceUrl: 'https://api.test/v1',
    }).generateFiles(document);
  });

  it('Should escape TSDoc syntax outside code spans', () => {
    expect(escapeTsDocText('a {b} @c <d> `{e}` */')).toStrictEqual(
      'a \\{b\\} \\@c \\<d\\> `{e}` *\\/',
    );
  });

  it('Should keep the lines of a Markdown description', () => {
    const content = find('/Pet.ts');
    expect(content).toContain(' * - item one\n * - item two');
    expect(content).toContain('\\{braces\\}, an \\@sign and a *\\/ sequence.');
  });

  it('Should keep the scheme of the service URL', () => {
    expect(find('/Pet.ts')).toContain(
      '@see `https://api.test/v1/$schema/#types/Pet`',
    );
  });

  it('Should write a falsy default, deprecation, examples and write-only fields', () => {
    const content = find('/Pet.ts');
    expect(content).toContain('@defaultValue `0`');
    expect(content).toContain('@deprecated Use `counter`');
    expect(content).toContain('@example `Rex`');
    expect(content).toContain('Write-only: accepted in requests');
  });

  it('Should write fixed values, falsy ones too', () => {
    const content = find('/Pet.ts');
    expect(content).toContain("kind?: 'pet';");
    expect(content).toContain('version?: 0;');
  });

  it('Should quote enum values and escape their descriptions', () => {
    const content = find('/Quote.ts');
    expect(content).toContain("SINGLE = 'it\\'s'");
    expect(content).toContain('Has a `{quote}` and a \\@ sign');
  });

  it('Should write RequiredType as Required<> and RequiredSome<> with closed brackets', () => {
    expect(find('/NamedPet.ts')).toMatch(/RequiredSome<Pet, 'name'>/);
    expect(find('/NamedPet.ts')).toContain(
      "import type { RequiredSome } from 'ts-gems'",
    );
    expect(find('/FullPet.ts')).toMatch(/Required<Pet>/);
  });

  it('Should document operation parameters with valid @param names', () => {
    const content = find('/PetsController.ts');
    expect(content).toContain('@param $params - Query parameters.');
    expect(content).toContain('@param $headers - Request headers.');
    expect(content).toContain('@defaultValue `10`');
    expect(content).not.toMatch(/@param - /);
    expect(content).toContain('@see `GET https://api.test/v1/Pets`');
  });

  it('Should make $headers, not $params, required for a required header', () => {
    const content = find('/PetsController.ts');
    // `$params` comes first, so it takes `undefined` instead of being optional
    expect(content).toMatch(/\$params: \{[\s\S]*?\} \| undefined,/);
    expect(content).toMatch(/\$headers: \{/);
  });

  it('Should not use tags TSDoc does not define', () => {
    for (const f of files.filter(x => x.filename.endsWith('.ts'))) {
      expect(f.content).not.toMatch(
        /@(url|apiUrl|class|attribute|exclusive|writeonly|default)\b/,
      );
    }
  });
});
