import { MQApi } from '@opra/common';
import { camelCase, pascalCase } from 'putil-varhelpers';
import { CodeBlock } from '../../code-block.js';
import type { TsGenerator } from '../ts-generator.js';
import { TsDoc } from '../utils/tsdoc.js';

/**
 * What the generated code of a message queue platform publishes with.
 */
export interface MQPlatformClient {
  /** The client class, such as `OpraKafkaClient`. */
  className: string;
  /** The package the client class comes from. */
  packageName: string;
  /** The type `publish()` resolves with. */
  resultType: string;
  /** Whether the client sends requests that wait for a reply, with `request()`. */
  hasRequest: boolean;
  /** The options type of `request()`, in the client's namespace. */
  requestOptions: string;
  /** Whether a message has a key. */
  hasKey: boolean;
  /** What the platform calls a channel, such as `topic`. */
  channelWord: string;
  /** How a client is created, for the API class comment. */
  example: string;
  /** What `publish()` resolves with, for the method comments. */
  returns: string;
}

const PLATFORM_CLIENTS: Record<string, MQPlatformClient> = {
  kafka: {
    className: 'OpraKafkaClient',
    packageName: '@opra/kafka-client',
    resultType: 'OpraKafkaClient.PublishResult',
    hasRequest: true,
    requestOptions: 'RequestOptions',
    hasKey: true,
    channelWord: 'topic',
    example: "new OpraKafkaClient({ brokers: ['localhost:9092'] })",
    returns: 'The offsets the message was written at.',
  },
  rabbitmq: {
    className: 'OpraRMQClient',
    packageName: '@opra/rabbitmq-client',
    resultType: 'void',
    hasRequest: true,
    requestOptions: 'PublishOptions',
    hasKey: false,
    channelWord: 'queue',
    example: "new OpraRMQClient({ url: 'amqp://localhost' })",
    returns: 'Resolves when the broker has the message.',
  },
};

/**
 * The client the generated code of a message queue API publishes with, or `undefined` when no
 * client package serves its platform.
 *
 * @param api - The message queue API.
 */
export function getMQPlatformClient(api: MQApi): MQPlatformClient | undefined {
  return PLATFORM_CLIENTS[String(api.platform).toLowerCase()];
}

/**
 * Generates TypeScript code for a message queue API: a class that holds a controller class for
 * each controller, all publishing through one client of the API's platform.
 *
 * @param api - The message queue API to generate code for.
 * @returns A promise that resolves to the generated TsFile.
 */
export async function generateMQApi(this: TsGenerator, api: MQApi) {
  let file = this._filesMap.get(api);
  if (file) return file;
  const platform = getMQPlatformClient(api)!;
  const clientClass = platform.className;

  const className = api.name ? pascalCase(api.name) : 'Api';
  file = this.addFile(className + '.ts');
  file.addImport('@opra/client', ['kClient']);
  file.addImport(platform.packageName, [clientClass]);

  const indexTs = this.addFile('/index.ts', true);
  indexTs.addExport('.' + file.filename);

  const classBlock = (file.code[className] = new CodeBlock());

  classBlock.doc = new TsDoc()
    .text(api.description)
    .raw(
      `Create it with an \`${clientClass}\` of \`${platform.packageName}\`:`,
      '```ts',
      `const api = new ${className}(${platform.example});`,
      '```',
    )
    .toString()
    .replace(/\n$/, '');
  classBlock.head = `\nexport class ${className} {\n\t`;
  classBlock.properties = `readonly [kClient]: ${clientClass};`;

  const classConstBlock = (classBlock.classConstBlock = new CodeBlock());
  classConstBlock.head = `\n\nconstructor(client: ${clientClass}) {`;
  classConstBlock.body = `\n\tthis[kClient] = client;`;
  classConstBlock.tail = `\b\n}\n`;

  for (const controller of api.controllers.values()) {
    const generator = this.extend();
    const f = await generator.generateMQController(controller, platform);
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
