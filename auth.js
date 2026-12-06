import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
export const token = () => randomBytes(32).toString('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await deriveKey(password, salt, 64);
  return [salt, hash.toString('hex')].join('$');
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = (stored || '00000000000000000000000000000000$' + '0'.repeat(128)).split('$');
  const expected = Buffer.from(hash, 'hex');
  const actual = await deriveKey(password, salt, 64);
  return timingSafeEqual(actual, expected) && Boolean(stored);
}
