import { z } from 'zod';
import { ValidationError } from '../errors/app-errors.js';

/** Cursor de paginação keyset (ordenação estável por `createdAt DESC, id DESC`). */
export interface PageCursor {
  readonly createdAt: Date;
  readonly id: string;
}

const MAX_TOKEN_LENGTH = 512;

const cursorSchema = z.strictObject({
  c: z.iso.datetime(),
  i: z.uuid(),
});

/** Token opaco (base64url) — o cliente apenas devolve o que recebeu. */
export function encodePageToken(cursor: PageCursor): string {
  return Buffer.from(
    JSON.stringify({ c: cursor.createdAt.toISOString(), i: cursor.id }),
    'utf8',
  ).toString('base64url');
}

const invalidToken = () =>
  new ValidationError([{ field: 'pageToken', description: 'token de página inválido' }]);

export function decodePageToken(token: string): PageCursor {
  if (token.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) throw invalidToken();

  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    throw invalidToken();
  }

  const parsed = cursorSchema.safeParse(raw);
  if (!parsed.success) throw invalidToken();
  return { createdAt: new Date(parsed.data.c), id: parsed.data.i };
}
