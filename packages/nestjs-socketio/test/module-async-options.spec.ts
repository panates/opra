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

/**
 * Finds a free port below the ranges the operating systems hand out by
 * themselves (from 32768 on Linux, from 49152 on macOS). A port got with
 * `listen(0)` can be given to any other connection between the moment it is
 * closed here and the moment the module listens on it.
 */
async function getFreePort(): Promise<number> {
  for (let i = 0; i < 50; i++) {
    const port = 20000 + Math.floor(Math.random() * 10000);
    const free = await new Promise<boolean>((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', (e: NodeJS.ErrnoException) =>
        e.code === 'EADDRINUSE' ? resolve(false) : reject(e),
      );
      srv.listen(port, () => srv.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error('No free port found');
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
