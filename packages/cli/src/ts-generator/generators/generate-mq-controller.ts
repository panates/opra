import path from 'node:path';
import {
  BUILTIN,
  type DataType,
  type MQController,
  type MQHeader,
  type MQOperation,
} from '@opra/common';
import { pascalCase } from 'putil-varhelpers';
import { CodeBlock } from '../../code-block.js';
import type { TsFile } from '../ts-file.js';
import type { TsGenerator } from '../ts-generator.js';
import { codeSpan, escapeTsDocText, TsDoc } from '../utils/tsdoc.js';
import { propertyName, quoteString } from './generate-data-type.js';
import type { MQPlatformClient } from './generate-mq-api.js';
import { valueTypeDef } from './generate-value-type.js';

/**
 * Generates TypeScript code for a message queue controller: a class with a method for each
 * operation, publishing a message to the operation's channel.
 *
 * @param controller - The controller to generate code for.
 * @param platform - The client of the API's platform.
 * @returns A promise that resolves to the generated TsFile.
 */
export async function generateMQController(
  this: TsGenerator,
  controller: MQController,
  platform: MQPlatformClient,
) {
  let file = this._filesMap.get(controller);
  if (file) return file;

  const className = pascalCase(controller.name) + 'Controller';
  const clientClass = platform.className;
  file = this.addFile(path.join(this._apiPath, className + '.ts'));
  file.addImport('@opra/client', ['kClient']);
  file.addImport(platform.packageName, [clientClass]);

  const classBlock = (file.code[className] = new CodeBlock());
  classBlock.doc = new TsDoc()
    .text(controller.description)
    .toString()
    .replace(/\n$/, '');
  classBlock.head = `\nexport class ${className} {\n\t`;
  classBlock.properties = `readonly [kClient]: ${clientClass};`;

  const classConstBlock = (classBlock.classConstBlock = new CodeBlock());
  classConstBlock.head = `\n/**
 * @param client - ${clientClass} instance to publish with
 */
constructor(client: ${clientClass}) {`;
  classConstBlock.body = `\n\tthis[kClient] = client;`;
  classConstBlock.tail = `\b\n}\n`;

  for (const operation of controller.operations.values()) {
    const channels = (
      Array.isArray(operation.channel) ? operation.channel : [operation.channel]
    ).filter(x => x != null && x !== '');
    if (!channels.length) {
      this.emit(
        'warn',
        `No method is generated for the operation "${controller.name}.${operation.name}": ` +
          'it has no channel.',
      );
      continue;
    }
    await generateOperation.call(
      this,
      file,
      classBlock,
      controller,
      operation,
      channels,
      platform,
    );
  }

  classBlock.tail = `\b}`;
  return file;
}

async function generateOperation(
  this: TsGenerator,
  file: TsFile,
  classBlock: CodeBlock,
  controller: MQController,
  operation: MQOperation,
  channels: (string | RegExp)[],
  platform: MQPlatformClient,
) {
  const inputTypeOf = (type: DataType) =>
    valueTypeDef.call(this, type, file, 'input');
  const operationBlock = (classBlock['operation_' + operation.name] =
    new CodeBlock());
  // Placeholder, so the comment is written before the method
  operationBlock.doc = '';

  const word = platform.channelWord;
  const names = channels.filter(x => typeof x === 'string');
  const patterns = channels.filter(x => x instanceof RegExp);
  /* A pattern lets the caller choose the channel, so the method takes it as its first argument;
   * a list of channels lets it choose with `options.channel`, the first one by default */
  const channelArg = patterns.length > 0;
  const channelOption = !channelArg && names.length > 1;

  const opDoc = new TsDoc();
  if (operation.description) opDoc.text(operation.description);
  else if (channelArg) opDoc.raw(`Publishes a message to a ${word}.`);
  else opDoc.raw(`Publishes a message to the ${codeSpan(names[0])} ${word}.`);
  if (channelArg || channelOption) {
    opDoc.raw(
      `The operation consumes these ${word}s:`,
      ...channels.map(x => `- ${codeSpan(String(x))}`),
    );
  }
  /* On a platform with requests, an operation with a response is called with request() and
   * resolves with the reply */
  const isRequest = !!(platform.hasRequest && operation.response?.type);
  if (isRequest) {
    opDoc.raw(
      'Waits for the reply of the consumer. To send without waiting, call ' +
        codeSpan('this[kClient].publish()') +
        '.',
    );
  } else if (operation.response?.type) {
    const to = operation.response.channel;
    opDoc.raw(
      `The consumer replies with ${codeSpan(operation.response.type.name || 'a message')}` +
        (to
          ? ` on ${(Array.isArray(to) ? to : [to]).map(x => codeSpan(String(x))).join(', ')}.`
          : '.'),
    );
  }

  /* The headers of the operation, then the controller's ones it does not override */
  const headers: MQHeader[] = [...operation.headers];
  for (const h of controller.headers) {
    if (!headers.some(x => String(x.name) === String(h.name))) headers.push(h);
  }
  const headerProps: string[] = [];
  const headerPatterns: string[] = [];
  let headersRequired = false;
  for (const h of headers) {
    if (h.name instanceof RegExp) {
      headerPatterns.push(String(h.name));
      continue;
    }
    const typeDef = h.type ? await inputTypeOf(h.type) : 'any';
    if (h.required) headersRequired = true;
    const doc = h.description || h.deprecated ? new TsDoc() : undefined;
    if (doc) {
      doc.text(h.description);
      if (h.deprecated)
        doc.tag(
          '@deprecated',
          typeof h.deprecated === 'string' ? h.deprecated : undefined,
        );
    }
    headerProps.push(
      (doc ? doc.toString() : '') +
        `${propertyName(h.name)}${h.required ? '' : '?'}: ${typeDef};`,
    );
  }
  if (headerPatterns.length) {
    headerProps.push(
      `/** Headers named by ${headerPatterns.join(', ')} */\n[name: string]: unknown;`,
    );
  }
  const headersType = headerProps.length
    ? `{\n\t${headerProps.join('\n')}\b\n}`
    : '';

  /* The options type: the client's publish options with the key and header types */
  const typeArgs: string[] = [];
  if (platform.hasKey) {
    typeArgs.push(
      operation.keyType ? await inputTypeOf(operation.keyType) : 'string',
    );
  }
  if (headersType) typeArgs.push(headersType);
  let optionsType =
    `${platform.className}.${isRequest ? platform.requestOptions : 'PublishOptions'}` +
    (typeArgs.length ? `<${typeArgs.join(', ')}>` : '');
  // The client's options take headers as optional; a required header makes them required
  if (headersRequired) optionsType += ' & { headers: object }';
  if (channelOption)
    optionsType += ` & { channel?: ${names.map(x => quoteString(x as string)).join(' | ')} }`;

  const args: string[] = [];
  if (channelArg) {
    args.push('channel: string');
    opDoc.tag(
      '@param',
      `channel - The ${word} to publish to, one the operation consumes.`,
    );
  }
  args.push(`payload: ${await inputTypeOf(operation.type)}`);
  opDoc.tag(
    '@param',
    'payload - ' +
      (operation.type.name &&
      !(operation.type.node.getDocument() as any)[BUILTIN] &&
      operation.type.description
        ? escapeTsDocText(operation.type.description)
        : 'The message payload.'),
  );
  args.push(`options${headersRequired ? '' : '?'}: ${optionsType}`);
  opDoc.tag(
    '@param',
    'options - The ' +
      (platform.hasKey ? 'key, headers' : 'headers') +
      (channelOption ? `, ${word}` : '') +
      ' and other fields of the message.',
  );
  opDoc.tag(
    '@returns',
    isRequest ? 'The payload of the reply.' : platform.returns,
  );
  opDoc.tag(
    '@throws',
    isRequest
      ? 'A `ClientError` of `@opra/client` when the consumer replies with errors, sending ' +
          'fails or no reply comes in time.'
      : 'A `ClientError` of `@opra/client` when publishing fails.',
  );

  const resultType = `Promise<${
    isRequest
      ? await valueTypeDef.call(this, operation.response.type, file, 'output')
      : platform.resultType
  }>`;
  const call = isRequest ? 'request' : 'publish';

  operationBlock.doc = '\n' + opDoc.toString();
  operationBlock.head = `${operation.name}(${args.join(', ')}): ${resultType} {`;
  if (channelOption) {
    operationBlock.body =
      `\n\tconst { channel = ${quoteString(names[0] as string)}, ...rest } = options ?? {};` +
      `\nreturn this[kClient].${call}(channel, payload, rest);`;
  } else {
    operationBlock.body =
      `\n\treturn this[kClient].${call}(` +
      `${channelArg ? 'channel' : quoteString(names[0] as string)}, payload, options);`;
  }
  operationBlock.tail = `\b\n}\n`;
}
