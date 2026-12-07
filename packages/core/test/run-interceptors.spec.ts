import assert from 'node:assert/strict';
import { runInterceptors } from '@opra/core';

describe('core:runInterceptors', () => {
  it('Should run execute directly when there are no interceptors', async () => {
    let runs = 0;
    await runInterceptors(undefined, {}, async () => {
      runs++;
    });
    await runInterceptors([], {}, async () => {
      runs++;
    });
    assert.equal(runs, 2);
  });

  it('Should run interceptors in order and execute once at the end', async () => {
    const calls: string[] = [];
    const ctx = { id: 1 };
    await runInterceptors<typeof ctx>(
      [
        async (c, next) => {
          assert.equal(c, ctx);
          calls.push('f1');
          await next();
          calls.push('f2');
        },
        {
          async intercept(c, next) {
            calls.push('o1');
            await next();
            calls.push('o2');
          },
        },
      ],
      ctx,
      async () => {
        calls.push('execute');
      },
    );
    assert.deepEqual(calls, ['f1', 'o1', 'execute', 'o2', 'f2']);
  });

  it('Should not run execute when an interceptor does not call next()', async () => {
    const calls: string[] = [];
    await runInterceptors(
      [
        async () => {
          calls.push('stop');
        },
        async (c, next) => {
          calls.push('never');
          await next();
        },
      ],
      {},
      async () => {
        calls.push('execute');
      },
    );
    assert.deepEqual(calls, ['stop']);
  });

  it('Should skip entries that are not interceptors', async () => {
    let runs = 0;
    await runInterceptors([{} as any, null as any], {}, async () => {
      runs++;
    });
    assert.equal(runs, 1);
  });

  it('Should pass errors to the caller', async () => {
    await assert.rejects(
      runInterceptors(
        [
          async () => {
            throw new Error('denied');
          },
        ],
        {},
        async () => undefined,
      ),
      /denied/,
    );
  });
});
