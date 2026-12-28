import { faker } from '@faker-js/faker';
import { ResourceNotAvailableError } from '@opra/common';
import { MongoCollectionService, type MongoPatchDTO } from '@opra/mongodb';
import type { Customer } from 'example-customer-mongo';
import { CustomerApplication } from 'example-express-mongo';
import { expect } from 'expect';
import * as sinon from 'sinon';
import { createContext } from '../_support/create-context.js';

const describeOrSkip =
  process.env.SKIP_MONGO_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('mongodb:MongoCollectionService', () => {
  let app: CustomerApplication;
  let service1: MongoCollectionService<Customer>;
  let service2: MongoCollectionService<Customer>;
  const tempRecords: any[] = [];
  const interceptorFn = fn => fn();
  const createResource = _id => ({
    _id,
    uid: faker.string.uuid(),
    active: faker.datatype.boolean(),
    countryCode: faker.location.countryCode(),
    rate: faker.number.int({ max: 100 }),
    givenName: faker.person.firstName(),
    familyName: faker.person.lastName(),
    address: {
      city: faker.location.city(),
    },
  });

  before(async () => {
    app = await CustomerApplication.create();
    service1 = new MongoCollectionService<any>('Customer', {
      db: app.db,
      collectionName: 'MongoCollectionService',
    });
    service2 = new MongoCollectionService<any>('Customer', {
      db: app.db,
      collectionName: 'MongoCollectionService',
    });

    for (let i = 1; i <= 20; i++) {
      const record: any = {
        ...createResource(i),
        rate: i,
      };
      tempRecords.push(record);
    }
    const collection = app.db.collection('MongoCollectionService');
    await collection.deleteMany();
    await collection.insertMany(tempRecords);
  });

  after(() => app?.close());
  afterEach(() => sinon.restore());

  describe('mongodb:withTransaction()', () => {
    it('Should service work in transaction', async () => {
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const c1 = await svc.count();
      const doc = tempRecords[0];
      await svc.withTransaction(async session => {
        const r = await svc.delete(doc._id);
        expect(r).toBeGreaterThan(0);
        const c2 = await svc.count();
        expect(c2).toBeLessThan(c1);
        await session.abortTransaction();
      });
      const c3 = await svc.count();
      expect(c3).toEqual(c1);
    });

    it('Should use transaction in context', async () => {
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const c1 = await svc.count();
      const doc = tempRecords[0];
      await svc.withTransaction(async session => {
        const svc2 = service2.for(svc);
        const r = await svc2.delete(doc._id);
        expect(r).toBeGreaterThan(0);
        const c2 = await svc2.count();
        expect(c2).toBeLessThan(c1);
        await session.abortTransaction();
      });
      const c3 = await service1.for(ctx).count();
      expect(c3).toEqual(c1);
    });

    it('Should keep the outer transaction after a nested call returns', async () => {
      // The nested call used to remove the session from the context, so the
      // outer callback's later writes ran outside the transaction
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const c1 = await svc.count();
      const doc = tempRecords[1];
      await expect(
        svc.withTransaction(async () => {
          await svc.withTransaction(async () => svc.count());
          await svc.delete(doc._id);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await service1.for(ctx).count()).toEqual(c1);
    });
  });

  describe('mongodb:onError', () => {
    it('Should call onError once for an error of the command', async () => {
      const ctx = createContext(app.adapter);
      const onError = sinon.spy();
      const svc = service1.for(ctx, { onError });
      sinon.stub(svc as any, '_findById').rejects(new Error('db error'));
      await expect(() => svc.findById(1)).rejects.toThrow('db error');
      expect(onError.callCount).toStrictEqual(1);
    });

    it('Should call onError for an error of an after hook', async () => {
      const ctx = createContext(app.adapter);
      const onError = sinon.spy();
      const svc = service1.for(ctx, { onError });
      sinon.stub(svc as any, '_afterDelete').rejects(new Error('after hook'));
      await expect(() => svc.delete(999999)).rejects.toThrow('after hook');
      expect(onError.callCount).toStrictEqual(1);
    });
  });

  describe('mongodb:assert()', () => {
    it('Should not throw if document exists', async () => {
      const ctx = createContext(app.adapter);
      await service1.for(ctx).assert(1);
    });

    it('Should throw error if not found', async () => {
      const ctx = createContext(app.adapter);
      await expect(() => service1.for(ctx).assert(9999)).rejects.toThrow(
        ResourceNotAvailableError,
      );
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      await expect(() =>
        service1.for(ctx, { documentFilter: () => '_id=2' }).assert(1),
      ).rejects.toThrow(ResourceNotAvailableError);
    });
  });

  describe('mongodb:count()', () => {
    it('Should count number of documents', async () => {
      const ctx = createContext(app.adapter);
      const result = await service1.for(ctx).count();
      expect(result).toBeGreaterThan(0);
    });

    it('Should apply filter', async () => {
      const ctx = createContext(app.adapter);
      const result1 = await service1.for(ctx).count();
      const result2 = await service1
        .for(ctx)
        .count({ filter: { rate: { $gt: 5 } } });
      expect(result1).toBeGreaterThan(result2);
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { documentFilter: '_id=2' })
        .count();
      expect(result).toEqual(1);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const result = await service1.for(ctx, { interceptor: mockFn }).count();
      expect(result).toBeGreaterThan(0);
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:distinct()', () => {
    it('Should return distinct values of given field', async () => {
      const ctx = createContext(app.adapter);
      const result = await service1.for(ctx).distinct('countryCode');
      expect(Array.isArray(result)).toBeTruthy();
      expect(result.length).toBeGreaterThan(1);
    });

    it('Should apply filter', async () => {
      const ctx = createContext(app.adapter);
      const result = await service1.for(ctx).distinct('countryCode', {
        filter: { countryCode: tempRecords[0].countryCode },
      });
      expect(Array.isArray(result)).toBeTruthy();
      expect(result.length).toEqual(1);
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, {
          documentFilter: { countryCode: tempRecords[0].countryCode },
        })
        .distinct('countryCode');
      expect(Array.isArray(result)).toBeTruthy();
      expect(result.length).toEqual(1);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const result = await service1
        .for(ctx, { interceptor: mockFn })
        .distinct('countryCode');
      expect(Array.isArray(result)).toBeTruthy();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:findById()', () => {
    it('Should return single object', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findById(1);
      expect(result).toBeDefined();
      expect(result).toMatchObject({
        _id: 1,
        rate: expect.any(Number),
      });
    });

    it('Should omit exclusive fields by default', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findById(1);
      expect(result).toBeDefined();
      expect(result.address).not.toBeDefined();
    });

    it('Should read a stored null as a field without a value', async () => {
      const collection = app.db.collection<any>('MongoCollectionService');
      await collection.insertOne({
        ...createResource(501),
        familyName: null,
        address: { city: null, street: 'Main' },
      });
      try {
        const ctx = createContext(app.adapter);
        const svc = service1.for(ctx);
        const projection = ['+address'];
        const one: any = await svc.findById(501, { projection });
        expect(one.givenName).toEqual(expect.any(String));
        expect(one).not.toHaveProperty('familyName');
        expect(one.address).toEqual({ street: 'Main' });
        const many: any[] = await svc.findMany({ filter: '_id=501' });
        expect(many).toHaveLength(1);
        expect(many[0]).not.toHaveProperty('familyName');
        const updated: any = await svc.update(501, { rate: 7 });
        expect(updated.rate).toEqual(7);
        expect(updated).not.toHaveProperty('familyName');
      } finally {
        await collection.deleteOne({ _id: 501 });
      }
    });

    it('Should return undefined if not found', async () => {
      const ctx = createContext(app.adapter);
      const r = await service1.for(ctx).findById(9999);
      expect(r).not.toBeDefined();
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { documentFilter: '_id=2' })
        .findById(1);
      expect(result).not.toBeDefined();
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .findById(1);
      expect(result).toBeDefined();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:findOne()', () => {
    it('Should return single document', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findOne();
      expect(result).toBeDefined();
      expect(result).toMatchObject({
        _id: 1,
        rate: expect.any(Number),
      });
      expect(result.address).not.toBeDefined();
    });

    it('Should return "undefined" if not found', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx)
        .findOne({ filter: { _id: 9999 } });
      expect(result).not.toBeDefined();
    });

    it('Should apply filter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findOne({
        filter: { rate: { $gt: 5 } },
      });
      expect(result).toBeDefined();
      expect(result).toMatchObject({
        _id: expect.any(Number),
        rate: expect.any(Number),
      });
      expect(result.address).not.toBeDefined();
      expect(result.rate).toBeGreaterThan(5);
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { documentFilter: '_id=2' })
        .findOne();
      expect(result._id).toEqual(2);
    });

    it('Should include exclusive fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findOne({
        projection: ['+address'],
      });
      expect(result).toBeDefined();
      expect(result.givenName).toBeDefined();
      expect(result.address).toBeDefined();
      expect(result.rate).toBeGreaterThan(0);
    });

    it('Should pick fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findOne({
        projection: ['rate'],
      });
      expect(result).toBeDefined();
      expect(result.givenName).not.toBeDefined();
      expect(result.address).not.toBeDefined();
      expect(result.rate).toBeGreaterThan(0);
    });

    it('Should omit fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findOne({
        projection: ['-rate'],
      });
      expect(result).toBeDefined();
      expect(result.givenName).toBeDefined();
      expect(result.address).not.toBeDefined();
      expect(result.rate).not.toBeDefined();
    });

    it('Should return sorted', async () => {
      const ctx = createContext(app.adapter);
      const result1: any = await service1.for(ctx).findOne({ sort: ['_id'] });
      const result2: any = await service1.for(ctx).findOne({ sort: ['-_id'] });
      expect(result1._id).toBeLessThan(result2._id);
    });

    it('Should skip records', async () => {
      const ctx = createContext(app.adapter);
      const result1: any = await service1
        .for(ctx)
        .findOne({ skip: 1, sort: ['_id'] });
      const result2: any = await service1
        .for(ctx)
        .findOne({ skip: 2, sort: ['_id'] });
      expect(result1._id).toBeLessThan(result2._id);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .findOne();
      expect(result).toBeDefined();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:findMany()', () => {
    it('Should return documents', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany();
      expect(result).toBeDefined();
      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            _id: expect.any(Number),
            rate: expect.any(Number),
          }),
        ]),
      );
      expect(result.length).toBeGreaterThan(0);
    });

    it('Should return every matching record when no limit is given', async () => {
      // More documents than the 10 the service used to cut at, silently.
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const count = await svc.count();
      expect(count).toBeGreaterThan(10);
      expect((await svc.findMany()).length).toEqual(count);
      expect((await svc.findMany({ limit: 0 })).length).toEqual(count);
      const r = await svc.findManyWithCount();
      expect(r.count).toEqual(count);
      expect(r.items.length).toEqual(count);
    });

    it('Should skip records in the requested sort order', async () => {
      // Sorted descending, against the order the records were inserted in: skipping before
      // sorting skipped the first records of the natural order and returned the wrong page.
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const all = await svc.findMany({ sort: ['-rate', '_id'] });
      expect(all.length).toBeGreaterThan(5);
      const expected = all.slice(2, 5).map((x: any) => x._id);
      const page = await svc.findMany({
        sort: ['-rate', '_id'],
        skip: 2,
        limit: 3,
      });
      expect(page.map((x: any) => x._id)).toEqual(expected);
      const withCount = await svc.findManyWithCount({
        sort: ['-rate', '_id'],
        skip: 2,
        limit: 3,
      });
      expect(withCount.items.map((x: any) => x._id)).toEqual(expected);
    });

    it('Should apply defaultLimit when set and no limit is given', async () => {
      const ctx = createContext(app.adapter);
      const svc = new MongoCollectionService<any>('Customer', {
        db: app.db,
        collectionName: 'MongoCollectionService',
        defaultLimit: 5,
      }).for(ctx);
      expect((await svc.findMany()).length).toEqual(5);
      expect((await svc.findMany({ limit: 7 })).length).toEqual(7);
    });

    it('Should apply filter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        filter: { rate: { $gt: 5 } },
      });
      expect(result).toBeDefined();
      expect(result.length).toBeGreaterThan(0);
      for (const r of result) expect(r.rate).toBeGreaterThan(5);
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { documentFilter: '_id=2' })
        .findMany();
      expect(result.length).toEqual(1);
      expect(result[0]._id).toEqual(2);
    });

    it('Should run "like" and "ilike" filters', async () => {
      // They used to generate a field-level $text, which MongoDB rejects
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const all: any[] = await svc.findMany({ sort: ['_id'] });
      const name: string = all[0].givenName;
      const prefix = name.substring(0, 2);
      const ids = (rows: any[]) => rows.map(x => x._id);
      const startsWith = all.filter(x => x.givenName.startsWith(prefix));
      expect(
        ids(
          await svc.findMany({
            filter: `givenName like "${prefix}%"`,
            sort: ['_id'],
          }),
        ),
      ).toEqual(ids(startsWith));
      expect(
        ids(
          await svc.findMany({
            filter: `givenName ilike "${prefix.toUpperCase()}%"`,
            sort: ['_id'],
          }),
        ),
      ).toEqual(
        ids(
          all.filter(x =>
            x.givenName.toUpperCase().startsWith(prefix.toUpperCase()),
          ),
        ),
      );
      const notStarts = all.filter(x => !x.givenName.startsWith(prefix));
      expect(
        ids(
          await svc.findMany({
            filter: `givenName !like "${prefix}%"`,
            sort: ['_id'],
          }),
        ),
      ).toEqual(ids(notStarts));
      expect(
        ids(
          await svc.findMany({
            filter: `not givenName !like "${prefix}%"`,
            sort: ['_id'],
          }),
        ),
      ).toEqual(ids(startsWith));
      // Regular expression characters in the pattern are literal
      expect(
        await svc.findMany({
          filter: `givenName like "${name.substring(0, 1)}.*"`,
        }),
      ).toEqual([]);
      expect(
        ids(await svc.findMany({ filter: `givenName like "${name}"` })),
      ).toContain(all[0]._id);
    });

    it('Should run a "!= null" filter', async () => {
      // It used to generate a top-level `$ne`, which MongoDB rejects
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const all: any[] = await svc.findMany();
      const result: any[] = await svc.findMany({ filter: 'rate!=null' });
      expect(result.length).toEqual(all.length);
      const negated: any[] = await svc.findMany({ filter: 'not rate=null' });
      expect(negated.length).toEqual(all.length);
    });

    it('Should negate an "and" group as an "or" (De Morgan)', async () => {
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx);
      const all: any[] = await svc.findMany({ sort: ['_id'] });
      const expected = all
        .filter(x => !(x.rate <= 10 && x.active === true))
        .map(x => x._id);
      const result: any[] = await svc.findMany({
        filter: 'not (rate<=10 and active=true)',
        sort: ['_id'],
      });
      expect(result.map(x => x._id)).toEqual(expected);
    });

    it('Should not let an "or" filter widen an $or documentFilter', async () => {
      // The documentFilter allows rate <= 3 or rate >= 18. A user filter "rate=2 or rate=10"
      // must narrow that to rate 2; joining the two $or arrays returned rate 10 and every
      // record the documentFilter allows.
      const ctx = createContext(app.adapter);
      const svc = service1.for(ctx, {
        documentFilter: {
          $or: [{ rate: { $lte: 3 } }, { rate: { $gte: 18 } }],
        },
      });
      for (let i = 0; i < 2; i++) {
        const result: any[] = await svc.findMany({
          filter: 'rate=2 or rate=10',
        });
        expect(result.map(x => x.rate)).toEqual([2]);
      }
    });

    it('Should include exclusive fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        projection: ['+address'],
      });
      expect(result.length).toBeGreaterThan(0);
      for (const r of result) {
        expect(r).toBeDefined();
        expect(r.givenName).toBeDefined();
        expect(r.address).toBeDefined();
        expect(r.rate).toBeGreaterThan(0);
      }
    });

    it('Should pick fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        projection: ['rate'],
      });
      for (const r of result) {
        expect(r).toBeDefined();
        expect(r.givenName).not.toBeDefined();
        expect(r.address).not.toBeDefined();
        expect(r.rate).toBeGreaterThan(0);
      }
    });

    it('Should omit fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        projection: ['-rate'],
      });
      for (const r of result) {
        expect(r).toBeDefined();
        expect(r.givenName).toBeDefined();
        expect(r.address).not.toBeDefined();
        expect(r.rate).not.toBeDefined();
      }
    });

    it('Should include exclusive fields', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        projection: ['+address'],
      });
      for (const r of result) {
        expect(r).toBeDefined();
        expect(r.givenName).toBeDefined();
        expect(r.address).toBeDefined();
        expect(r.rate).toBeGreaterThan(0);
      }
    });

    it('Should sort items', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        sort: ['-rate'],
      });
      expect(result).toBeDefined();
      const original = result.map(x => x.rate);
      const sorted = [...original].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
      expect(original).toEqual(sorted);
    });

    it('Should limit retuning items', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        limit: 2,
      });
      expect(result).toBeDefined();
      expect(result.length).toEqual(2);
    });

    it('Should skip items', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).findMany({
        skip: 5,
        sort: ['_id'],
      });
      expect(result).toBeDefined();
      expect(result[0]._id).toBeGreaterThan(5);
    });

    it('Should count total matches', async () => {
      const ctx = createContext(app.adapter);
      const result = await service1.for(ctx).findManyWithCount({
        filter: { rate: { $gt: 5 } },
        limit: 5,
      });
      expect(result).toBeDefined();
      expect(result.items.length).toBeGreaterThan(0);
      expect(result.items.length).toBeLessThanOrEqual(5);
      expect(result.count).toBeGreaterThan(5);
      expect(result.count).toBeLessThan(20);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .findMany();
      expect(result).toBeDefined();
      expect(result.length).toBeGreaterThan(0);
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:get()', () => {
    it('Should return single document', async () => {
      const ctx = createContext(app.adapter);
      const result: any = await service1.for(ctx).get(1);
      expect(result).toBeDefined();
      expect(result).toMatchObject({
        _id: 1,
        rate: expect.any(Number),
      });
      expect(result.address).not.toBeDefined();
    });

    it('Should throw error if not found', async () => {
      const ctx = createContext(app.adapter);
      await expect(() => service1.for(ctx).get(9999)).rejects.toThrow(
        ResourceNotAvailableError,
      );
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      await expect(() =>
        service1.for(ctx, { documentFilter: '_id=999' }).get(1),
      ).rejects.toThrow(ResourceNotAvailableError);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .get(1);
      expect(result).toBeDefined();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:create()', () => {
    it('Should insert document', async () => {
      const ctx = createContext(app.adapter);
      const doc = createResource(100);
      const result: any = await service1.for(ctx).create(doc);
      expect(result).toBeDefined();
      const r = await service1.for(ctx).get(100, { projection: '*' });
      expect(result._id).toEqual(r._id);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const doc = createResource(101);
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .create(doc);
      expect(result).toBeDefined();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:replace()', () => {
    it('Should replace object in the array field', async () => {
      const ctx = createContext(app.adapter);
      const doc = createResource(tempRecords[10]._id);
      const result: any = await service1
        .for(ctx)
        .replace(doc._id, doc, { projection: '*' });
      expect(result).toBeDefined();
      const r = await service1.for(ctx).findById(doc._id, { projection: '*' });
      expect(result).toEqual(r);
    });

    it('Should return "undefined" if record not found', async () => {
      const ctx = createContext(app.adapter);
      const doc = createResource(9999);
      const r = await service1.for(ctx).replace(doc._id, doc);
      expect(r).not.toBeDefined();
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const doc = createResource(tempRecords[10]._id);
      const result = await service1
        .for(ctx, { documentFilter: '_id=999' })
        .replace(doc._id, doc);
      expect(result).not.toBeDefined();
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const doc = createResource(tempRecords[10]._id);
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .replace(doc._id, doc);
      expect(result).toBeDefined();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:updateOnly()', () => {
    it('Should update object in the array field', async () => {
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const srcDoc = tempRecords[5];
      const r = await service1.for(ctx).updateOnly(srcDoc._id, doc);
      expect(r).toEqual(1);
    });

    it('Should not throw error when trying to update non exists array field', async () => {
      const ctx = createContext(app.adapter);
      const doc = {
        uid: faker.string.uuid(),
        notes: [{ _id: 1, text: 'note1' }],
      };
      const srcDoc = tempRecords[5];
      const r = await service1.for(ctx).updateOnly(srcDoc._id, doc);
      expect(r).toEqual(1);
    });

    it('Should return "0" if parent record not found', async () => {
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const r = await service1.for(ctx).updateOnly(9999, doc);
      expect(r).toEqual(0);
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const r = await service1
        .for(ctx, { documentFilter: '_id=999' })
        .updateOnly(2, doc);
      expect(r).toEqual(0);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const srcDoc = tempRecords[5];
      const r = await service1
        .for(ctx, { interceptor: mockFn })
        .updateOnly(srcDoc._id, doc);
      expect(r).toEqual(1);
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:update()', () => {
    it('Should update object', async () => {
      const ctx = createContext(app.adapter);
      const doc: MongoPatchDTO<Customer> = {
        uid: faker.string.uuid(),
        _$push: {
          tags: ['tag1'],
        },
      };
      const srcDoc = tempRecords[5];
      const result: any = await service1.for(ctx).update(srcDoc._id, doc);
      expect(result).toBeDefined();
      const r = await service1.for(ctx).findById(srcDoc._id);
      expect(result).toEqual(r);
    });

    it('Should return "undefined" if parent record not found', async () => {
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const r = await service1.for(ctx).update(9999, doc);
      expect(r).not.toBeDefined();
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const result = await service1
        .for(ctx, { documentFilter: '_id=999' })
        .update(2, doc);
      expect(result).not.toBeDefined();
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const srcDoc = tempRecords[5];
      const result: any = await service1
        .for(ctx, { interceptor: mockFn })
        .update(srcDoc._id, doc);
      expect(result).toBeDefined();
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:updateMany()', () => {
    it('Should update multiple records', async () => {
      const ctx = createContext(app.adapter);
      const update = { uid: faker.string.uuid() };
      const r = await service1.for(ctx).updateMany(update);
      expect(r).toBeGreaterThan(0);
      const result = await service1.for(ctx).findMany();
      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            uid: update.uid,
          }),
        ]),
      );
    });

    it('Should not throw error when trying to update non exists array field', async () => {
      const ctx = createContext(app.adapter);
      const update = {
        uid: faker.string.uuid(),
        notes: [{ _id: 1, text: 'note1' }],
      };
      const r = await service1.for(ctx).updateMany(update);
      expect(r).toBeGreaterThan(0);
      const result = await service1.for(ctx).findMany();
      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            uid: update.uid,
          }),
        ]),
      );
    });

    it('Should apply filter', async () => {
      const ctx = createContext(app.adapter);
      const update = { uid: faker.string.uuid() };
      const r = await service1
        .for(ctx)
        .updateMany(update, { filter: 'rate>5' });
      expect(r).toBeGreaterThan(0);
      const recs = await service1.for(ctx).findMany();
      expect(recs).toBeDefined();
      for (const x of recs!) {
        if (x.rate <= 5) expect(x.uid).not.toEqual(update.uid);
        else expect(x.uid).toEqual(update.uid);
      }
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const doc = { uid: faker.string.uuid() };
      const r = await service1
        .for(ctx, { documentFilter: '_id=2' })
        .updateMany(doc);
      expect(r).toEqual(1);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const update = { uid: faker.string.uuid() };
      const r = await service1
        .for(ctx, { interceptor: mockFn })
        .updateMany(update);
      expect(r).toBeGreaterThan(0);
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:delete()', () => {
    it('Should delete document', async () => {
      const ctx = createContext(app.adapter);
      const doc = tempRecords[0];
      let x = await service1.for(ctx).findById(doc._id);
      expect(x).toBeDefined();

      const r = await service1.for(ctx).delete(doc._id);
      expect(r).toEqual(1);

      x = await service1.for(ctx).findById(doc._id);
      expect(x).not.toBeDefined();
    });

    it('Should return "0" if parent record not found', async () => {
      const ctx = createContext(app.adapter);
      const r = await service1.for(ctx).delete(9999);
      expect(r).toEqual(0);
    });

    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const r = await service1
        .for(ctx, { documentFilter: '_id=999' })
        .delete(3);
      expect(r).toEqual(0);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const doc = tempRecords[2];
      const r = await service1
        .for(ctx, { interceptor: mockFn })
        .delete(doc._id);
      expect(r).toEqual(1);
      expect(mockFn.callCount).toEqual(1);
    });
  });

  describe('mongodb:deleteMany()', () => {
    it('Should apply filter returned by documentFilter', async () => {
      const ctx = createContext(app.adapter);
      const r = await service1
        .for(ctx, { documentFilter: '_id=999' })
        .deleteMany();
      expect(r).toEqual(0);
    });

    it('Should apply filter', async () => {
      const ctx = createContext(app.adapter);
      const r = await service1
        .for(ctx)
        .deleteMany({ filter: { rate: { $gt: 5 } } });
      expect(r).toBeGreaterThan(0);
      const c = await service1.for(ctx).count();
      expect(c).toBeGreaterThan(0);
    });

    it('Should delete all object from the array field', async () => {
      const ctx = createContext(app.adapter);
      const r = await service1.for(ctx).deleteMany();
      expect(r).toBeGreaterThan(0);
      const c = await service1.for(ctx).count();
      expect(c).toEqual(0);
    });

    it('Should run in interceptor', async () => {
      const mockFn = sinon.spy(interceptorFn);
      const ctx = createContext(app.adapter);
      const r = await service1.for(ctx, { interceptor: mockFn }).deleteMany();
      expect(r).toBeGreaterThanOrEqual(0);
      expect(mockFn.callCount).toEqual(1);
    });
  });
});
