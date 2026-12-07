import * as net from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { expect } from 'expect';
import * as socketiocl from 'socket.io-client';
import { OpraSocketioModule } from '../src/index.js';
import {
  Game1Controller,
  Game1Service,
  Player,
} from './_support/test-app/index.js';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });
}

describe('nestjs-socketio:OpraSocketioModule - async options', () => {
  let nestApplication: INestApplication;
  let client: socketiocl.Socket;
  let port: number;

  before(async () => {
    port = await getFreePort();
    const module = await Test.createTestingModule({
      imports: [
        OpraSocketioModule.forRootAsync({
          controllers: [Game1Controller],
          providers: [Game1Service],
          // Given beside useFactory, not in its result
          port,
          serverOptions: { path: '/custom-io' },
          useFactory: () => ({ name: 'test', types: [Player] }),
        }),
      ],
    }).compile();
    nestApplication = module.createNestApplication();
    await nestApplication.init();
  });

  after(async () => {
    client?.close();
    await nestApplication?.close().catch(() => undefined);
  });

  it('Should use port and serverOptions given beside useFactory', async () => {
    Game1Service.counters = { getPlayers: 0, addPlayer: 0, pingAll: 0 };
    client = socketiocl.io('ws://localhost:' + port, { path: '/custom-io' });
    const payload: Player = { id: 1, name: 'cat', age: 2 };
    const ack = await client
      .timeout(3000)
      .emitWithAck('game1-add-player', payload);
    expect(ack).toEqual({ payload });
  }).slow(800);
});
