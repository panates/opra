import path from 'node:path';
import {
  ArrayType,
  BUILTIN,
  type DataType,
  WSController,
  type WSOperation,
} from '@opra/common';
import { pascalCase } from 'putil-varhelpers';
import { CodeBlock } from '../../code-block.js';
import type { TsFile } from '../ts-file.js';
import type { TsGenerator } from '../ts-generator.js';
import { codeSpan, escapeTsDocText, TsDoc } from '../utils/tsdoc.js';
import {
  arrayOf,
  isStructured,
  topLevelFieldNames,
} from '../utils/type-helpers.js';
import { quoteString } from './generate-data-type.js';

const RESERVED_WORDS = new Set([
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'let',
  'static',
  'implements',
  'interface',
  'package',
  'private',
  'protected',
  'public',
  'await',
  'options',
]);

/**
 * Generates TypeScript code for a WebSocket controller: a class with a method for each operation,
 * which sends the operation's event through an `OpraSocketClient`.
 *
 * @param controller - The WebSocket controller to generate code for.
 * @returns A promise that resolves to the generated TsFile.
 */
export async function generateWsController(
  this: TsGenerator,
  controller: WSController,
) {
  let file = this._filesMap.get(controller);
  if (file) return file;

  const className = pascalCase(controller.name) + 'Controller';
  const scope = this.options.scope;

  /**
   * The type of a value sent to the server: an object type without its read-only fields.
   */
  const inputTypeOf = async (type: DataType, f: TsFile): Promise<string> => {
    if (type instanceof ArrayType && !type.name)
      return arrayOf(await inputTypeOf(type.type, f));
    const xt = await this.generateDataType(type, 'typeDef', f);
    let typeDef = xt.kind === 'embedded' ? xt.code : xt.typeName;
    if (xt.kind === 'internal' || !isStructured(type)) return typeDef;
    f.addImport('ts-gems', ['DTO'], true);
    typeDef = `DTO<${typeDef}>`;
    const readonlyFields = topLevelFieldNames(type, x => !!x.readonly, scope);
    if (readonlyFields.length)
      typeDef = `Omit<${typeDef}, ${readonlyFields.map(quoteString).join(' | ')}>`;
    return typeDef;
  };

  /**
   * The type of a value the server sends: an object type without its write-only fields.
   */
  const outputTypeOf = async (type: DataType, f: TsFile): Promise<string> => {
    if (type instanceof ArrayType && !type.name)
      return arrayOf(await outputTypeOf(type.type, f));
    const xt = await this.generateDataType(type, 'typeDef', f);
    let typeDef = xt.kind === 'embedded' ? xt.code : xt.typeName;
    if (xt.kind === 'internal' || !isStructured(type)) return typeDef;
    f.addImport('ts-gems', ['DTO'], true);
    typeDef = `DTO<${typeDef}>`;
    const writeonlyFields = topLevelFieldNames(type, x => !!x.writeonly, scope);
    if (writeonlyFields.length)
      typeDef = `Omit<${typeDef}, ${writeonlyFields.map(quoteString).join(' | ')}>`;
    return typeDef;
  };

  file = this.addFile(path.join(this._apiPath, className + '.ts'));
  file.addImport('@opra/client', ['kClient']);
  file.addImport('@opra/socketio-client', ['OpraSocketClient']);

  const classBlock = (file.code[className] = new CodeBlock());

  const classDoc = new TsDoc().text(controller.description);
  const patternOperations = [...controller.operations.values()].filter(
    op => op.event instanceof RegExp,
  );
  if (patternOperations.length) {
    /* A method can not be generated for an event pattern; the client's emit() and request()
     * reach those events */
    classDoc.raw(
      'Operations for event patterns, called with ' +
        codeSpan('this[kClient].request(event, args)') +
        ':',
      ...patternOperations.map(
        op =>
          `- ${codeSpan(String(op.event))}` +
          (op.description ? ': ' + escapeTsDocText(op.description) : ''),
      ),
    );
  }
  classBlock.doc = classDoc.toString().replace(/\n$/, '');
  classBlock.head = `\nexport class ${className} {\n\t`;
  classBlock.properties = 'readonly [kClient]: OpraSocketClient;';

  const classConstBlock = (classBlock.classConstBlock = new CodeBlock());
  classConstBlock.head = `\n/**
 * @param client - OpraSocketClient instance to operate
 */
constructor(client: OpraSocketClient) {`;
  classConstBlock.body = `\n\tthis[kClient] = client;`;
  classConstBlock.tail = `\b\n}\n`;

  for (const operation of controller.operations.values()) {
    if (operation.event instanceof RegExp) {
      this.emit(
        'warn',
        `No method is generated for the operation "${controller.name}.${operation.name}": ` +
          `it handles the event pattern ${String(operation.event)}.`,
      );
      continue;
    }
    await generateOperation.call(this, file, classBlock, operation, {
      inputTypeOf,
      outputTypeOf,
    });
  }

  classBlock.tail = `\b}`;
  return file;
}

async function generateOperation(
  this: TsGenerator,
  file: TsFile,
  classBlock: CodeBlock,
  operation: WSOperation,
  helpers: {
    inputTypeOf: (type: DataType, f: TsFile) => Promise<string>;
    outputTypeOf: (type: DataType, f: TsFile) => Promise<string>;
  },
) {
  const event = operation.event as string;
  const operationBlock = (classBlock['operation_' + operation.name] =
    new CodeBlock());
  // Placeholder, so the comment is written before the method
  operationBlock.doc = '';

  const opDoc = new TsDoc();
  if (operation.description) opDoc.text(operation.description);
  else opDoc.raw(`Sends the ${codeSpan(event)} event.`);

  /* Arguments, named after their types since the schema has no argument names */
  const args: { name: string; code: string; optional: boolean }[] = [];
  const usedNames = new Set<string>();
  for (const [i, arg] of operation.arguments.entries()) {
    /* A type of the API names its argument, `mail` for `Mail`; a built-in one such as `string`
     * does not */
    const ownType =
      !!arg.type.name && !(arg.type.node.getDocument() as any)[BUILTIN];
    let name = ownType
      ? arg.type.name!.charAt(0).toLowerCase() + arg.type.name!.substring(1)
      : '';
    if (!name || RESERVED_WORDS.has(name) || !/^[A-Za-z_$][\w$]*$/.test(name))
      name = 'arg' + i;
    if (usedNames.has(name)) name += i;
    usedNames.add(name);
    args.push({
      name,
      code: await helpers.inputTypeOf(arg.type, file),
      optional: !arg.required,
    });
    opDoc.tag(
      '@param',
      `${name} - ` +
        (ownType && arg.type.description
          ? escapeTsDocText(arg.type.description)
          : `Argument ${i + 1} of the event.`),
    );
  }
  opDoc.tag('@param', 'options - Options of this request.');

  /* An optional argument followed by a required one can not use `?`, so it takes `undefined` */
  const argCode = args.map((arg, i) => {
    if (!arg.optional) return `${arg.name}: ${arg.code}`;
    const laterRequired = args.slice(i + 1).some(a => !a.optional);
    return laterRequired
      ? `${arg.name}: ${arg.code} | undefined`
      : `${arg.name}?: ${arg.code}`;
  });
  argCode.push('options?: OpraSocketClient.RequestOptions');

  const returnType = operation.response
    ? await helpers.outputTypeOf(operation.response, file)
    : 'void';

  opDoc.tag(
    '@returns',
    operation.response
      ? 'The payload of the result.'
      : 'Resolves when the server acknowledges the event.',
  );
  opDoc.tag(
    '@throws',
    'A `ClientError` of `@opra/client` when the server sends an error or does not acknowledge ' +
      'in time.',
  );
  opDoc.tag('@see', codeSpan(event) + ' event');
  operationBlock.doc = '\n' + opDoc.toString();
  operationBlock.head = `${operation.name}(${argCode.join(', ')}): Promise<${returnType}> {`;
  operationBlock.body =
    `\n\treturn this[kClient].request(${quoteString(event)}, ` +
    `[${args.map(a => a.name).join(', ')}], options);`;
  operationBlock.tail = `\b\n}\n`;
}
