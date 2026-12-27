<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/api-ui

Modern, interactive API reference UI rendering an Opra `ApiDocument`'s native schema

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

## Installation

```bash
npm install @opra/api-ui
```

## Usage

```ts
import { ApiUiFactory } from '@opra/api-ui';

const html = ApiUiFactory.render(apiDocument, {
  pageTitle: 'My API',
});
```

### Express

```ts
import { expressApiUi } from '@opra/api-ui';

app.use('/reference', expressApiUi(apiDocument, { pageTitle: 'My API' }));
```

### Static site

`ApiUiFactory.renderStatic` makes every file of a reference that needs no server: the page in each language, and the files its "Export" menu asks for. Write them to a directory and publish it.

```ts
import fs from 'node:fs/promises';
import path from 'node:path';
import { ApiUiFactory } from '@opra/api-ui';

const files = await ApiUiFactory.renderStatic(apiDocument, {
  languages: ['en', 'tr'],
  defaultGroupBy: 'sections',
});
for (const file of files) {
  const target = path.join('dist/reference', file.path);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, file.contents);
}
```

With more than one language, each one gets its own directory (`en/`, `tr/`) and nothing is written at the root, so redirect the root to the language you prefer. Making the export files needs `@opra/openapi`, `@opra/cli` and `esbuild`.

To publish a page you made with `render()`, pass `languageUrls` (such as `{ en: '/en/', tr: '/tr/' }`) to tell the language selector where the other languages are.

Unlike Swagger UI or Scalar, this package renders Opra's own native schema directly — controllers (with nested sub-controllers), operations, and data types (complex, simple, enum, union, mixin, mapped) — with no conversion to OpenAPI and no external UI dependency. The whole client-side renderer is a small, dependency-free vanilla JS/CSS bundle inlined into the page.

The reference UI is organized as separate pages (not one long scrolling document): an overview page, one page per controller, one page per operation, and one page per named model, all linked from a sidebar tree that mirrors the controller hierarchy and groups models by kind.

If the `ApiDocument` has `references` to other documents, a document switcher in the header lets the viewer jump to any of them — the referenced document's schema is fetched on demand from the server's `$schema?id=...` endpoint the first time it's selected.

[npm-image]: https://img.shields.io/npm/v/@opra/api-ui
[npm-url]: https://npmjs.org/package/@opra/api-ui
[downloads-image]: https://img.shields.io/npm/dm/@opra/api-ui.svg
[downloads-url]: https://npmjs.org/package/@opra/api-ui
[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg
[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml
[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev
[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
