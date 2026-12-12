import { expect } from 'expect';
import * as rabbit from 'rabbitmq-client';
import { RabbitmqAdapter } from '../src/index.js';
import { createRpcDocument, RpcController } from './_support/rpc-api/index.js';

const describeOrSkip =
  process.env.SKIP_RABBITMQ_TESTS === 'true' ? describe.skip : describe;

describeOrSkip('rabbitmq:RabbitmqAdapter:rpc', () => {
  let adapter: RabbitmqAdapter;
  let connection: rabbit.Connection;
  let publisher: rabbit.Publisher;
  let rpc: rabbit.RPCClient;
  const errors: any[] = [];

  before(async function () {
    this.timeout(30000);
    adapter = new RabbitmqAdapter(await createRpcDocument(), {
      connection: process.env.RABBITMQ_HOST,
      logger: { log() {}, error() {} },
    });
    adapter.on('error', e => errors.push(e));
    await adapter.start();
    connection = new rabbit.Connection(process.env.RABBITMQ_HOST);
    publisher = connection.createPublisher({ confirm: true });
    rpc = connection.createRPCClient({ confirm: true, timeout: 5000 });
  });

  after(async function () {
    this.timeout(20000);
    await publisher?.close();
    await rpc?.close();
    await connection?.close();
    await adapter?.close();
  });

  beforeEach(() => {
    errors.length = 0;
    RpcController.calls = [];
  });

  /** Waits until the handler has run for a mail sent to `to`. */
  const handled = async (to: string) => {
    for (let i = 0; i < 100; i++) {
      if (RpcController.calls.includes('sendMail:' + to)) return;
      await new Promise(r => setTimeout(r, 50));
    }
    throw new Error('The handler did not run');
  };

  it('Should not reply to a message that asks for no reply', async () => {
    const to = 'fire-' + Date.now();
    await publisher.send(
      { routingKey: 'rabbitmq-rpc-mail', contentType: 'application/json' },
      { to },
    );
    await handled(to);
    await new Promise(r => setTimeout(r, 200));
    expect(errors.map(e => e.message)).toStrictEqual([]);
  });

  it('Should reply with the result encoded as the response type', async () => {
    const res = await rpc.send(
      { routingKey: 'rabbitmq-rpc-mail', contentType: 'application/json' },
      { to: 'a@b.c' },
    );
    expect(res.contentType).toStrictEqual('application/json');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toBeUndefined();
    // The write-only field is left out
    expect(res.body).toStrictEqual({
      id: '1',
      to: 'a@b.c',
    });
  });

  it('Should send an error reply when the handler throws', async () => {
    const res = await rpc.send('rabbitmq-rpc-fail', 'x');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual(true);
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors[0]).toMatchObject({
      message: 'No mail box',
      code: 'NO_BOX',
    });
    expect(res.body.errors[0].stack).toBeUndefined();
  });

  it('Should send an error reply when the payload can not be decoded', async () => {
    const res = await rpc.send(
      { routingKey: 'rabbitmq-rpc-mail', contentType: 'application/json' },
      { subject: 'no recipient' },
    );
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual(true);
    expect(res.body.errors[0].message).toMatch(/to/);
  });

  it('Should send an empty reply when the handler returns nothing', async () => {
    const res = await rpc.send('rabbitmq-rpc-void', 'x');
    expect(res.headers?.[RabbitmqAdapter.ErrorHeader]).toBeUndefined();
    expect(res.rawBody.length).toStrictEqual(0);
  });

  it('Should reply with the payload or the errors of an OperationResult', async () => {
    const ok = await rpc.send('rabbitmq-rpc-result', 'ok');
    expect(ok.body).toStrictEqual({ id: '2' });
    const failed = await rpc.send('rabbitmq-rpc-result', 'error');
    expect(failed.headers?.[RabbitmqAdapter.ErrorHeader]).toStrictEqual(true);
    expect(failed.body.errors[0].message).toStrictEqual('In result');
  });

  it('Should not reply again after the handler has replied itself', async () => {
    const res = await rpc.send('rabbitmq-rpc-manual', 'x');
    expect(res.rawBody.toString()).toStrictEqual('manual');
    await new Promise(r => setTimeout(r, 200));
    expect(errors).toStrictEqual([]);
  });
});
