import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';

const deriveKey = promisify(scrypt);
const legacyHash = /^[a-f0-9]{32}\$[a-f0-9]{128}$/;
const dummyHash = '$2b$12$8z6GVznRNIYCjIYqSoQGdeikucpzH/nb5tVQiYzvgYsaOvv6r.01u';
export const token = () => randomBytes(32).toString('hex');

export function acceptablePassword(password) {
  return typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password) <= 72;
}

export function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password, stored) {
  if (legacyHash.test(stored || '')) {
    const [salt, hash] = stored.split('$');
    const actual = await deriveKey(password, salt, 64);
    return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
  }
  if (Buffer.byteLength(password) > 72) return false;
  const valid = await bcrypt.compare(password, stored || dummyHash);
  return valid && Boolean(stored);
}
