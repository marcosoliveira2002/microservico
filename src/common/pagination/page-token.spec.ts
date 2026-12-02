import { ValidationError } from '../errors/app-errors.js';
import { decodePageToken, encodePageToken } from './page-token.js';

describe('page token', () => {
  const cursor = {
    createdAt: new Date('2026-01-02T03:04:05.678Z'),
    id: '0190f2a4-7c1d-7d6e-9f00-112233445566',
  };

  it('faz round-trip', () => {
    expect(decodePageToken(encodePageToken(cursor))).toEqual(cursor);
  });

  it.each([
    ['vazio/caracteres inválidos', 'abc$%'],
    ['base64 que não é JSON', Buffer.from('nao-json').toString('base64url')],
    [
      'JSON com campos extras',
      Buffer.from(
        JSON.stringify({ c: cursor.createdAt.toISOString(), i: cursor.id, x: 1 }),
      ).toString('base64url'),
    ],
    [
      'id que não é UUID',
      Buffer.from(JSON.stringify({ c: cursor.createdAt.toISOString(), i: "1' OR 1=1" })).toString(
        'base64url',
      ),
    ],
    ['muito longo', 'a'.repeat(600)],
  ])('rejeita token %s', (_label, token) => {
    expect(() => decodePageToken(token)).toThrow(ValidationError);
  });
});
