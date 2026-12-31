import type { IncomingMessage } from 'node:http';

export const BODY_LIMIT_BYTES = 256 * 1024;

export class BodyTooLargeError extends Error {
  readonly limit: number;
  constructor(limit: number) {
    super(`request body exceeds ${limit} bytes`);
    this.name = 'BodyTooLargeError';
    this.limit = limit;
  }
}

export function readBodyCapped(
  req: IncomingMessage,
  limit: number = BODY_LIMIT_BYTES,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    req.on('data', (c: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
      size += buf.length;
      if (size > limit) {
        finish(() => {
          req.pause();
          reject(new BodyTooLargeError(limit));
        });
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => finish(() => resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', (e) => finish(() => reject(e)));
  });
}
