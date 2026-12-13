import { ApiDocument, SimpleType } from '@opra/common';
import { expect } from 'expect';
import { TestHttpApiDocument } from '../../_support/test-http-api/index.js';

describe('common:SimpleType', () => {
  let doc: ApiDocument;

  before(async () => {
    doc = await TestHttpApiDocument.create();
  });

  it('Should exportSchema() return schema', async () => {
    const dt = doc.node.getSimpleType('string');
    expect(dt).toBeDefined();
    const x = dt!.toJSON();
    expect(x).toBeDefined();
    expect(x).toStrictEqual({
      kind: 'SimpleType',
      description: 'A sequence of characters',
      nameMappings: {
        js: 'string',
        json: 'string',
      },
      examples: [{ value: ' ' }],
      attributes: {
        maxLength: {
          format: 'number',
          description: 'Maximum number of characters',
        },
        minLength: {
          format: 'number',
          description: 'Minimum number of characters',
        },
        pattern: {
          format: 'string',
          description: 'Regex pattern to be used for validation',
        },
        patternName: {
          description: 'Name of the pattern',
          format: 'string',
        },
      },
    });
  });

  it('Should generateCodec() find a codec generator more than one base up', async () => {
    const stringType = doc.node.getSimpleType('string');
    // Neither `middle` nor `leaf` has its own generators: they come from `string`
    const middle = new SimpleType(
      doc.node as any,
      {
        kind: 'SimpleType',
        base: stringType,
      } as any,
    );
    const leaf = new SimpleType(
      doc.node as any,
      {
        kind: 'SimpleType',
        base: middle,
      } as any,
    );
    expect(leaf.generateCodec('decode')(123)).toStrictEqual('123');
    expect(leaf.generateCodec('encode')(123)).toStrictEqual('123');
  });
});
