import { Test } from '@nestjs/testing';
import { ApiCatalog } from '@opra/core';
import { KafkaAdapter } from '@opra/kafka';
import { expect } from 'expect';
import { createEventsDocument } from '../../core/test/_support/events-document.js';
import { OpraKafkaModule } from '../src/index.js';
import {
  Cat,
  CatsService,
  KafkaCatsController,
} from './_support/test-app/index.js';

describe('nestjs-kafka:OpraKafkaModule - API catalog', () => {
  it('Should start and warn when another API of the same name is in the catalog', async () => {
    const catalog = new ApiCatalog();
    const other = await createEventsDocument('test');
    catalog.register(other);
    const warnings: string[] = [];
    const module = await Test.createTestingModule({
      imports: [
        OpraKafkaModule.forRoot({
          controllers: [KafkaCatsController],
          providers: [CatsService],
          client: { clientId: 'opra-test', bootstrapBrokers: ['localhost:1'] },
          name: 'test',
          publishSchema: true,
          types: [Cat],
          logger: {
            log() {},
            error() {},
            warn: (message: string) => warnings.push(message),
          } as any,
        }),
      ],
    })
      .overrideProvider(ApiCatalog)
      .useValue(catalog)
      .compile();
    try {
      expect(module.get(KafkaAdapter)).toBeDefined();
      // The catalog keeps the API it had
      expect(catalog.get('test')?.document).toBe(other);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/already in the API catalog/);
    } finally {
      await module.close();
    }
  });
});
