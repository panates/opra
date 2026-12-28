import type { NullableOptionals } from '@opra/common';
import { expect } from 'expect';
import type { DTO } from 'ts-gems';

interface Region {
  code: number;
  title?: string;
}

interface Place {
  name: string;
  region?: Region;
  mainRegion: Region;
  regions?: Region[];
  tags?: string[];
  openedAt?: Date;
}

type Body = NullableOptionals<DTO<Place>>;

/* The type checker is what tests these: `tsc` fails when a line marked with
 * `@ts-expect-error` compiles, or when another line does not */
describe('common:NullableOptionals', () => {
  it('Should add null to optional properties, in nested objects and arrays too', () => {
    const body: Body = {
      name: 'a',
      region: null,
      mainRegion: { code: 1, title: null },
      regions: [{ code: 1, title: null }],
      tags: null,
      openedAt: null,
    };
    const filled: Body = {
      name: 'a',
      region: { code: 1 },
      mainRegion: { code: 1, title: 't' },
      tags: ['a'],
      openedAt: new Date(),
    };
    // @ts-expect-error the value may be null
    const tags: string[] | undefined = body.tags;
    expect(tags).toBe(null);
    expect(filled.name).toEqual('a');
  });

  it('Should keep required properties as they are', () => {
    // @ts-expect-error a required property is not null
    const a: Body = { name: null, mainRegion: { code: 1 } };
    // @ts-expect-error nor in a nested object
    const b: Body = { name: 'a', mainRegion: { code: null } };
    expect([a, b]).toHaveLength(2);
  });
});
