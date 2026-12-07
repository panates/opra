import { ApiDocument, HttpController } from '@opra/common';
import { MongoAdapter } from '@opra/mongodb';
import { CustomerApplication } from 'example-express-mongo';
import { expect } from 'expect';
import type { Validator } from 'valgen';

describe('mongodb:MongoAdapter.prepareFilter', () => {
  let document: ApiDocument;
  let customers: HttpController;
  let filterDecoder: Validator;

  before(async () => {
    document = (await CustomerApplication.create()).document;
    customers = document.getHttpApi().findController('customers')!;
    const findMany = customers.operations.get('findMany');
    const filterParam = findMany!.findParameter('filter');
    filterDecoder = filterParam!.generateCodec('decode');
  });

  describe('mongodb:Convert Ast to mongo filter', () => {
    it('Should convert ComparisonExpression (=)', async () => {
      let out = MongoAdapter.prepareFilter(filterDecoder('givenName="Demons"'));
      expect(out).toStrictEqual({ givenName: 'Demons' });
      out = MongoAdapter.prepareFilter(filterDecoder('rate=10')!);
      expect(out).toStrictEqual({ rate: 10 });
      out = MongoAdapter.prepareFilter(filterDecoder('active=true')!);
      expect(out).toStrictEqual({ active: true });
      out = MongoAdapter.prepareFilter(filterDecoder('active=false')!);
      expect(out).toStrictEqual({ active: false });
      out = MongoAdapter.prepareFilter(
        filterDecoder('birthDate="2020-06-11T12:30:15"')!,
      );
      expect(out).toStrictEqual({ birthDate: new Date('2020-06-11T00:00:00') });
      out = MongoAdapter.prepareFilter(filterDecoder('deleted=null')!);
      expect(out).toStrictEqual({
        $or: [{ deleted: null }, { deleted: { $exists: false } }],
      });
    });

    it('Should convert ComparisonExpression (!=)', async () => {
      let out = MongoAdapter.prepareFilter(
        filterDecoder('givenName!="Demons"')!,
      );
      expect(out).toStrictEqual({ givenName: { $ne: 'Demons' } });
      out = MongoAdapter.prepareFilter(filterDecoder('deleted!=null')!);
      // `$ne: null` also excludes a missing field. The old output put `$ne` at the top level,
      // which MongoDB rejects ("unknown top level operator: $ne").
      expect(out).toStrictEqual({ deleted: { $ne: null } });
    });

    it('Should convert ComparisonExpression (>)', async () => {
      const out = MongoAdapter.prepareFilter(filterDecoder('rate>5')!);
      expect(out).toStrictEqual({ rate: { $gt: 5 } });
    });

    it('Should convert ComparisonExpression (>=)', async () => {
      const out = MongoAdapter.prepareFilter(filterDecoder('rate>=5')!);
      expect(out).toStrictEqual({ rate: { $gte: 5 } });
    });

    it('Should convert ComparisonExpression (<)', async () => {
      const out = MongoAdapter.prepareFilter(filterDecoder('rate<5')!);
      expect(out).toStrictEqual({ rate: { $lt: 5 } });
    });

    it('Should convert ComparisonExpression (>=)', async () => {
      const out = MongoAdapter.prepareFilter(filterDecoder('rate<=5')!);
      expect(out).toStrictEqual({ rate: { $lte: 5 } });
    });

    it('Should convert ComparisonExpression (in)', async () => {
      let out = MongoAdapter.prepareFilter(filterDecoder('rate in [5,6]')!);
      expect(out).toStrictEqual({ rate: { $in: [5, 6] } });
      out = MongoAdapter.prepareFilter(filterDecoder('rate in 5')!);
      expect(out).toStrictEqual({ rate: { $in: [5] } });
    });

    it('Should convert ComparisonExpression (!in)', async () => {
      let out = MongoAdapter.prepareFilter(filterDecoder('rate !in [5,6]')!);
      expect(out).toStrictEqual({ rate: { $nin: [5, 6] } });
      out = MongoAdapter.prepareFilter(filterDecoder('rate !in 5')!);
      expect(out).toStrictEqual({ rate: { $nin: [5] } });
    });

    it('Should convert ComparisonExpression (like)', async () => {
      let out = MongoAdapter.prepareFilter(
        filterDecoder('givenName like "Demons"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $regex: '^Demons$', $options: 's' },
      });
      out = MongoAdapter.prepareFilter(
        filterDecoder('givenName like "D_m.%"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $regex: '^D.m\\..*$', $options: 's' },
      });
    });

    it('Should convert ComparisonExpression (!like)', async () => {
      const out = MongoAdapter.prepareFilter(
        filterDecoder('givenName !like "Demons"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $not: { $regex: '^Demons$', $options: 's' } },
      });
    });

    it('Should convert ComparisonExpression (ilike)', async () => {
      const out = MongoAdapter.prepareFilter(
        filterDecoder('givenName ilike "Demons"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $regex: '^Demons$', $options: 'is' },
      });
    });

    it('Should convert ComparisonExpression (!ilike)', async () => {
      const out = MongoAdapter.prepareFilter(
        filterDecoder('givenName !ilike "Demons"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $not: { $regex: '^Demons$', $options: 'is' } },
      });
    });

    it('Should convert LogicalExpression (or)', async () => {
      const out = MongoAdapter.prepareFilter(
        filterDecoder('rate=1 or rate=2')!,
      );
      expect(out).toStrictEqual({ $or: [{ rate: 1 }, { rate: 2 }] });
    });

    it('Should convert LogicalExpression (and)', async () => {
      const out = MongoAdapter.prepareFilter(
        filterDecoder('rate=1 and rate=2')!,
      );
      expect(out).toStrictEqual({ $and: [{ rate: 1 }, { rate: 2 }] });
    });

    it('Should convert ParenthesesExpression', async () => {
      const out = MongoAdapter.prepareFilter(
        filterDecoder('(rate=1 or rate=2) and givenName = "Demons"')!,
      );
      expect(out).toStrictEqual({
        $and: [{ $or: [{ rate: 1 }, { rate: 2 }] }, { givenName: 'Demons' }],
      });
    });

    it('Should convert NegativeExpression', async () => {
      let out = MongoAdapter.prepareFilter(filterDecoder('not rate=1')!);
      expect(out).toStrictEqual({ rate: { $not: { $eq: 1 } } });
      out = MongoAdapter.prepareFilter(filterDecoder('not rate=null')!);
      expect(out).toStrictEqual({ rate: { $ne: null } });
      out = MongoAdapter.prepareFilter(filterDecoder('not rate!=null')!);
      expect(out).toStrictEqual({
        $or: [{ rate: null }, { rate: { $exists: false } }],
      });
      // De Morgan: not (a and b) is (not a) or (not b), and not (a or b) is (not a) and (not b)
      out = MongoAdapter.prepareFilter(
        filterDecoder('not (rate=1 and active=true)')!,
      );
      expect(out).toStrictEqual({
        $or: [
          { rate: { $not: { $eq: 1 } } },
          { active: { $not: { $eq: true } } },
        ],
      });
      out = MongoAdapter.prepareFilter(
        filterDecoder('not (rate=1 or active=true)')!,
      );
      expect(out).toStrictEqual({
        $and: [
          { rate: { $not: { $eq: 1 } } },
          { active: { $not: { $eq: true } } },
        ],
      });
      out = MongoAdapter.prepareFilter(
        filterDecoder('not givenName like "Demons"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $not: { $regex: '^Demons$', $options: 's' } },
      });
      out = MongoAdapter.prepareFilter(
        filterDecoder('not givenName !like "Demons"')!,
      );
      expect(out).toStrictEqual({
        givenName: { $regex: '^Demons$', $options: 's' },
      });
    });
  });

  describe('mongodb:Merge multiple filters', () => {
    it('Should merge fields', async () => {
      const out = MongoAdapter.prepareFilter([{ a: 1 }, { b: 2 }]);
      expect(out).toStrictEqual({
        a: 1,
        b: 2,
      });
    });

    it('Should merge $and queries', async () => {
      const out = MongoAdapter.prepareFilter([
        { $and: [{ $eq: 1 }] },
        { $and: [{ $eq: 2 }] },
      ]);
      expect(out).toStrictEqual({ $and: [{ $eq: 1 }, { $eq: 2 }] });
    });

    it('Should AND two $or queries, not join them into one', async () => {
      // (a=1 or a=2) and (b=1 or b=2). Joining the two $or arrays gave a=1 or a=2 or b=1 or
      // b=2, so a user filter could widen a service filter instead of narrowing it.
      const out = MongoAdapter.prepareFilter([
        { $or: [{ a: 1 }, { a: 2 }] },
        { $or: [{ b: 1 }, { b: 2 }] },
      ]);
      expect(out).toStrictEqual({
        $and: [{ $or: [{ a: 1 }, { a: 2 }] }, { $or: [{ b: 1 }, { b: 2 }] }],
      });
    });

    it('Should AND an $or filter with a parsed "or" filter', async () => {
      const out = MongoAdapter.prepareFilter([
        { $or: [{ tenant: 't1' }, { shared: true }] },
        'rate=1 or rate=2',
      ]);
      expect(out).toStrictEqual({
        $and: [
          { $or: [{ tenant: 't1' }, { shared: true }] },
          { $or: [{ rate: 1 }, { rate: 2 }] },
        ],
      });
    });

    it('Should AND the same field when the first value is falsy', async () => {
      const out = MongoAdapter.prepareFilter([
        { deleted: false },
        { deleted: true },
      ]);
      expect(out).toStrictEqual({
        $and: [{ deleted: false }, { deleted: true }],
      });
    });

    it('Should not change the filters it is given', async () => {
      const serviceFilter = {
        $or: [{ tenant: 't1' }, { shared: true }],
        $and: [{ active: true }],
      };
      const copy = JSON.parse(JSON.stringify(serviceFilter));
      const out1 = MongoAdapter.prepareFilter([serviceFilter, 'rate=1']);
      const out2 = MongoAdapter.prepareFilter([serviceFilter, 'rate=1']);
      expect(serviceFilter).toStrictEqual(copy);
      expect(out2).toStrictEqual(out1);
      expect(out1).toStrictEqual({
        $and: [{ active: true }],
        $or: [{ tenant: 't1' }, { shared: true }],
        rate: 1,
      });
    });

    it('Should same fields into $and - 1', async () => {
      const out = MongoAdapter.prepareFilter([{ a: 1 }, { a: 2 }]);
      expect(out).toStrictEqual({ $and: [{ a: 1 }, { a: 2 }] });
    });

    it('Should same fields into $and - 2', async () => {
      const out = MongoAdapter.prepareFilter([
        { a: { $lt: 5 } },
        { a: { $gt: 1 } },
      ]);
      expect(out).toStrictEqual({
        $and: [{ a: { $lt: 5 } }, { a: { $gt: 1 } }],
      });
    });
  });
});
