import '@opra/sqb';
import { OpraTestClient } from '@opra/testing';
import { CustomerApplication } from 'example-express-sqb';
import { expect } from 'expect';
import { entityTests } from '../../../http/test/e2e/tests/index.js';

const describeOrSkip =
  process.env.SKIP_SQB_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('sqb:e2e tests', function () {
  let app: CustomerApplication;
  let client: OpraTestClient;
  const testArgs: any = {};

  before(async () => {
    app = await CustomerApplication.create();
    client = new OpraTestClient(app.adapter.app, { document: app.document });
    testArgs.app = app;
    testArgs.client = client;
  });

  after(async () => {
    await app?.close();
  });

  // @ts-ignore
  entityTests.call(this, testArgs);

  describe('sqb:bundle transaction', () => {
    const created: number[] = [];
    const customer = (v?: any) => ({
      givenName: 'Tx',
      familyName: 'Test',
      gender: 'M',
      ...v,
    });
    const idOf = (r: any): number => {
      const id = r.body?.payload?._id;
      if (id != null) created.push(id);
      return id;
    };
    const exists = async (id: number) =>
      (await client.get(`Customers@${id}`).getResponse()).status === 200;

    after(async () => {
      for (const id of created)
        await client.delete(`Customers@${id}`).getResponse();
    });

    it('Should commit every write of a transaction that succeeds', async () => {
      const responses = await client
        .transaction([
          client.post('Customers', customer()),
          client.post('Customers', customer()),
        ])
        .getResponses();
      expect(responses.map(r => r.status)).toStrictEqual([201, 201]);
      expect(await exists(idOf(responses[0]))).toStrictEqual(true);
      expect(await exists(idOf(responses[1]))).toStrictEqual(true);
    });

    it('Should roll back every write when one request fails', async () => {
      const responses = await client
        .transaction([
          client.post('Customers', customer()),
          client.post('Customers', customer({ gender: 'invalid' })),
        ])
        .getResponses();
      expect(responses[0].status).toStrictEqual(201);
      expect(responses[1].status).toBeGreaterThanOrEqual(400);
      expect(await exists(idOf(responses[0]))).toStrictEqual(false);
    });

    it('Should keep the writes that succeed in a plain bundle', async () => {
      const responses = await client
        .bundle([
          client.post('Customers', customer()),
          client.post('Customers', customer({ gender: 'invalid' })),
        ])
        .getResponses();
      expect(responses[0].status).toStrictEqual(201);
      expect(await exists(idOf(responses[0]))).toStrictEqual(true);
    });
  });
});
