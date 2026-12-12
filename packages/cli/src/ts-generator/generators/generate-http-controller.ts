import path from 'node:path';
import typeIs from '@browsery/type-is';
import {
  ApiField,
  ComplexType,
  DataType,
  EnumType,
  HttpController,
  HttpParameter,
  MimeTypes,
  OperationResult,
  SimpleType,
} from '@opra/common';
import { camelCase, pascalCase } from 'putil-varhelpers';
import { CodeBlock } from '../../code-block.js';
import type { TsFile } from '../ts-file.js';
import type { TsGenerator } from '../ts-generator.js';
import { codeSpan, escapeTsDocText, joinUrl, TsDoc } from '../utils/tsdoc.js';
import { propertyName, quoteString } from './generate-data-type.js';

/**
 * Generates TypeScript code for an HTTP controller.
 *
 * @param controller - The HTTP controller to generate code for.
 * @returns A promise that resolves to the generated TsFile.
 */
export async function generateHttpController(
  this: TsGenerator,
  controller: HttpController,
) {
  let file = this._filesMap.get(controller);
  if (file) return file;

  const className = pascalCase(controller.name) + 'Controller';
  const scope = this.options.scope;

  /** The type of a parameter, `any` when it has none. */
  const typeDefOf = async (
    type: DataType | undefined,
    currentFile: TsFile,
  ): Promise<string> => {
    if (!type) return 'any';
    const xt = await this.generateDataType(type, 'typeDef', currentFile);
    return xt.kind === 'embedded' ? xt.code : xt.typeName;
  };

  /**
   * The type of a field path parameter that names the fields of a complex type, such as
   * `projection`: the field names, with the signs it allows, and any other string for nested
   * paths.
   */
  const projectionTypeOf = async (
    prm: HttpParameter,
  ): Promise<string | undefined> => {
    const type = prm.type as any;
    if (!(type instanceof SimpleType) || !isFieldPathType(type)) return;
    const props: any = type.properties;
    if (!props?.dataType) return;
    let dataType: DataType | undefined;
    try {
      dataType = prm.node.getDataType(props.dataType);
    } catch {
      return;
    }
    if (!(dataType instanceof ComplexType)) return;
    const signs = props.allowSigns ? ['', '+', '-'] : [''];
    const names = [...dataType.fields(scope || '*')].flatMap(f =>
      signs.map(sign => quoteString(sign + f.name)),
    );
    if (!names.length) return;
    return '(' + [...names, '(string & {})'].join(' | ') + ')';
  };

  file = this.addFile(path.join(this._apiPath, className + '.ts'));
  file.addImport('@opra/client', [
    'HttpRequestObservable',
    'kClient',
    'OpraHttpClient',
  ]);
  file.addImport(path.relative(file.dirname, '/http-controller-node.ts'), [
    'HttpControllerNode',
  ]);

  const classBlock = (file.code[className] = new CodeBlock());

  classBlock.doc = new TsDoc()
    .text(controller.description)
    .tag('@see', codeSpan(joinUrl(this.serviceUrl, controller.getFullUrl())))
    .toString()
    .replace(/\n$/, '');
  classBlock.head = `\nexport class ${className} extends HttpControllerNode {\n\t`;
  classBlock.properties = '';

  const classConstBlock = (classBlock.classConstBlock = new CodeBlock());
  classConstBlock.head = `\n/**
 * @param client - OpraHttpClient instance to operate
 */
constructor(client: OpraHttpClient) {`;
  classConstBlock.body = `\n\tsuper(client);`;
  classConstBlock.tail = `\b\n}\n`;

  if (controller.controllers.size) {
    for (const child of controller.controllers.values()) {
      const generator = this.extend();
      generator._apiPath = path.join(this._apiPath, className);
      const f = await generator.generateHttpController(child);
      const childClassName = pascalCase(child.name) + 'Controller';
      file.addImport(f.filename, [childClassName]);
      const property =
        '$' +
        child.name.charAt(0).toLowerCase() +
        camelCase(child.name.substring(1));
      classBlock.properties += `\nreadonly ${property}: ${childClassName};`;
      classConstBlock.body += `\nthis.${property} = new ${childClassName}(client);`;
    }
  }

  /* Process operations */
  const mergedControllerParams = [...controller.parameters];
  let _base: HttpController | undefined = controller;
  while (_base.owner instanceof HttpController) {
    _base = _base.owner;
    mergedControllerParams.unshift(..._base.parameters);
  }

  for (const operation of controller.operations.values()) {
    const mergedParams = [...mergedControllerParams, ...operation.parameters];

    const operationBlock = (classBlock['operation_' + operation.name] =
      new CodeBlock());

    // Placeholder, so the comment is written before the method
    operationBlock.doc = '';
    const opDoc = new TsDoc();
    if (operation.title) opDoc.text(operation.title);
    if (operation.description) opDoc.text(operation.description);
    if (opDoc.isEmpty) {
      opDoc.raw(
        `Sends a ${codeSpan(operation.method + ' ' + operation.getFullUrl())} request.`,
      );
    }
    const regExpParamLines: string[] = [];
    for (const prm of operation.parameters) {
      if (!(prm.name instanceof RegExp)) continue;
      regExpParamLines.push(
        `- names matching ${codeSpan(prm.name)} (${prm.location})` +
          (prm.description ? ': ' + escapeTsDocText(prm.description) : ''),
      );
    }

    operationBlock.head = `${operation.name}(`;

    /* Process operation parameters */
    const pathParams: HttpParameter[] = [];
    const queryParams: HttpParameter[] = [];
    const headerParams: HttpParameter[] = [];
    if (mergedParams.length) {
      const pathParamsMap: Record<string, HttpParameter> = {};
      const queryParamsMap: Record<string, HttpParameter> = {};
      const headerParamsMap: Record<string, HttpParameter> = {};
      for (const prm of mergedParams) {
        if (typeof prm.name !== 'string') continue;
        if (prm.location === 'path') pathParamsMap[prm.name] = prm;
        if (prm.location === 'query') queryParamsMap[prm.name] = prm;
        if (prm.location === 'header') headerParamsMap[prm.name] = prm;
      }
      pathParams.push(...Object.values(pathParamsMap));
      queryParams.push(...Object.values(queryParamsMap));
      headerParams.push(...Object.values(headerParamsMap));
    }

    /* The arguments of the method: path parameters, $body, $params, $headers */
    const args: { name: string; code: string; optional: boolean }[] = [];
    const pathArgNames: Record<string, string> = {};

    for (const prm of pathParams) {
      const argName = identifierFor(prm.name as string);
      pathArgNames[prm.name as string] = argName;
      let typeDef = await typeDefOf(prm.type, file);
      if (prm.isArray) typeDef += '[]';
      args.push({ name: argName, code: typeDef, optional: false });
      opDoc.tag(
        '@param',
        `${argName} - ` +
          (prm.description
            ? escapeTsDocText(prm.description)
            : `The ${codeSpan(prm.name)} path parameter.`),
      );
    }

    /* Request body */
    let hasBody = false;
    if (operation.requestBody?.content.length) {
      const requestBody = operation.requestBody;
      const bodyDescription =
        requestBody.description ||
        requestBody.content.find(c => c.description)?.description;
      opDoc.tag(
        '@param',
        '$body - ' +
          (bodyDescription
            ? escapeTsDocText(bodyDescription)
            : 'The request body.'),
      );
      let typeArr: string[] = [];
      for (const content of requestBody.content) {
        if (content.type) {
          const xt = await this.generateDataType(content.type, 'typeDef', file);
          let typeDef = xt.kind === 'embedded' ? xt.code : xt.typeName;
          if (typeDef === 'any') {
            typeArr = [];
            break;
          }
          if (xt.kind !== 'internal' && isStructured(content.type)) {
            /* Readonly fields are not accepted in a request, and a partial body (PATCH) may
             * send null to clear a field */
            const dtoType = requestBody.partial ? 'PatchDTO' : 'DTO';
            file.addImport('ts-gems', [dtoType], true);
            typeDef = `${dtoType}<${typeDef}>`;
            const readonlyFields = topLevelFieldNames(
              content.type,
              f => !!f.readonly,
              this.options.scope,
            );
            if (readonlyFields.length)
              typeDef = `Omit<${typeDef}, ${readonlyFields.map(quoteString).join(' | ')}>`;
          }
          if (typeDef && content.isArray) typeDef += '[]';
          typeDef = typeDef || 'undefined';
          if (!typeArr.includes(typeDef)) typeArr.push(typeDef);
          continue;
        } else if (
          content.contentType &&
          typeIs.is(String(content.contentType), ['multipart/*'])
        ) {
          if (!typeArr.includes('FormData')) typeArr.push('FormData');
          continue;
        }
        typeArr = [];
        break;
      }
      args.push({
        name: '$body',
        code: typeArr.join(' | ') || 'any',
        optional: !requestBody.required,
      });
      hasBody = true;
    }

    /* Query parameters */
    const joinParams: { name: string; separator: string }[] = [];
    if (queryParams.length) {
      opDoc.tag(
        '@param',
        '$params - Query parameters.' +
          (regExpParamLines.length
            ? '\nAlso accepts:\n' + regExpParamLines.join('\n')
            : ''),
      );
      let code = '{\n\t';
      let hasAdditionalFields = false;
      for (const prm of queryParams) {
        if (typeof prm.name !== 'string') {
          hasAdditionalFields = true;
          continue;
        }
        if (prm.isArray && prm.arraySeparator && prm.arraySeparator !== ',')
          joinParams.push({ name: prm.name, separator: prm.arraySeparator });
        code += generateParameterDoc(prm);
        code += `${propertyName(prm.name)}${prm.required ? '' : '?'}: `;
        let typeDef =
          (await projectionTypeOf(prm)) || (await typeDefOf(prm.type, file));
        if (prm.isArray) typeDef = arrayOf(typeDef);
        code += `${typeDef};\n`;
      }
      if (hasAdditionalFields) code += '[index: string]: any;\n';
      code += '\b}\b';
      args.push({
        name: '$params',
        code,
        optional: !queryParams.find(p => p.required),
      });
    }

    /* Header parameters */
    if (headerParams.length) {
      opDoc.tag('@param', '$headers - Request headers.');
      let code = '{\n\t';
      for (const prm of headerParams) {
        code += generateParameterDoc(prm);
        code += `${propertyName(prm.name as string)}${prm.required ? '' : '?'}: `;
        let typeDef = await typeDefOf(prm.type, file);
        if (prm.isArray) typeDef = arrayOf(typeDef);
        code += `${typeDef};\n`;
      }
      code += '\b}\b';
      args.push({
        name: '$headers',
        code,
        optional: !headerParams.find(p => p.required),
      });
    }

    /* An optional argument followed by a required one can not use `?`, so it takes `undefined` */
    operationBlock.head += args
      .map((arg, i) => {
        const laterRequired = args.slice(i + 1).some(a => !a.optional);
        const sep = arg.code.startsWith('{') ? '\n\t' : '';
        if (!arg.optional) return `${sep}${arg.name}: ${arg.code}`;
        return laterRequired
          ? `${sep}${arg.name}: ${arg.code} | undefined`
          : `${sep}${arg.name}?: ${arg.code}`;
      })
      .join(', ');

    /* Return type */
    const returnTypes: string[] = [];
    const returnLines: string[] = [];
    for (const resp of operation.responses) {
      if (!resp.statusCode.find(r => r.intersects(200, 299))) continue;
      if (resp.description) {
        returnLines.push(
          `- ${resp.statusCode.map(r => codeSpan(String(r))).join(', ')}: ` +
            escapeTsDocText(resp.description),
        );
      }
      let typeDef = '';
      const isOperationResult =
        resp.type instanceof ComplexType &&
        (resp.type.ctor === OperationResult ||
          resp.type.base?.ctor === OperationResult);
      if (resp.type) {
        const xt = await this.generateDataType(resp.type, 'typeDef', file);
        typeDef = xt.kind === 'embedded' ? xt.code : xt.typeName;
        if (
          !isOperationResult &&
          xt.kind !== 'internal' &&
          isStructured(resp.type)
        ) {
          const isArray = typeDef.endsWith('[]');
          if (isArray) typeDef = typeDef.substring(0, typeDef.length - 2);
          const dtoType = resp.partial ? 'PartialDTO' : 'DTO';
          file.addImport('ts-gems', [dtoType], true);
          typeDef = `${dtoType}<${typeDef}>`;
          /* Write-only fields are never returned */
          const writeonlyFields = topLevelFieldNames(
            resp.type,
            f => !!f.writeonly,
            this.options.scope,
          );
          if (writeonlyFields.length)
            typeDef = `Omit<${typeDef}, ${writeonlyFields.map(quoteString).join(' | ')}>`;
          if (isArray) typeDef += '[]';
        }
      } else if (resp.contentType) {
        /* No data type: the client returns the body as its content type parses */
        typeDef = bodyTypeOfContentType(String(resp.contentType));
      }
      if (typeDef && resp.isArray) typeDef = arrayOf(typeDef);
      if (
        resp.contentType &&
        typeIs.is(String(resp.contentType), [MimeTypes.opra_response_json]) &&
        !isOperationResult
      ) {
        file.addImport('@opra/common', ['OperationResult'], true);
        typeDef = typeDef ? `OperationResult<${typeDef}>` : 'OperationResult';
      }
      typeDef = typeDef || 'undefined';
      if (!returnTypes.includes(typeDef)) returnTypes.push(typeDef);
    }

    operationBlock.head += `\n): HttpRequestObservable<${returnTypes.join(' | ') || 'any'}>{`;

    opDoc.tag(
      '@returns',
      'An observable that sends the request when subscribed.' +
        (returnLines.length ? '\n' + returnLines.join('\n') : ''),
    );
    opDoc.tag(
      '@see',
      codeSpan(
        operation.method +
          ' ' +
          joinUrl(this.serviceUrl, operation.getFullUrl()),
      ),
    );
    operationBlock.doc = '\n' + opDoc.toString();

    operationBlock.body = `\n\t`;
    operationBlock.body +=
      `const url = this._prepareUrl(${quoteString(operation.getFullUrl())}, {` +
      pathParams
        .map(p => {
          const argName = pathArgNames[p.name as string];
          return argName === p.name
            ? argName
            : `${propertyName(p.name as string)}: ${argName}`;
        })
        .join(', ') +
      '});';
    let paramsArg = 'this._compact($params)';
    if (joinParams.length) {
      paramsArg = 'this._compact($params && { ...$params';
      for (const jp of joinParams) {
        const key = quoteString(jp.name);
        paramsArg += `, [${key}]: this._joinArray($params[${key}], ${quoteString(jp.separator)})`;
      }
      paramsArg += ' })';
    }
    operationBlock.body +=
      `\nreturn this[kClient].request(url, { method: '${operation.method}'` +
      (hasBody ? ', body: $body' : '') +
      (queryParams.length ? `, params: ${paramsArg} as any` : '') +
      (headerParams.length ? ', headers: this._compact($headers) as any' : '') +
      '});';

    operationBlock.tail = `\b\n};\n`;
  }

  classBlock.tail = `\b}`;

  return file;
}

/**
 * Builds the comment of a query or header parameter, written above its property.
 *
 * @param prm - The parameter.
 */
function generateParameterDoc(prm: HttpParameter): string {
  const tsDoc = new TsDoc().text(prm.description);
  const rules = (prm.type as any)?.properties?.rules;
  if (rules) {
    const entries: [string, any][] =
      typeof rules.toJSON === 'function'
        ? Object.entries(rules.toJSON())
        : Object.entries(rules);
    if (entries.length) {
      tsDoc.raw(
        'Filterable fields:',
        ...entries.map(
          ([name, rule]) =>
            `- ${codeSpan(name)}` +
            (rule?.operators?.length
              ? ': ' + rule.operators.map((o: string) => codeSpan(o)).join(' ')
              : '') +
            (rule?.notes || rule?.description
              ? ' - ' + escapeTsDocText(rule.notes || rule.description)
              : ''),
        ),
      );
    }
  }
  if (prm.default !== undefined)
    tsDoc.tag('@defaultValue', codeSpan(prm.default));
  if (prm.deprecated) {
    tsDoc.tag(
      '@deprecated',
      typeof prm.deprecated === 'string'
        ? escapeTsDocText(prm.deprecated)
        : 'This parameter may be removed in a later version.',
    );
  }
  return tsDoc.toString();
}

/**
 * Turns a parameter name into a valid argument name.
 *
 * @param name - The parameter name.
 */
function identifierFor(name: string): string {
  let s = name.replace(/[^\w$]+(.)?/g, (_, c?: string) =>
    c ? c.toUpperCase() : '',
  );
  if (!/^[A-Za-z_$]/.test(s)) s = '_' + s;
  return s;
}

/**
 * Writes an array of a type, adding parentheses around a union.
 *
 * @param typeDef - The item type.
 */
function arrayOf(typeDef: string): string {
  return /^[\w$.<>, ]+$/.test(typeDef) || /^\(.*\)$/.test(typeDef)
    ? typeDef + '[]'
    : '(' + typeDef + ')[]';
}

/**
 * The type the client gives a body of the content type, when the response declares no data type:
 * JSON as `any`, text as `string`, multipart as `FormData`, anything else as `ArrayBuffer`.
 *
 * @param contentType - The content type.
 */
function bodyTypeOfContentType(contentType: string): string {
  if (typeIs.is(contentType, ['json', 'application/*+json'])) return 'any';
  if (typeIs.is(contentType, ['text'])) return 'string';
  if (typeIs.is(contentType, ['multipart/form-data'])) return 'FormData';
  return 'ArrayBuffer';
}

/**
 * Names of the fields of a complex type that pass `test`, its own and inherited ones.
 *
 * @param dataType - The type. Other kinds give no names.
 * @param test - The test.
 * @param scope - The scope the fields are read in.
 */
function topLevelFieldNames(
  dataType: DataType | undefined,
  test: (f: ApiField) => boolean,
  scope?: string,
): string[] {
  // Complex, mapped and mixin types all have fields()
  if (typeof (dataType as any)?.fields !== 'function') return [];
  return [...(dataType as ComplexType).fields(scope || '*')]
    .map(f => f.forScope(scope))
    .filter(test)
    .map(f => f.name);
}

/**
 * Whether a simple type is the built-in `fieldpath` type or extends it.
 *
 * @param type - The type.
 */
function isFieldPathType(type: SimpleType): boolean {
  for (let t: SimpleType | undefined = type; t; t = t.base) {
    if (t.name === 'fieldpath') return true;
  }
  return false;
}

/**
 * Whether a type is an object type that `DTO` applies to, not a simple or enum type.
 *
 * @param type - The type.
 */
function isStructured(type: DataType): boolean {
  return !(type instanceof SimpleType || type instanceof EnumType);
}
