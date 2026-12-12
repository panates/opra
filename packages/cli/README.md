<div align="center">

<a href="https://oprajs.com">
  <img src="https://oprajs.com/img/opra-header-block.webp" width="880" alt="OPRA — Open Platform for Rich APIs" />
</a>

# @opra/cli

CLI tools for the OPRA framework — generate typed clients with `oprimp`

[![NPM Version][npm-image]][npm-url]
[![NPM Downloads][downloads-image]][downloads-url]
[![CI Tests][ci-test-image]][ci-test-url]
[![Test Coverage][coveralls-image]][coveralls-url]

[🌐 Documentation](https://oprajs.com) · [🚀 Getting Started](https://oprajs.com/docs/introduction) · [📦 Packages](https://github.com/panates/opra#packages) · [💬 Issues](https://github.com/panates/opra/issues)

</div>

---

`@opra/cli` is a command-line tool for OPRA (Open Platform for Rich APIs). It features `oprimp`, a
TypeScript code generator that creates client-side models and API services from an OPRA service,
a schema file or a module.

## Installation

You can install `@opra/cli` globally or as a development dependency in your project.

### Global Installation

```bash
npm install -g @opra/cli
```

### Local Installation

```bash
npm install --save-dev @opra/cli
```

## CLI Usage: oprimp

`oprimp generate` (the default command) generates TypeScript code from an OPRA document. It reads
the document from a running service, a schema file or a module.

```bash
oprimp [generate] <source> <outDir> [options]
```

### Arguments

- `source`: where the document comes from:
  - a service URL, starting with `http://` or `https://` (e.g. `http://localhost:3000/opra`);
  - a schema file ending with `.json`, as `oprimp schema:export` writes it;
  - a module exporting an `ApiDocument`, optionally with the export name after a `#`
    (e.g. `./src/api-document.ts#CustomerApiDocument`). The export can also be a function or a
    namespace with `create()` that returns the document. A `.ts` module needs a TypeScript loader
    (`@swc-node/register`, `tsx` or `ts-node`) in the project.
- `outDir`: The output directory where the generated files will be saved.

### Options

- `--ext`: Adds `.js` extension to imports. This is useful for ESM projects.
- `--refns`: Exports referenced API documentation with namespaces.
- `--lang <lang>`: Language of the documentation texts, for a service URL or a module.
- `--scope <scope>`: Scope to generate for, for a module only. A service exports its own scope, and
  a schema file holds the scope it was exported for.
- `--api <name...>`: For a service URL: the APIs to generate from the service's catalog, read from
  `$schema/{name}` instead of `$schema`. With more than one, each is written to `<outDir>/<name>`.
- `--no-color`: Disables colors in log messages.
- `-v, --version`: Displays the version number.
- `-h, --help`: Displays help information.

HTTP, WebSocket, Kafka and RabbitMQ APIs get an API client. For a message queue API of another
platform, only the data types are generated.

### WebSocket APIs

A WebSocket API served with `@opra/socketio` gets an API class with a controller class for each
controller, and a method for each operation. A method sends the operation's event through an
`OpraSocketClient` of `@opra/socketio-client`, waits for the acknowledgement and resolves with the
payload.
A WebSocket service has no HTTP endpoint of its own: generate from the catalog of an HTTP server
that publishes its schema (`--api`), a module or a schema file.

```typescript
import { OpraSocketClient } from '@opra/socketio-client';
import { MailApi } from './generated';

const api = new MailApi(new OpraSocketClient('https://api.example.com'));
const result = await api.$mail.sendMail({ to: 'a@b.c' });
```

- An argument is named after its type (`mail` for `Mail`), or `arg0`, `arg1` for a built-in type.
  It is optional unless the operation marks it `required`.
- An operation for an event pattern (a `RegExp`) gets no method. The controller's comment lists
  it; call it with `api.$mail[kClient].request(event, args)`.

### Kafka and RabbitMQ APIs

A message queue API served with `@opra/kafka` or `@opra/rabbitmq` gets an API class with a
controller class for each controller, and a method for each operation. A method publishes a message
to the operation's channel through an `OpraKafkaClient` of `@opra/kafka-client` or an
`OpraRMQClient` of `@opra/rabbitmq-client`. Generate from the catalog of an HTTP server that
publishes its schema (`--api`), a module or a schema file.

```typescript
import { OpraKafkaClient } from '@opra/kafka-client';
import { MailApi } from './generated';

const api = new MailApi(new OpraKafkaClient({ brokers: ['localhost:9092'] }));
await api.$mail.sendMail({ to: 'a@b.c' }, { key: 'm1', headers: { priority: 1 } });
```

```typescript
import { OpraRMQClient } from '@opra/rabbitmq-client';

const api = new MailApi(new OpraRMQClient({ url: 'amqp://guest:guest@localhost:5672' }));
await api.$mail.sendMail({ to: 'a@b.c' });
```

- The payload is typed without its read-only fields. The headers of the operation and its
  controller are typed in `options.headers`; a `required` header makes `options` required. On
  Kafka, `options.key` takes the operation's key type, `string` when it declares none.
- An operation on a list of channels publishes to the first one; `options.channel` picks another.
- An operation on a channel pattern (a `RegExp`) takes the channel as its first argument.
- An operation with a response calls `request()` and resolves with the reply, typed by the
  response without its write-only fields. On Kafka, `options.timeout` sets how long it waits;
  on RabbitMQ, `rpc.timeout` of the client does.
- The generated code imports `kClient` from `@opra/client`: install it next to the client
  package. This holds for WebSocket APIs too.

### APIs of a server: `apis`

An HTTP server can publish the schemas of its other APIs too (Kafka, RabbitMQ, Socket.IO). `apis`
lists what a server publishes; `generate --api <name>` reads one of them.

```bash
oprimp apis http://localhost:3000/v1
oprimp generate http://localhost:3000/v1 ./src/generated --api MailEvents
```

### Exporting a schema file: `schema:export`

`schema:export` writes the schema of a module's document to a file, with its referenced documents
in it. `generate` can then read the file without a running service, for example in the CI of a
client project.

```bash
oprimp schema:export <module> [outFile] [--scope <scope>] [--lang <lang>]
```

The output is the same for the same document, so the file can be kept in git. Without `outFile`
the schema is printed. A schema holds one language and, unless `--scope '*'` exports every
scope, one scope: choose them here.

### Documentation texts: `docs:extract` and `docs:studio`

```bash
oprimp docs:extract <module> [outFile]
oprimp docs:studio <module> [--lang <lang>] [--port 7300] [--scope <scope>]
```

`docs:extract` writes the translation skeleton of a module's document: to `outFile`, or through
the document's own translation store. `docs:studio` opens a local editor for the documentation
texts at `http://localhost:7300`, and writes the edits to the bundle of `--lang` (the
document's own language by default).

### Examples

Generate TypeScript code from a local OPRA service:

```bash
npx oprimp http://localhost:3000/opra ./src/generated
```

If your project uses ESM and requires file extensions in imports:

```bash
npx oprimp http://localhost:3000/opra ./src/generated --ext
```

Generate from the document module, without starting the service:

```bash
npx oprimp ./src/api-document.ts#CustomerApiDocument ./src/generated --scope api
```

Export the schema in the service project and generate from it in the client project:

```bash
npx oprimp schema:export ./src/api-document.ts#CustomerApiDocument ./schema/customer-api.json --scope api
npx oprimp ./schema/customer-api.json ./src/generated
```

## Programmatic Usage

You can also use the `TsGenerator` class programmatically in your scripts.

```typescript
import { TsGenerator } from '@opra/cli';

async function generate() {
  const generator = new TsGenerator({
    serviceUrl: 'http://localhost:3000/opra',
    outDir: './src/generated',
    importExt: true, // Optional: add .js extensions
    fileHeader: '/* Generated by OPRA */', // Optional: add a header to files
  });

  await generator.generate();
  console.log('Generation completed!');
}

generate().catch(console.error);
```

### TsGenerator Options

| Option                | Type      | Description                                                    |
|-----------------------|-----------|----------------------------------------------------------------|
| `serviceUrl`          | `string`  | The URL of the OPRA service. Not needed when a document is passed to `generate(document)` or `generateFiles(document)`. |
| `outDir`              | `string`  | The output directory `generate()` writes to. Defaults to `cwd`. |
| `api`                 | `string`  | The API of the service's catalog to read, from `$schema/{api}`. |
| `writer`              | `IFileWriter` | Writes the files. Defaults to a writer to the disk.        |
| `cwd`                 | `string`  | The current working directory. Defaults to `process.cwd()`.    |
| `logger`              | `ILogger` | Logger instance for outputting information.                    |
| `fileHeader`          | `string`  | Optional header text to add to the top of each generated file. |
| `importExt`           | `boolean` | Whether to add `.js` extension to imports.                     |
| `referenceNamespaces` | `boolean` | Whether to export references with namespaces.                  |
| `lang`                | `string`  | Language of the documentation texts fetched from the service.  |
| `scope`               | `string`  | Scope to generate the types for, for a document built in memory. |

`exportSchema(document, { scope, lang })` returns the schema of a document with its referenced
documents in it, the same shape `schema:export` writes.

## Support

You can report bugs and discuss features on the [GitHub issues](https://github.com/panates/opra/issues) page.

## Node Compatibility

- node >= 22.x

## License

Available under [MIT](LICENSE) license.

[npm-image]: https://img.shields.io/npm/v/@opra/cli

[npm-url]: https://npmjs.org/package/@opra/cli

[downloads-image]: https://img.shields.io/npm/dm/@opra/cli.svg

[downloads-url]: https://npmjs.org/package/@opra/cli

[ci-test-image]: https://github.com/panates/opra/actions/workflows/test.yml/badge.svg

[ci-test-url]: https://github.com/panates/opra/actions/workflows/test.yml

[coveralls-image]: https://coveralls.io/repos/github/panates/opra/badge.svg?branch=dev

[coveralls-url]: https://coveralls.io/github/panates/opra?branch=dev
