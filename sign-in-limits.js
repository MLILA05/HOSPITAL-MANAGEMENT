import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

const interval = 15 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');

async function consume(collection, key, maximum, now) {
  const expiresAt = new Date((Math.floor(now / interval) + 1) * interval);
  const _id = digest(key + '\0' + expiresAt.valueOf());
  let result;
  try {
    result = await collection.findOneAndUpdate({ _id }, {
      $inc: { count: 1 }, $setOnInsert: { expiresAt },
    }, { upsert: true, returnDocument: 'after' });
  } catch (error) {
    if (error.code !== 11000) throw error;
    result = await collection.findOneAndUpdate({ _id }, { $inc: { count: 1 } }, { returnDocument: 'after' });
  }
  return result.count > maximum ? Math.max(1, Math.ceil((expiresAt.valueOf() - now) / 1000)) : null;
}

export async function limitSignIn(limits, req, username, now = Date.now()) {
  const forwarded = process.env.VERCEL === '1' ? req.get('x-vercel-forwarded-for') : undefined;
  const address = forwarded && isIP(forwarded) ? forwarded : req.socket.remoteAddress || 'unknown';
  const wait = await consume(limits, 'ip:' + address, 120, now);
  if (wait || !/^[a-z0-9._-]{3,40}$/.test(username)) return wait;
  return consume(limits, 'account:' + username, 16, now);
}
