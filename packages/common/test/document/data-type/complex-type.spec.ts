import {
  ApiDocument,
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  OpraSchema,
  parseFieldsProjection,
} from '@opra/common';
import { expect } from 'expect';
import { vg } from 'valgen';
import type { Field } from '../../../src/schema/data-type/field.interface.js';
import { TestHttpApiDocument } from '../../_support/test-http-api/index.js';

describe('common:ComplexType', () => {
  let doc: ApiDocument;

  before(async () => {
    doc = await TestHttpApiDocument.create();
  });

  it('Should findField(name) return field instance', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    const f = dt!.findField('countryCode');
    expect(f).toBeDefined();
    expect(f!.name).toStrictEqual('countryCode');
  });

  it('Should findField(name) do case-insensitive search', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    const f = dt!.findField('countrycode');
    expect(f).toBeDefined();
    expect(f!.name).toStrictEqual('countryCode');
  });

  it('Should findField(name, scope) return field instance', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    const f = dt!.findField('dbField', 'db');
    expect(f).toBeDefined();
    expect(f!.name).toStrictEqual('dbField');
  });

  it('Should findField(name, scope) not return out of scope field instance', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    const f = dt!.findField('dbField', 'api');
    expect(f).not.toBeDefined();
  });

  it('Should findField(name, scope) return override field instance', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    let f = dt!.getField('createdAt');
    expect(f.readonly).toEqual(true);
    f = dt!.getField('createdAt', 'db');
    expect(f!.readonly).toEqual(false);
  });

  it('Should findField(path) return nested fields', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    const f = dt!.findField('country.phonecode');
    expect(f).toBeDefined();
    expect(f!.owner!.name).toStrictEqual('Country');
    expect(f!.name).toStrictEqual('phoneCode');
  });

  it('Should findField(path) return "undefined" if field not found', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    expect(dt!.findField('nofield')).not.toBeDefined();
  });

  it('Should getField(path) throw if field not found', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    expect(() => dt!.getField('nofield')).toThrow('does not exist');
  });

  it('Should getField(path) throw if given path is not valid', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    expect(() => dt!.getField('givenName.code')).toThrow('field is not');
  });

  it('Should getField(name, scope) return field instance', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    const f = dt!.getField('dbField', 'db');
    expect(f).toBeDefined();
    expect(f!.name).toStrictEqual('dbField');
  });

  it('Should normalizeFieldPath() return normalized field name array', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    let x: any = dt!.normalizeFieldPath('countrycode');
    expect(x).toBeDefined();
    expect(x).toStrictEqual('countryCode');
    expect(dt).toBeDefined();
    x = dt!.normalizeFieldPath('address.countrycode');
    expect(x).toBeDefined();
    expect(x).toStrictEqual('address.countryCode');
  });

  it('Should parseFieldPath() accept unknown fields when additionalFields is true', async () => {
    const dt = doc.node.getComplexType('customer');
    const original = dt.additionalFields;
    (dt as any).additionalFields = true;
    try {
      const x = dt.parseFieldPath('extra.sub');
      expect(x.map(p => p.fieldName)).toStrictEqual(['extra', 'sub']);
      expect(x[0].additionalField).toStrictEqual(true);
    } finally {
      (dt as any).additionalFields = original;
    }
  });

  it('Should parseFieldPath() give unknown fields the additionalFields type', async () => {
    const dt = doc.node.getComplexType('customer');
    const addressType = doc.node.getComplexType('address');
    const original = dt.additionalFields;
    (dt as any).additionalFields = addressType;
    try {
      const x = dt.parseFieldPath('extra.countrycode');
      expect(x[0].additionalField).toStrictEqual(true);
      expect(x[0].dataType).toBe(addressType);
      expect(x[1].fieldName).toStrictEqual('countryCode');
    } finally {
      (dt as any).additionalFields = original;
    }
  });

  it('Should parseFieldPath() reject unknown fields otherwise', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(() => dt.parseFieldPath('extra')).toThrow('Unknown field');
  });

  it('Should toJSON() return schema', async () => {
    const dt = doc.node.getComplexType('country');
    expect(dt).toBeDefined();
    const x = dt!.toJSON();
    expect(x).toBeDefined();
    expect(x).toStrictEqual({
      kind: 'ComplexType',
      description: expect.any(String),
      fields: {
        code: {
          type: 'CountryCode',
          description: expect.any(String),
        },
        name: {
          type: 'string',
          description: expect.any(String),
          examples: ['United States', 'Türkiye', 'Germany'],
        },
        phoneCode: {
          type: 'string',
          description: expect.any(String),
          examples: ['+1', '+90', '+49'],
        },
      },
    });
  });

  it('Should toJSON(scope) return schema', async () => {
    const dt = doc.node.getComplexType('customer');
    expect(dt).toBeDefined();
    let x = dt!.toJSON();
    expect(x).toBeDefined();
    expect(x.fields!.dbField).not.toBeDefined();
    x = dt!.toJSON({ scope: 'db' });
    expect(x).toBeDefined();
    expect(x.fields!.dbField).toBeDefined();
  });

  it('Should toJSON(scope) apply a field.Override() for that scope, not just its base metadata', async () => {
    // `createdAt` is declared directly on `Record` (the base type every
    // model in this fixture extends) — `customer.toJSON()`'s own `fields`
    // only lists fields *declared at that level* (inherited ones are
    // referenced via `base` instead, not repeated), so this needs
    // `Record` itself to actually exercise `ComplexType.toJSON()`'s own
    // field loop rather than `getField()`'s already-correct resolution.
    const dt = doc.node.getComplexType('Record');
    expect(dt).toBeDefined();
    // `readonly: true` everywhere, `.Override('db', { readonly: false })`
    // makes it writable specifically in the "db" scope.
    const noScope = dt!.toJSON();
    expect(typeof noScope.fields!.createdAt).toEqual('object');
    expect((noScope.fields!.createdAt as Field).readonly).toStrictEqual(true);
    const dbScope = dt!.toJSON({ scope: 'db' });
    expect((dbScope.fields!.createdAt as Field).readonly).toBeUndefined();
  });

  describe('_generateSchema()', () => {
    it('Should _generate ValGen schema', async () => {
      const dt = doc.node.getComplexType('Customer');
      const x: any = (dt as any)._generateSchema('decode', {});
      expect(x).toBeDefined();
      const o = Object.keys(x).reduce((a, k) => {
        a[k] = x[k].name;
        return a;
      }, {});
      expect(o).toStrictEqual({
        _id: 'optional',
        deleted: 'optional',
        createdAt: 'optional',
        date2: 'optional',
        updatedAt: 'optional',
        givenName: 'optional',
        familyName: 'optional',
        gender: 'optional',
        birthDate: 'optional',
        uid: 'optional',
        active: 'optional',
        countryCode: 'optional',
        rate: 'required',
        address: 'isUndefined',
        notes: 'isUndefined',
        phoneNumbers: 'isUndefined',
        country: 'isUndefined',
        hasBranch: 'optional',
        identityDocument: 'isUndefined',
        tags: 'optional',
        dbField: 'isUndefined',
      });
    });

    it('Should _generate ValGen schema for given scope', async () => {
      const dt = doc.node.getComplexType('Customer');
      const x: any = (dt as any)._generateSchema('decode', { scope: 'db' });
      expect(x).toBeDefined();
      const o = Object.keys(x).reduce((a, k) => {
        a[k] = x[k].name;
        return a;
      }, {});
      expect(o).toStrictEqual({
        _id: 'optional',
        deleted: 'optional',
        createdAt: 'optional',
        updatedAt: 'optional',
        date2: 'optional',
        givenName: 'optional',
        familyName: 'optional',
        gender: 'optional',
        birthDate: 'optional',
        uid: 'optional',
        active: 'optional',
        countryCode: 'optional',
        rate: 'required',
        address: 'isUndefined',
        notes: 'isUndefined',
        phoneNumbers: 'isUndefined',
        country: 'isUndefined',
        tags: 'optional',
        dbField: 'optional',
        hasBranch: 'optional',
        identityDocument: 'isUndefined',
      });
    });

    it('Should ignore exclusive fields by default', async () => {
      const dt = doc.node.getComplexType('Note');
      const x: any = (dt as any)._generateSchema('decode', {});
      expect(x).toBeDefined();
      expect(x.title(1)).toStrictEqual('1');
      expect(x.largeContent(1)).toStrictEqual(undefined);
      expect(x.text(1)).toStrictEqual('1');
      expect(x.rank(1)).toStrictEqual(1);
    });

    it('Should pick fields using projection', async () => {
      const dt = doc.node.getComplexType('Note');
      const x: any = (dt as any)._generateSchema('decode', {
        projection: parseFieldsProjection(['title', 'largecontent']),
      });
      expect(x).toBeDefined();
      expect(x.title(1)).toStrictEqual('1');
      expect(x.largeContent(1)).toStrictEqual('1');
      expect(x.text(1)).toStrictEqual(undefined);
      expect(x.rank(1)).toStrictEqual(undefined);
    });

    it('Should omit fields using projection', async () => {
      const dt = doc.node.getComplexType('Note');
      const x: any = (dt as any)._generateSchema('decode', {
        projection: parseFieldsProjection(['-title']),
      });
      expect(x).toBeDefined();
      expect(x.title(1)).toStrictEqual(undefined);
      expect(x.largeContent(1)).toStrictEqual(undefined);
      expect(x.text(1)).toStrictEqual('1');
      expect(x.rank(1)).toStrictEqual(1);
    });

    it('Should include exclusive fields using projection', async () => {
      const dt = doc.node.getComplexType('Note');
      const x: any = (dt as any)._generateSchema('decode', {
        projection: parseFieldsProjection(['+largecontent']),
      });
      expect(x).toBeDefined();
      expect(x.title(1)).toStrictEqual('1');
      expect(x.largeContent(1)).toStrictEqual('1');
      expect(x.text(1)).toStrictEqual('1');
      expect(x.rank(1)).toStrictEqual(1);
    });

    it('Should apply a field.Override() for the codec scope', async () => {
      // `createdAt` is readonly, `.Override('db', { readonly: false })` makes it writable in "db"
      const dt = doc.node.getComplexType('Customer');
      const value = { createdAt: '2024-01-02T10:00:00Z' };
      const noScope = dt.generateCodec('decode', {
        ignoreReadonlyFields: true,
        partial: true,
      });
      expect(noScope(value).createdAt).toBeUndefined();
      const dbScope = dt.generateCodec('decode', {
        scope: 'db',
        ignoreReadonlyFields: true,
        partial: true,
      });
      expect(dbScope(value).createdAt).toBeDefined();
    });

    it('Should reject additional fields with the message of additionalFields: ["error", message]', async () => {
      const dt = doc.node.getComplexType('Customer');
      const original = dt.additionalFields;
      (dt as any).additionalFields = ['error', 'No extra fields'];
      try {
        const fn = dt.generateCodec('decode', { partial: true });
        expect(() => fn({ unknownField: 1 })).toThrow('No extra fields');
      } finally {
        (dt as any).additionalFields = original;
      }
    });

    it('Should ignoreNullOptionals drop null where the type does not take it', async () => {
      @ComplexType()
      class Inner {
        @ApiField({ type: 'string' })
        declare a?: string;
      }
      @ComplexType()
      class Outer {
        @ApiField({ type: 'string', required: true })
        declare name: string;
        @ApiField({ type: 'integer' })
        declare count?: number;
        @ApiField({ type: 'any' })
        declare extra?: any;
        @ApiField({ type: 'string', default: 'x' })
        declare kind?: string;
        @ApiField({ type: Inner })
        declare inner?: Inner;
        @ApiField({ type: Inner })
        declare other?: Inner;
      }
      const nullsDoc = await ApiDocumentFactory.createDocument({
        spec: OpraSchema.SpecVersion,
        types: [Inner, Outer],
      });
      const dt = nullsDoc.node.getComplexType('Outer');
      const decode = dt.generateCodec('decode', { ignoreNullOptionals: true });
      const input = {
        name: 'n',
        count: null,
        extra: null,
        kind: null,
        inner: { a: null },
        other: { a: null },
      };
      // Twice, since the rule remembers whether its type takes null
      for (let i = 0; i < 2; i++) {
        expect({ ...decode(input) }).toEqual({
          name: 'n',
          extra: null,
          kind: 'x',
          inner: {},
          other: {},
        });
        expect(decode(input)).not.toHaveProperty('count');
        expect(decode(input).inner).not.toHaveProperty('a');
      }
      expect(decode({ name: 'n', inner: null })).not.toHaveProperty('inner');
      expect(() => decode({ name: null })).toThrow();
      expect(() => decode({ name: 'n', count: 'abc' })).toThrow();
      expect(() => dt.generateCodec('decode')(input)).toThrow();
    });

    describe('A type that refers to itself', () => {
      let recursive: ApiDocument;

      @ComplexType()
      class Folder {
        @ApiField({ type: 'string', required: true })
        declare name: string;
        @ApiField({ type: 'string', writeonly: true })
        declare secret?: string;
        @ApiField({ type: 'string', readonly: true })
        declare owner?: string;
        @ApiField({ type: 'integer' })
        declare size?: number;
        @ApiField({ type: () => Folder })
        declare parent?: Folder;
        @ApiField({ type: () => Folder, isArray: true })
        declare children?: Folder[];
      }

      /** Puts the value under `depth` levels of `parent` and `children` */
      const nest = (value: any, depth: number): any =>
        depth
          ? {
              name: 'x',
              ...(depth % 2
                ? { parent: nest(value, depth - 1) }
                : { children: [nest(value, depth - 1)] }),
            }
          : value;

      before(async () => {
        recursive = await ApiDocumentFactory.createDocument({
          spec: OpraSchema.SpecVersion,
          types: [Folder],
        });
      });

      it('Should apply the codec at every depth', () => {
        const dt = recursive.node.getComplexType('Folder');
        const encode = dt.generateCodec('encode', {
          ignoreWriteonlyFields: true,
        });
        const decode = dt.generateCodec('decode', {
          ignoreReadonlyFields: true,
        });
        for (let depth = 0; depth < 8; depth++) {
          const value = nest({ name: 'n', secret: 's', owner: 'o' }, depth);
          expect(JSON.parse(JSON.stringify(encode(value)))).toEqual(
            nest({ name: 'n', owner: 'o' }, depth),
          );
          expect(JSON.parse(JSON.stringify(decode(value)))).toEqual(
            nest({ name: 'n', secret: 's' }, depth),
          );
          expect(() => decode(nest({ name: 'n', size: 'abc' }, depth))).toThrow(
            /integer/,
          );
          expect(() => decode(nest({ size: 1 }, depth))).toThrow(/required/);
        }
      });

      it('Should apply partial: "deep" and allowNullOptionals at every depth', () => {
        const decode = recursive.node
          .getComplexType('Folder')
          .generateCodec('decode', {
            partial: 'deep',
            allowNullOptionals: true,
          });
        const value = nest({ size: null, parent: null }, 6);
        expect(JSON.parse(JSON.stringify(decode(value)))).toEqual(value);
      });

      it('Should call fieldHook for a field at every depth', () => {
        const decode = recursive.node
          .getComplexType('Folder')
          .generateCodec('decode', {
            fieldHook: (field, _, defaultGenerator) => {
              const fn = defaultGenerator();
              return field.name === 'parent'
                ? vg.oneOf([vg.isEqual('root'), fn])
                : fn;
            },
          });
        const value = {
          name: 'a',
          parent: { name: 'b', parent: { name: 'c', parent: 'root' } },
        };
        expect(JSON.parse(JSON.stringify(decode(value)))).toEqual(value);
      });

      it('Should leave out a value that refers back to itself', () => {
        const encode = recursive.node
          .getComplexType('Folder')
          .generateCodec('encode', { ignoreWriteonlyFields: true });
        const a: any = { name: 'a', secret: 's' };
        const b: any = { name: 'b', secret: 's', parent: a };
        a.children = [b];
        const json = JSON.stringify(encode(a));
        expect(json).toContain('"name":"b"');
        expect(json).not.toContain('secret');
        // The same object in two places is not a cycle
        const shared = { name: 's' };
        const twice = {
          name: 't',
          children: [
            { name: 'u', children: [shared, shared] },
            { name: 'v', parent: { name: 'w', parent: shared } },
          ],
        };
        expect(JSON.parse(JSON.stringify(encode(twice)))).toEqual(twice);
      });
    });

    it('Should generate decoder', async () => {
      const dt = doc.node.getComplexType('Customer');
      const fn = dt.generateCodec('decode', {
        projection: ['+address'],
      });
      const x = fn({
        givenName: 'John',
        familyName: 'Doe',
        gender: 'M',
        birthDate: '1980-03-22',
        date2: '1980-03-22 09:21:48',
        uid: '1234567890',
        active: true,
        countryCode: 'US',
        address: {
          street: '123 Main St',
        },
      });
      expect(x).toBeDefined();
      expect(x.givenName).toStrictEqual('John');
      expect(x.birthDate).toStrictEqual(new Date('1980-03-22T00:00:00'));
      expect(x.date2).toStrictEqual('1980-03-22 09:21:48');
      expect(x.rate).toStrictEqual(1);
      expect(x.address).toEqual({ street: '123 Main St' });
    });
  });
});
