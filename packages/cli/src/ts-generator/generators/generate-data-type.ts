import path from 'node:path';
import { updateErrorMessage } from '@jsopen/objects';
import {
  ApiField,
  ArrayType,
  ComplexType,
  DataType,
  EnumType,
  MappedType,
  MixinType,
  OperationResult,
  SimpleType,
  UnionType,
} from '@opra/common';
import { CodeBlock } from '../../code-block.js';
import { TsFile } from '../ts-file.js';
import type { TsGenerator } from '../ts-generator.js';
import { codeSpan, escapeTsDocText, joinUrl, TsDoc } from '../utils/tsdoc.js';

const internalTypeNames = [
  'any',
  'boolean',
  'bigint',
  'number',
  'null',
  'string',
  'object',
];

type Intent = 'root' | 'extends' | 'typeDef';

export type generateDataTypeResult =
  | {
      kind: 'internal';
      typeName: string;
    }
  | {
      kind: 'named';
      typeName: string;
      file: TsFile;
    }
  | {
      kind: 'embedded';
      code: string;
    };

/**
 * Generates TypeScript code for a given data type.
 *
 * @param dataType - The data type to generate code for.
 * @param intent - The generation intent (root, extends, typeDef).
 * @param currentFile - The current file being generated.
 * @returns A promise that resolves to the generation result.
 * @throws {@link TypeError} If currentFile is not provided for embedded generation.
 */
export async function generateDataType(
  this: TsGenerator,
  dataType: DataType,
  intent: Intent,
  currentFile?: TsFile,
): Promise<generateDataTypeResult> {
  const doc = dataType.node.getDocument();
  if (doc.id !== this._document?.id) {
    const { generator } = await this.generateDocument(doc);
    return await generator.generateDataType(dataType, intent, currentFile);
  }
  try {
    const typeName = dataType.name;
    if (typeName) {
      if (
        dataType instanceof ComplexType &&
        dataType.ctor === OperationResult
      ) {
        if (currentFile)
          currentFile.addImport('@opra/common', [typeName], true);
        return { kind: 'internal', typeName: dataType.name };
      }
      if (internalTypeNames.includes(typeName)) {
        // A bigint is sent as a string in JSON
        return {
          kind: 'internal',
          typeName: typeName === 'bigint' ? 'string' : typeName,
        };
      }
      let file = this._filesMap.get(dataType);
      if (file) {
        if (currentFile) currentFile.addImport(file.filename, [typeName], true);
        return { kind: 'named', file, typeName: dataType.name };
      }

      if (dataType instanceof SimpleType)
        file = this.addFile(
          path.join(this._documentRoot, '/simple-types.ts'),
          true,
        );
      else if (dataType instanceof EnumType) {
        file = this.addFile(
          path.join(this._typesRoot, 'enums', typeName + '.ts'),
          true,
        );
      } else
        file = this.addFile(
          path.join(this._typesRoot, 'types', typeName + '.ts'),
          true,
        );
      this._filesMap.set(dataType, file);

      if (file.exportTypes.includes(typeName)) {
        if (currentFile) currentFile.addImport(file.filename, [typeName], true);
        return { kind: 'named', file, typeName: dataType.name };
      }
      file.exportTypes.push(typeName);

      const typesIndexTs = this.addFile(
        path.join(this._typesRoot, 'index.ts'),
        true,
      );
      const indexTs = this.addFile('/index.ts', true);
      indexTs.addExport(typesIndexTs.filename, undefined, this._typesNamespace);

      const codeBlock = (file.code['type_' + typeName] = new CodeBlock());
      // Placeholder, so the comment is written before the type
      codeBlock.doc = '';
      codeBlock.type_start = `export `;
      await this._generateTypeCode(file, dataType, codeBlock, 'root');
      const tsDoc = new TsDoc().text(dataType.description);
      if (dataType instanceof SimpleType)
        addConstraints(tsDoc, dataType.properties);
      addExamples(tsDoc, dataType.examples);
      tsDoc.tag(
        '@see',
        codeSpan(
          joinUrl(
            doc.url || this.serviceUrl,
            (doc.url ? '$schema' : this.schemaPath) + '/#types/' + typeName,
          ),
        ),
      );
      codeBlock.doc = tsDoc.toString();
      codeBlock.type_end = '\n\n';
      typesIndexTs.addExport(file.filename);

      if (currentFile) currentFile.addImport(file.filename, [typeName], true);
      return { kind: 'named', file, typeName };
    }

    if (!currentFile)
      throw new TypeError(`You must provide currentFile to generate data type`);
    const codeBlock = new CodeBlock();
    await this._generateTypeCode(currentFile, dataType, codeBlock, intent);
    return { kind: 'embedded', code: codeBlock.toString() };
  } catch (e: any) {
    updateErrorMessage(e, `(${dataType.name}) ` + e.message);
    throw e;
  }
}

/**
 * Generates the TypeScript type definition for a data type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The data type to generate code for.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 * @throws {@link TypeError} If name is required but not provided.
 */
export async function _generateTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: DataType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  if (intent === 'root' && !dataType.name) {
    throw new TypeError(
      `Name required to generate data type code to root intent`,
    );
  }
  if (dataType instanceof ArrayType) {
    await this._generateArrayTypeCode(currentFile, dataType, codeBlock, intent);
    return;
  }
  if (dataType instanceof ComplexType) {
    await this._generateComplexTypeCode(
      currentFile,
      dataType,
      codeBlock,
      intent,
    );
    return;
  }
  if (dataType instanceof EnumType) {
    return await this._generateEnumTypeCode(
      currentFile,
      dataType,
      codeBlock,
      intent,
    );
  }
  if (dataType instanceof MappedType) {
    return await this._generateMappedTypeCode(
      currentFile,
      dataType,
      codeBlock,
      intent,
    );
  }
  if (dataType instanceof MixinType) {
    return await this._generateMixinTypeCode(
      currentFile,
      dataType,
      codeBlock,
      intent,
    );
  }
  if (dataType instanceof SimpleType) {
    return await this._generateSimpleTypeCode(
      currentFile,
      dataType,
      codeBlock,
      intent,
    );
  }
  if (dataType instanceof UnionType) {
    return await this._generateUnionTypeCode(
      currentFile,
      dataType,
      codeBlock,
      intent,
    );
  }
  /* istanbul ignore next */
  throw new TypeError(
    `${dataType.kind} data types can not be directly exported`,
  );
}

/**
 * Generates code for an array type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The array data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 * @throws {@link TypeError} If array type is attempted to be extended.
 */
export async function _generateArrayTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: ArrayType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  if (intent === 'extends')
    throw new TypeError('Array types can not be extended');
  let out: string;
  const x = await this.generateDataType(dataType.type, 'typeDef', currentFile);
  if (x.kind === 'embedded') {
    out =
      x.code.includes('|') || x.code.includes('&')
        ? '(' + x.code + ')'
        : x.code;
  } else out = x.typeName;
  codeBlock.typeDef =
    intent === 'root' ? `type ${dataType.name} = ${out}[]` : `${out}[]`;
}

/**
 * Generates code for a complex type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The complex data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 */
export async function _generateComplexTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: ComplexType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  let out = intent === 'root' ? `interface ${dataType.name} ` : '';

  const scope = this.options.scope;
  // In a scope, a field's `Override()` for it replaces the field's own settings
  const ownFields = [...dataType.fields(scope || '*')]
    .filter(f => f.origin === dataType)
    .map(f => f.forScope(scope));

  if (dataType.base) {
    const base = await this.generateDataType(
      dataType.base,
      'extends',
      currentFile,
    );
    let baseDef = base.kind === 'embedded' ? base.code : base.typeName;
    const omitBaseFields = ownFields.filter(f =>
      dataType.base!.findField(f.name),
    );
    if (omitBaseFields.length)
      baseDef = `Omit<${baseDef}, ${omitBaseFields.map(x => "'" + x.name + "'").join(' | ')}>`;

    if (intent === 'root') out += `extends ${baseDef} `;
    else {
      out += baseDef;
      if (!ownFields.length) {
        codeBlock.typeDef = out;
        return;
      }
      out += ' & ';
    }
  }

  out += '{\n\t';
  let i = 0;
  for (const field of ownFields) {
    const fieldCode = new CodeBlock();
    if (i++) out += '\n';

    fieldCode.doc = generateFieldDoc(field);

    // Print field name
    fieldCode.def = '';
    if (field.readonly) fieldCode.def += 'readonly ';
    fieldCode.def += `${propertyName(field.name)}${field.required ? '' : '?'}: `;

    let typ: string;
    if (field.fixed != null) {
      const t = typeof field.fixed;
      typ =
        t === 'number' || t === 'boolean'
          ? String(field.fixed)
          : quoteString(String(field.fixed));
    } else {
      const x = await this.generateDataType(field.type, 'typeDef', currentFile);
      typ = x.kind === 'embedded' ? x.code : x.typeName;
    }
    if (field.isArray && !(field.type instanceof ArrayType)) {
      fieldCode.def += /[a-zA-Z]\w*/.test(typ)
        ? typ + '[];\n'
        : '(' + typ + ')[];\n';
    } else fieldCode.def += typ + ';\n';
    out += fieldCode.toString();
  }
  /* `true` and a DataType accept extra fields; `['error', ...]` rejects them. An index signature
   * must allow the type of every declared field, so a DataType is noted in the comment only. */
  if (dataType.additionalFields === true) out += '[key: string]: any;\n';
  else if (dataType.additionalFields instanceof DataType) {
    const x = await this.generateDataType(
      dataType.additionalFields,
      'typeDef',
      currentFile,
    );
    out +=
      new TsDoc()
        .raw(
          `Additional fields have the type ${codeSpan(x.kind === 'embedded' ? x.code : x.typeName)}.`,
        )
        .toString() + '[key: string]: any;\n';
  }
  codeBlock.typeDef = out + '\b}';
}

/**
 * Generates code for an enum type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The enum data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 */
export async function _generateEnumTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: EnumType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  if (intent === 'root') {
    let out = `enum ${dataType.name} {\n\t`;
    for (const [key, info] of Object.entries(dataType.attributes)) {
      const value = enumValue(dataType, key);
      out += new TsDoc().text(info.description).toString();
      out +=
        `${enumMemberName(info.alias || key)} = ` +
        (typeof value === 'number' ? value : quoteString(value));
      out += ',\n\n';
    }
    codeBlock.typeDef = out + '\b}';
    return;
  }

  codeBlock.typeDef =
    '(' +
    Object.keys(dataType.attributes)
      .map(key => {
        const value = enumValue(dataType, key);
        return typeof value === 'number' ? String(value) : quoteString(value);
      })
      .join(' | ') +
    ')';
}

/**
 * Generates code for a mapped type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The mapped data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 */
export async function _generateMappedTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: MappedType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  let out = intent === 'root' ? `type ${dataType.name} = ` : '';

  const base = await this.generateDataType(
    dataType.base,
    'typeDef',
    currentFile,
  );
  const typeDef = base.kind === 'embedded' ? base.code : base.typeName;
  const pick = dataType.pick?.length ? dataType.pick : undefined;
  const omit = !pick && dataType.omit?.length ? dataType.omit : undefined;
  const partial =
    dataType.partial === true ||
    (Array.isArray(dataType.partial) && dataType.partial.length > 0)
      ? dataType.partial
      : undefined;
  const required =
    dataType.required === true ||
    (Array.isArray(dataType.required) && dataType.required.length > 0)
      ? dataType.required
      : undefined;
  if (!(pick || omit || partial || required)) {
    codeBlock.typeDef = typeDef;
    return;
  }

  if (partial === true) out += 'Partial<';
  else if (partial) {
    out += 'PartialSome<';
    currentFile.addImport('ts-gems', ['PartialSome'], true);
  }
  if (required === true) out += 'Required<';
  else if (required) {
    out += 'RequiredSome<';
    currentFile.addImport('ts-gems', ['RequiredSome'], true);
  }
  if (pick) out += 'Pick<';
  else if (omit) out += 'Omit<';
  out += typeDef;
  if (omit || pick) {
    out +=
      ', ' +
      (omit || pick)!
        .filter(x => !!x)
        .map(x => `'${x}'`)
        .join(' | ') +
      '>';
  }
  // `required` is inside `partial`, so it closes first
  if (required) {
    if (Array.isArray(required)) {
      out +=
        ', ' +
        required
          .filter(x => !!x)
          .map(x => `'${x}'`)
          .join(' | ');
    }
    out += '>';
  }
  if (partial) {
    if (Array.isArray(partial)) {
      out +=
        ', ' +
        partial
          .filter(x => !!x)
          .map(x => `'${x}'`)
          .join(' | ');
    }
    out += '>';
  }
  codeBlock.typeDef = out;
}

/**
 * Generates code for a mixin type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The mixin data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 */
export async function _generateMixinTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: MixinType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  const outArray: string[] = [];
  for (const t of dataType.types) {
    const x = await this.generateDataType(t, 'typeDef', currentFile);
    if (x.kind === 'embedded') {
      outArray.push(
        x.code.includes('|') || x.code.includes('&')
          ? '(' + x.code + ')'
          : x.code,
      );
    } else outArray.push(x.typeName);
  }
  if (intent === 'root') {
    codeBlock.typeDef = `type ${dataType.name} = ${outArray.join(' & ')}`;
  } else if (intent === 'extends') {
    codeBlock.typeDef = outArray.join(', ');
  } else codeBlock.typeDef = outArray.join(' & ');
}

/**
 * Generates code for a simple type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The simple data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 */
export async function _generateSimpleTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: SimpleType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  let out = intent === 'root' ? `type ${dataType.name} = ` : '';
  // The client sends and receives JSON, so the JSON mapping comes first: a `filter` is a string
  // there, though the server decodes it to an object
  const nameMapping =
    dataType.nameMappings.json || dataType.nameMappings.js || 'any';
  out += nameMapping === 'Date' ? 'string' : nameMapping;
  codeBlock.typeDef = intent === 'root' ? out + ';' : out;
}

/**
 * Generates code for a union type.
 *
 * @param currentFile - The current file being generated.
 * @param dataType - The union data type.
 * @param codeBlock - The code block to add the generated code to.
 * @param intent - The generation intent.
 * @throws {@link TypeError} If union type is attempted to be extended.
 */
export async function _generateUnionTypeCode(
  this: TsGenerator,
  currentFile: TsFile,
  dataType: UnionType,
  codeBlock: CodeBlock,
  intent?: Intent,
): Promise<void> {
  if (intent === 'extends')
    throw new TypeError('Union types can not be extended');
  const outArray: string[] = [];
  for (const t of dataType.types) {
    const x = await this.generateDataType(t, 'typeDef', currentFile);
    if (x.kind === 'embedded') {
      outArray.push(
        x.code.includes('|') || x.code.includes('&')
          ? '(' + x.code + ')'
          : x.code,
      );
    } else outArray.push(x.typeName);
  }
  if (intent === 'root')
    codeBlock.typeDef = `type ${dataType.name} = ${outArray.join(' | ')}`;
  else codeBlock.typeDef = outArray.join(' | ');
}

/**
 * Builds the comment of a field.
 *
 * @param field - The field.
 */
function generateFieldDoc(field: ApiField): string {
  const tsDoc = new TsDoc().text(field.description);
  if (field.type instanceof SimpleType)
    addConstraints(tsDoc, field.type.properties);
  if (field.exclusive) {
    tsDoc.raw(
      'Exclusive: returned only when the projection asks for it by name.',
    );
  }
  if (field.writeonly) {
    tsDoc.raw('Write-only: accepted in requests, never returned.');
  }
  addExamples(tsDoc, field.examples);
  if (field.default !== undefined)
    tsDoc.tag('@defaultValue', codeSpan(field.default));
  if (field.deprecated) {
    tsDoc.tag(
      '@deprecated',
      typeof field.deprecated === 'string'
        ? escapeTsDocText(field.deprecated)
        : 'This field may be removed in a later version.',
    );
  }
  if (field.readonly) tsDoc.tag('@readonly');
  return tsDoc.toString();
}

/**
 * Adds the constraints of a simple type (its `properties`, such as `pattern` or `maxLength`)
 * as a list.
 *
 * @param tsDoc - The comment to add to.
 * @param properties - The properties of the simple type.
 */
function addConstraints(tsDoc: TsDoc, properties?: Record<string, any>) {
  if (!properties) return;
  const lines = Object.entries(properties)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `- ${k}: ${codeSpan(v)}`);
  if (lines.length) tsDoc.raw('Constraints:', ...lines);
}

/**
 * Adds `@example` blocks.
 *
 * @param tsDoc - The comment to add to.
 * @param examples - An array of values or of `{ description, value }` objects, or an object
 *   that maps names to either.
 */
function addExamples(tsDoc: TsDoc, examples?: any) {
  if (!examples) return;
  const items: any[] = Array.isArray(examples)
    ? examples
    : Object.values(examples);
  for (const item of items) {
    const isInfo =
      item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      'value' in item;
    const value = isInfo ? item.value : item;
    const description = isInfo ? item.description : undefined;
    tsDoc.tag(
      '@example',
      (description ? escapeTsDocText(description) + '\n' : '') +
        codeSpan(value),
    );
  }
}

/**
 * Writes a string as a single-quoted TypeScript string literal.
 *
 * @param s - The string.
 */
export function quoteString(s: string): string {
  return "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

/**
 * Writes a property name, quoted when it is not a valid identifier.
 *
 * @param name - The property name.
 */
export function propertyName(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : quoteString(name);
}

/**
 * The value of an enum entry: a number when the schema marks it `type: 'number'`, otherwise the
 * key. A schema from a server older than this mark gives every value as a string.
 *
 * @param dataType - The enum type.
 * @param key - The key of the entry in `attributes`.
 */
function enumValue(dataType: EnumType, key: string): string | number {
  return dataType.attributes[key]?.type === 'number' ? Number(key) : key;
}

/**
 * Writes the name of an enum member. A name that is not an identifier is quoted, and a name that
 * is a number, which TypeScript does not allow, gets a `_` in front.
 *
 * @param name - The member name.
 */
function enumMemberName(name: string): string {
  if (/^-?\d/.test(name)) return '_' + name.replace(/\W/g, '_');
  return propertyName(name);
}
