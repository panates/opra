import { WSApi } from '@opra/common';
import { camelCase, pascalCase } from 'putil-varhelpers';
import { CodeBlock } from '../../code-block.js';
import type { TsGenerator } from '../ts-generator.js';
import { TsDoc } from '../utils/tsdoc.js';

/**
 * Generates TypeScript code for a WebSocket API: a class that holds a controller class for each
 * controller, all sending through one `OpraSocketClient`.
 *
 * @param api - The WebSocket API to generate code for.
 * @returns A promise that resolves to the generated TsFile.
 */
export async function generateWsApi(this: TsGenerator, api: WSApi) {
  let file = this._filesMap.get(api);
  if (file) return file;

  const className = api.name ? pascalCase(api.name) : 'Api';
  file = this.addFile(className + '.ts');
  file.addImport('@opra/client', ['kClient']);
  file.addImport('@opra/socketio-client', ['OpraSocketClient']);

  const indexTs = this.addFile('/index.ts', true);
  indexTs.addExport('.' + file.filename);

  const classBlock = (file.code[className] = new CodeBlock());

  classBlock.doc = new TsDoc()
    .text(api.description)
    .raw(
      'Create it with an `OpraSocketClient` of `@opra/socketio-client`:',
      '```ts',
      `const api = new ${className}(new OpraSocketClient(url));`,
      '```',
    )
    .toString()
    .replace(/\n$/, '');
  classBlock.head = `\nexport class ${className} {\n\t`;
  classBlock.properties = 'readonly [kClient]: OpraSocketClient;';

  const classConstBlock = (classBlock.classConstBlock = new CodeBlock());
  classConstBlock.head = `\n\nconstructor(client: OpraSocketClient) {`;
  classConstBlock.body = `\n\tthis[kClient] = client;`;
  classConstBlock.tail = `\b\n}\n`;

  for (const controller of api.controllers.values()) {
    const generator = this.extend();
    const f = await generator.generateWsController(controller);
    const childClassName = pascalCase(controller.name) + 'Controller';
    file.addImport('.' + f.filename, [childClassName]);
    const property =
      '$' +
      controller.name.charAt(0).toLowerCase() +
      camelCase(controller.name.substring(1));
    classBlock.properties += `\nreadonly ${property}: ${childClassName};`;
    classConstBlock.body += `\nthis.${property} = new ${childClassName}(client);`;
  }

  classBlock.tail = `\b}`;
  return file;
}
