import { NotFoundError, OpraHttpError } from '@opra/common';
import { expect } from 'expect';

describe('common:OpraHttpError', () => {
  it('Should default the status to 500', () => {
    expect(new OpraHttpError('x').status).toStrictEqual(500);
  });

  it('Should take the status argument', () => {
    expect(new OpraHttpError('x', 503).status).toStrictEqual(503);
    expect(new OpraHttpError('x', new Error('c'), 502).status).toStrictEqual(
      502,
    );
  });

  it('Should keep the status of an Error given as the issue', () => {
    const e1 = Object.assign(new Error('a'), { status: 404 });
    expect(new OpraHttpError(e1).status).toStrictEqual(404);
    const e2 = Object.assign(new Error('b'), { getStatus: () => 409 });
    expect(new OpraHttpError(e2).status).toStrictEqual(409);
  });

  it('Should let the status argument win over the Error status', () => {
    const e = Object.assign(new Error('a'), { status: 404 });
    expect(new OpraHttpError(e, 422).status).toStrictEqual(422);
  });

  it('Should keep the fixed status of a subclass', () => {
    const e = Object.assign(new Error('a'), { status: 500 });
    expect(new NotFoundError(e).status).toStrictEqual(404);
  });
});
