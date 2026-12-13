import { ApiDocument, HttpMediaType } from '@opra/common';
import { expect } from 'expect';

describe('common:HttpMediaType', () => {
  const owner = new ApiDocument();

  it('Should split a comma separated content type', () => {
    const mediaType = new HttpMediaType(owner, {
      contentType: ' application/json ,text/plain',
    });
    expect(mediaType.contentType).toStrictEqual([
      'application/json',
      'text/plain',
    ]);
  });

  it('Should split a long content type in linear time', () => {
    const t = Date.now();
    const mediaType = new HttpMediaType(owner, {
      contentType: 'a' + ' '.repeat(64 * 1024) + 'b',
    });
    expect(Date.now() - t).toBeLessThan(200);
    expect(mediaType.contentType).toStrictEqual(
      'a' + ' '.repeat(64 * 1024) + 'b',
    );
  });
});
