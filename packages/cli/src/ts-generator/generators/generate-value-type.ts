import { ArrayType, type DataType } from '@opra/common';
import type { TsFile } from '../ts-file.js';
import type { TsGenerator } from '../ts-generator.js';
import {
  arrayOf,
  isStructured,
  topLevelFieldNames,
} from '../utils/type-helpers.js';
import { quoteString } from './generate-data-type.js';

/**
 * The TypeScript type of a value a client sends (`input`) or receives (`output`): an object type
 * as `DTO<T>`, without its read-only fields when sent and its write-only fields when received.
 * An array type without a name is written as an array of its item type.
 *
 * @param type - The data type.
 * @param file - The file the type is written in; imports are added to it.
 * @param direction - Whether the client sends or receives the value.
 */
export async function valueTypeDef(
  this: TsGenerator,
  type: DataType,
  file: TsFile,
  direction: 'input' | 'output',
): Promise<string> {
  if (type instanceof ArrayType && !type.name)
    return arrayOf(await valueTypeDef.call(this, type.type, file, direction));
  const xt = await this.generateDataType(type, 'typeDef', file);
  let typeDef = xt.kind === 'embedded' ? xt.code : xt.typeName;
  if (xt.kind === 'internal' || !isStructured(type)) return typeDef;
  file.addImport('ts-gems', ['DTO'], true);
  typeDef = `DTO<${typeDef}>`;
  const omitted = topLevelFieldNames(
    type,
    direction === 'input' ? x => !!x.readonly : x => !!x.writeonly,
    this.options.scope,
  );
  if (omitted.length)
    typeDef = `Omit<${typeDef}, ${omitted.map(quoteString).join(' | ')}>`;
  return typeDef;
}
