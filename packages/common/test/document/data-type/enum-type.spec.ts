import 'reflect-metadata';
import {
  ApiDocument,
  ApiDocumentFactory,
  EnumType,
  OpraSchema,
} from '@opra/common';
import { expect } from 'expect';
import { TestHttpApiDocument } from '../../_support/test-http-api/index.js';

enum Color {
  black = 'black',
  white = 'white',
  gray = 'gray',
}

EnumType(Color, {
  name: 'Color',
  description: 'A color',
  meanings: {
    black: 'Black color',
    white: 'White color',
    gray: 'Gray color',
  },
});

const Size = ['S', 'M', 'L'] as const;

EnumType(Size, {
  name: 'Size',
  description: 'A size',
  meanings: {
    S: 'Small',
    M: 'Medium',
    L: 'Large',
  },
});

enum ExtendedColor {
  red = 'red',
  blue = 'blue',
}

EnumType(ExtendedColor, {
  name: 'ExtendedColor',
  base: Color,
  description: 'An extended color',
  meanings: {
    red: 'Red color',
    blue: 'Blue color',
  },
});

describe('common:EnumType', () => {
  let doc: ApiDocument;

  before(async () => {
    const baseDoc = await TestHttpApiDocument.create();
    doc = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      references: {
        base: baseDoc,
      },
      types: [Color, Size, ExtendedColor],
    });
  });

  it('Should getEnumType(name) return EnumType instance', async () => {
    const dt = doc.node.getEnumType('Color');
    expect(dt).toBeDefined();
    expect(dt).toBeInstanceOf(EnumType);
    expect(dt.kind).toStrictEqual(OpraSchema.EnumType.Kind);
    expect(dt.name).toStrictEqual('Color');
  });

  it('Should getEnumType(ctor) return EnumType instance', async () => {
    const dt = doc.node.getEnumType(Color);
    expect(dt).toBeDefined();
    expect(dt.name).toStrictEqual('Color');
  });

  it('Should create EnumType from a TS enum (object) with meanings', async () => {
    const dt = doc.node.getEnumType('Color');
    expect(dt.description).toStrictEqual('A color');
    expect(dt.attributes).toStrictEqual({
      black: { alias: 'black', description: 'Black color' },
      white: { alias: 'white', description: 'White color' },
      gray: { alias: 'gray', description: 'Gray color' },
    });
  });

  it('Should create EnumType from an array with meanings', async () => {
    const dt = doc.node.getEnumType('Size');
    expect(dt.description).toStrictEqual('A size');
    expect(dt.attributes).toStrictEqual({
      S: { description: 'Small' },
      M: { description: 'Medium' },
      L: { description: 'Large' },
    });
  });

  it('Should extend EnumType via base', async () => {
    const dt = doc.node.getEnumType('ExtendedColor');
    expect(dt.base).toBeInstanceOf(EnumType);
    expect(dt.base!.name).toStrictEqual('Color');
    expect(dt.ownAttributes).toStrictEqual({
      red: { alias: 'red', description: 'Red color' },
      blue: { alias: 'blue', description: 'Blue color' },
    });
    expect(dt.attributes).toStrictEqual({
      black: { alias: 'black', description: 'Black color' },
      white: { alias: 'white', description: 'White color' },
      gray: { alias: 'gray', description: 'Gray color' },
      red: { alias: 'red', description: 'Red color' },
      blue: { alias: 'blue', description: 'Blue color' },
    });
  });

  it('Should extendsFrom() return true for itself', async () => {
    const dt = doc.node.getEnumType('Color');
    expect(dt.extendsFrom('Color')).toBe(true);
  });

  it('Should extendsFrom() return true for its base type', async () => {
    const dt = doc.node.getEnumType('ExtendedColor');
    expect(dt.extendsFrom('Color')).toBe(true);
    expect(dt.extendsFrom(Color)).toBe(true);
  });

  it('Should extendsFrom() return false for an unrelated type', async () => {
    const dt = doc.node.getEnumType('Color');
    expect(dt.extendsFrom('Size')).toBe(false);
  });

  it('Should generateCodec() return a validator accepting own values', async () => {
    const dt = doc.node.getEnumType('Color');
    const decode = dt.generateCodec();
    expect(decode('black')).toStrictEqual('black');
  });

  it('Should generateCodec() throw for a value outside the enum', async () => {
    const dt = doc.node.getEnumType('Color');
    const decode = dt.generateCodec();
    expect(() => decode('purple')).toThrow('must be one of enumeration member');
  });

  it('Should generateCodec() accept values inherited from base type', async () => {
    const dt = doc.node.getEnumType('ExtendedColor');
    const decode = dt.generateCodec();
    expect(decode('black')).toStrictEqual('black');
    expect(decode('red')).toStrictEqual('red');
  });

  it('Should toJSON() return schema for a root EnumType', async () => {
    const dt = doc.node.getEnumType('Color');
    const x = dt.toJSON();
    expect(x).toStrictEqual({
      kind: 'EnumType',
      description: 'A color',
      attributes: {
        black: { alias: 'black', description: 'Black color' },
        white: { alias: 'white', description: 'White color' },
        gray: { alias: 'gray', description: 'Gray color' },
      },
    });
  });

  it('Should toJSON() return schema with base reference and own attributes only', async () => {
    const dt = doc.node.getEnumType('ExtendedColor');
    const x = dt.toJSON();
    expect(x).toStrictEqual({
      kind: 'EnumType',
      description: 'An extended color',
      base: 'Color',
      attributes: {
        red: { alias: 'red', description: 'Red color' },
        blue: { alias: 'blue', description: 'Blue color' },
      },
    });
  });

  it('Should resolve the shared "Gender" EnumType from a referenced document', async () => {
    const dt = doc.node.getEnumType('Gender');
    expect(dt).toBeDefined();
    expect(dt.kind).toStrictEqual(OpraSchema.EnumType.Kind);
    expect(dt.name).toStrictEqual('Gender');
    expect(dt.attributes.M).toStrictEqual({
      alias: 'MALE',
      description: 'Male',
    });
  });

  describe('numeric values', () => {
    enum Level {
      LOW = 1,
      HIGH = 2,
    }
    enum Codes {
      ONE = '1',
      TWO = '2',
    }
    enum Mixed {
      ONE = 1,
      TWO = 'two',
    }
    const Numbers = [10, 20];

    let numericDoc: ApiDocument;

    before(async () => {
      EnumType(Level, { name: 'Level' });
      EnumType(Codes, { name: 'Codes' });
      EnumType(Mixed, { name: 'Mixed' });
      // A new enum object that also takes the values of its base
      const MoreLevels = EnumType({ TOP: 3 }, Level, { name: 'MoreLevels' });
      EnumType(Numbers, { name: 'Numbers' });
      const built = await ApiDocumentFactory.createDocument({
        spec: OpraSchema.SpecVersion,
        types: [Level, Codes, Mixed, MoreLevels, Numbers],
      });
      // Through the schema, as a client reads it: no enum object is left
      numericDoc = await ApiDocumentFactory.createDocument(
        JSON.parse(JSON.stringify(built.export())),
      );
    });

    it('Should mark number values in the schema and keep the mark through it', () => {
      expect(
        numericDoc.node.getEnumType('Level').toJSON().attributes,
      ).toStrictEqual({
        1: { alias: 'LOW', type: 'number' },
        2: { alias: 'HIGH', type: 'number' },
      });
      expect(
        numericDoc.node.getEnumType('Codes').toJSON().attributes,
      ).toStrictEqual({
        1: { alias: 'ONE' },
        2: { alias: 'TWO' },
      });
    });

    it('Should return the values with their types', () => {
      expect(numericDoc.node.getEnumType('Level').getValues()).toStrictEqual([
        1, 2,
      ]);
      expect(numericDoc.node.getEnumType('Codes').getValues()).toStrictEqual([
        '1',
        '2',
      ]);
      expect(numericDoc.node.getEnumType('Mixed').getValues()).toStrictEqual([
        1,
        'two',
      ]);
      expect(
        numericDoc.node.getEnumType('MoreLevels').getValues(),
      ).toStrictEqual([1, 2, 3]);
    });

    it('Should accept every value of an array of numbers', () => {
      const dt = numericDoc.node.getEnumType('Numbers');
      expect(dt.getValues()).toStrictEqual([10, 20]);
      expect(dt.generateCodec()(20)).toStrictEqual(20);
    });

    it('Should decode a number given as a string to the number', () => {
      const decode = numericDoc.node.getEnumType('Level').generateCodec();
      expect(decode('2')).toStrictEqual(2);
      expect(decode(2)).toStrictEqual(2);
      expect(() => decode('5')).toThrow();
      const decodeCodes = numericDoc.node.getEnumType('Codes').generateCodec();
      expect(decodeCodes('1')).toStrictEqual('1');
    });
  });
});
