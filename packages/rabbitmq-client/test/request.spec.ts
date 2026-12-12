import { ClientError } from '@opra/client';
import { RabbitmqAdapter } from '@opra/rabbitmq';
import { expect } from 'expect';
import { createRpcDocument } from '../../rabbitmq/test/_support/rpc-api/index.js';
import { OpraRMQClient, type RMQInterceptorFn } from '../src/index.js';
import { rabbitmqHost } from './_support/test-app.js';

describe('rabbitmq-client:OpraRMQClient:request', () => {
  let adapter: RabbitmqAdapter;
  let client: OpraRMQClient;

  before(async function () {
    this.timeout(30000);
    adapter = new RabbitmqAdapter(await createRpcDocument(), {
      connection: rabbitmqHost,
      logger: { log() {}, error() {} } as any,
    });
    await adapter.start();
    client = new OpraRMQClient({ url: rabbitmqHost, rpc: { timeout: 5000 } });
  });

  after(async function () {
    this.timeout(20000);
    await client?.close();
    await adapter?.close();
  });

  it('Should resolve with the payload of the reply', async () => {
    expect(
      await client.request('rabbitmq-rpc-mail', { to: 'a@b.c' }),
    ).toStrictEqual({ id: '1', to: 'a@b.c' });
    expect(await client.request('rabbitmq-rpc-manual', 'x')).toStrictEqual(
      'manual',
    );
  });

  it('Should resolve with undefined for an empty reply', async () => {
    expect(await client.request('rabbitmq-rpc-void', 'x')).toBeUndefined();
  });

  it('Should reject with a ClientError holding the errors of the reply', async () => {
    const error = await client.request('rabbitmq-rpc-fail', 'x').catch(e => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.message).toStrictEqual('No mail box');
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0].code).toStrictEqual('NO_BOX');
  });

  it('Should reject with a ClientError when no reply comes in time', async () => {
    const quick = new OpraRMQClient({
      instance: client.connection,
      rpc: { timeout: 300 },
    });
    try {
      const error = await quick
        .request('rabbitmq-rpc-nobody-listens', 'x')
        .catch(e => e);
      expect(error).toBeInstanceOf(ClientError);
      expect(error.message).toMatch(
        /^No reply from "rabbitmq-rpc-nobody-listens"/,
      );
      expect(error.cause).toBeDefined();
    } finally {
      await quick.close();
    }
  });

  it('Should run the interceptors around a request, marked as one', async () => {
    const seen: any[] = [];
    const spy: RMQInterceptorFn = async (req, next) => {
      const out = await next(req);
      seen.push({ rpc: req.rpc, out });
      return out;
    };
    const intercepted = new OpraRMQClient({
      instance: client.connection,
      interceptors: [spy],
    });
    try {
      await intercepted.request('rabbitmq-rpc-mail', { to: 'i@j.k' });
      await intercepted.publish('rabbitmq-client-notice', 'not a request');
    } finally {
      await intercepted.close();
    }
    expect(seen).toStrictEqual([
      { rpc: true, out: { id: '1', to: 'i@j.k' } },
      { rpc: undefined, out: undefined },
    ]);
  });
});
