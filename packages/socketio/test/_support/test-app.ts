import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  ApiDocumentFactory,
  ApiField,
  ComplexType,
  OperationResult,
  OpraSchema,
  WSController,
  WSOperation,
  WsParam,
} from '@opra/common';
import { SocketioAdapter, type SocketioContext } from '../../src/index.js';

@ComplexType({ description: 'A mail to send' })
export class Mail {
  @ApiField({ required: true })
  declare to: string;

  @ApiField()
  declare subject?: string;
}

@ComplexType({ description: 'A sent mail' })
export class MailResult {
  @ApiField()
  declare id: string;

  @ApiField()
  declare to: string;

  @ApiField({ writeonly: true })
  declare secret?: string;
}

@WSController({ description: 'Mails' })
export class MailController {
  notified: string[] = [];

  @WSOperation({ event: 'send-mail', response: MailResult })
  sendMail(
    _ctx: SocketioContext,
    @WsParam(Mail, { required: true }) mail: Mail,
  ) {
    return { id: '1', to: mail.to, secret: 'hidden' };
  }

  @WSOperation({ event: 'send-mail-result', response: MailResult })
  sendMailResult(
    _ctx: SocketioContext,
    @WsParam(Mail, { required: true }) mail: Mail,
  ) {
    return new OperationResult({
      message: 'Sent',
      affected: 1,
      payload: { id: '2', to: mail.to, secret: 'hidden' },
    });
  }

  @WSOperation({ event: 'count' })
  count() {
    return new OperationResult({ message: 'Counted', affected: 3 });
  }

  @WSOperation({ event: 'notify' })
  notify(ctx: SocketioContext, @WsParam(String) text: string) {
    this.notified.push(text);
    ctx.socket.emit('notified', text, this.notified.length);
  }

  @WSOperation({ event: 'fail' })
  fail() {
    throw new Error('Boom');
  }

  @WSOperation({ event: 'slow' })
  async slow() {
    await new Promise(resolve => setTimeout(resolve, 300));
  }
}

/**
 * Starts a Socket.IO server with the mail API on a free port.
 */
export async function startTestServer() {
  const controller = new MailController();
  const document = await ApiDocumentFactory.createDocument({
    spec: OpraSchema.SpecVersion,
    info: { title: 'MailApi', version: '1' },
    types: [Mail, MailResult],
    api: {
      transport: 'ws',
      platform: 'socketio',
      name: 'MailApi',
      controllers: [controller],
    },
  });
  const adapter = new SocketioAdapter(document);
  const httpServer = http.createServer();
  adapter.listen(httpServer);
  await new Promise<void>(resolve => httpServer.listen(0, resolve));
  const { port } = httpServer.address() as AddressInfo;
  return {
    adapter,
    controller,
    document,
    url: `http://127.0.0.1:${port}`,
    async close() {
      await adapter.close();
      await new Promise(resolve => httpServer.close(resolve));
    },
  };
}
