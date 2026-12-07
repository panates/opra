import { ApiDocument } from '@opra/common';
import { expect } from 'expect';
import { TestHttpApiDocument } from '../../../_support/test-http-api/index.js';

describe('common:Builtin type: datetimetz', () => {
  let doc: ApiDocument;

  before(async () => {
    doc = await TestHttpApiDocument.create();
  });

  it('Should keep the given offset on decode and encode', async () => {
    const dt = doc.node.getSimpleType('datetimetz');
    for (const kind of ['decode', 'encode'] as const) {
      const codec = dt.generateCodec(kind);
      expect(codec('2026-12-04T13:00:00+03:00')).toStrictEqual(
        '2026-12-04T13:00:00+03:00',
      );
      expect(codec('2026-12-04T13:00:00.123+05:30')).toStrictEqual(
        '2026-12-04T13:00:00.123+05:30',
      );
      expect(codec('2026-12-04T10:00:00Z')).toStrictEqual(
        '2026-12-04T10:00:00Z',
      );
    }
  });

  it('Should reject a value without an offset', async () => {
    const dt = doc.node.getSimpleType('datetimetz');
    const decode = dt.generateCodec('decode');
    expect(() => decode('2026-12-04T13:00:00')).toThrow(
      'Minimum date precision should be tz',
    );
  });

  it('Should compare "minValue" as an instant, not as text', async () => {
    const dt = doc.node.getSimpleType('datetimetz');
    const decode = dt.generateCodec('decode', null, {
      minValue: '2026-12-04T12:00:00+03:00',
    });
    // 13:30+03:00, later than the bound although the text sorts lower
    expect(decode('2026-12-04T10:30:00+00:00')).toStrictEqual(
      '2026-12-04T10:30:00+00:00',
    );
    expect(decode('2026-12-04T12:00:00+03:00')).toStrictEqual(
      '2026-12-04T12:00:00+03:00',
    );
    // 11:30+03:00, earlier than the bound although the text sorts higher
    expect(() => decode('2026-12-04T13:30:00+05:00')).toThrow(
      'Value must be greater than or equal to "2026-12-04T12:00:00+03:00"',
    );
  });

  it('Should compare "maxValue" as an instant, not as text', async () => {
    const dt = doc.node.getSimpleType('datetimetz');
    const encode = dt.generateCodec('encode', null, {
      maxValue: '2026-12-04T12:00:00+03:00',
    });
    // 11:30+03:00, earlier than the bound although the text sorts higher
    expect(encode('2026-12-04T13:30:00+05:00')).toStrictEqual(
      '2026-12-04T13:30:00+05:00',
    );
    // 13:30+03:00, later than the bound although the text sorts lower
    expect(() => encode('2026-12-04T10:30:00+00:00')).toThrow(
      'Value must be lower than or equal to "2026-12-04T12:00:00+03:00"',
    );
  });
});
