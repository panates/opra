import 'reflect-metadata';
import {
  ApiDocument,
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  HttpController,
  HttpOperation,
  OpraSchema,
} from '@opra/common';
import { expect } from 'expect';
import express from 'express';
import supertest from 'supertest';
import { ApiUiFactory, expressApiUi } from '../src/index.js';

@ComplexType({ description: 'A note' })
class Note {
  @ApiField()
  declare text: string;
}

@HttpController({ path: 'Notes' })
class NotesController {
  @(HttpOperation.GET({ sections: ['Notes'] }).Response(200, { type: Note }))
  list() {
    //
  }
}

function pageData(html: string, name: string): any {
  const m = new RegExp(`window\\.${name} = (.*);</script>`).exec(html);
  return JSON.parse(m![1]);
}

describe('api-ui:ApiUiFactory.renderStatic', () => {
  let doc: ApiDocument;

  before(async () => {
    const shared = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'Shared', version: 'v1' },
      types: [Note],
    });
    doc = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'Notes API', version: 'v1' },
      references: { Shared: shared },
      api: {
        transport: 'http',
        name: 'TestApi',
        sections: [{ name: 'Notes', title: 'All notes' }],
        controllers: [NotesController],
      },
      translations: {
        tr: {
          info: { title: 'Notlar API' },
          api: { sections: { Notes: { title: 'Bütün notlar' } } },
        },
      },
    });
  });

  async function render(options?: any) {
    const files = await ApiUiFactory.renderStatic(doc, options);
    const byPath = new Map(files.map(f => [f.path, f]));
    expect(byPath.size).toStrictEqual(files.length);
    return {
      paths: files.map(f => f.path).filter(p => !p.includes('codegen/')),
      byPath,
      text: (p: string) => String(byPath.get(p)!.contents),
    };
  }

  it('Should make the page and its export files for every language', async () => {
    const { paths, byPath, text } = await render({ languages: ['en', 'tr'] });
    expect(paths).toStrictEqual(
      ['en', 'tr'].flatMap(l => [
        `${l}/index.html`,
        `${l}/schema/root.json`,
        `${l}/openapi/root.json`,
        `${l}/schema/Shared.json`,
      ]),
    );
    expect(byPath.has('tr/codegen/browser-entry.js')).toBe(true);
    // English is what the source is written in; there is no bundle for it.
    expect(JSON.parse(text('en/schema/root.json')).info.title).toStrictEqual(
      'Notes API',
    );
    expect(JSON.parse(text('tr/schema/root.json')).info.title).toStrictEqual(
      'Notlar API',
    );
    expect(JSON.parse(text('tr/openapi/root.json')).info.title).toStrictEqual(
      'Notlar API',
    );
    const section = (p: string) =>
      pageData(text(p), '__OPRA_DOCS__').root.api.sections[0];
    expect(section('en/index.html').title).toStrictEqual('All notes');
    expect(section('tr/index.html').title).toStrictEqual('Bütün notlar');
    expect(text('tr/index.html')).toContain(
      '<html data-theme="dark" lang="tr"',
    );
  });

  it('Should point the language selector at the other pages', async () => {
    const { text } = await render({ languages: ['en', 'tr'] });
    const ui = pageData(text('en/index.html'), '__OPRA_UI__');
    expect(ui.languages).toStrictEqual(['en', 'tr']);
    expect(ui.docLanguages).toStrictEqual(['en', 'tr']);
    expect(ui.languageUrls).toStrictEqual({ en: '../en/', tr: '../tr/' });
  });

  it('Should let languageUrls replace an address', async () => {
    const { text } = await render({
      languages: ['en', 'tr'],
      languageUrls: { tr: 'https://tr.x.test/' },
    });
    const ui = pageData(text('en/index.html'), '__OPRA_UI__');
    expect(ui.languageUrls).toStrictEqual({
      en: '../en/',
      tr: 'https://tr.x.test/',
    });
  });

  it('Should write a single language at the root', async () => {
    const { paths, text } = await render();
    expect(paths[0]).toStrictEqual('index.html');
    expect(JSON.parse(text('schema/root.json')).info.title).toStrictEqual(
      'Notlar API',
    );
  });

  it('Should give each scope a directory below the language', async () => {
    const { paths, text } = await render({
      languages: ['en', 'tr'],
      scopes: ['api', 'db'],
    });
    expect(paths.filter(p => p.endsWith('.html'))).toStrictEqual([
      'en/api/index.html',
      'en/db/index.html',
      'tr/api/index.html',
      'tr/db/index.html',
    ]);
    const ui = pageData(text('en/db/index.html'), '__OPRA_UI__');
    expect(ui.scope).toStrictEqual('db');
    expect(ui.basePath).toStrictEqual('..');
    expect(ui.languageUrls.tr).toStrictEqual('../../tr/db/');
  });

  it('Should pass defaultGroupBy to the page', () => {
    const ui = (html: string) => pageData(html, '__OPRA_UI__');
    expect(ui(ApiUiFactory.render(doc)).defaultGroupBy).toBeUndefined();
    expect(
      ui(ApiUiFactory.render(doc, { defaultGroupBy: 'sections' }))
        .defaultGroupBy,
    ).toStrictEqual('sections');
  });

  it('Should offer the languages of languageUrls when languages is omitted', () => {
    const html = ApiUiFactory.render(doc, {
      languageUrls: { en: '/en/', tr: '/tr/' },
    });
    expect(pageData(html, '__OPRA_UI__').languages).toStrictEqual(['en', 'tr']);
  });

  it('Should serve the OpenAPI document in the language of the page', async () => {
    const app = express();
    app.use('/reference', expressApiUi(doc));
    const res = await supertest(app).get(
      '/reference/openapi/root.json?lang=tr',
    );
    expect(res.body.info.title).toStrictEqual('Notlar API');
  });

  it('Should serve a reference under its namespace as registered', async () => {
    const app = express();
    app.use('/reference', expressApiUi(doc));
    const res = await supertest(app).get('/reference/schema/Shared.json');
    expect(res.status).toBe(200);
    expect(res.body.info.title).toStrictEqual('Shared');
  });
});
