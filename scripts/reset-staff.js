import { acceptablePassword, hashPassword } from '../src/lib/auth.js';
import { writeAudit } from '../src/lib/audit.js';
import { readPassword } from './cli-password.js';
import { connectDatabase } from '../src/database.js';

let client;
try {
  const username = process.argv[2]?.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username || '')) {
    throw new Error('Usage: npm run staff:reset -- <username>');
  }
  const password = await readPassword();
  if (!acceptablePassword(password)) throw new Error('Use at least 12 characters and at most 72 UTF-8 bytes.');
  const db = await connectDatabase();
  client = db.client;
  const passwordHash = await hashPassword(password);
  await client.withSession(session => session.withTransaction(async () => {
    const account = await db.staff.findOneAndUpdate({ username, active: { $ne: false } }, {
      $set: { passwordHash, mustChangePassword: true, updatedAt: new Date() }, $inc: { authVersion: 1 },
    }, { session });
    if (!account) throw new Error('Active staff account not found.');
    await db.sessions.deleteMany({ staffId: account._id }, { session });
    await writeAudit(db.auditLogs, null, 'auth.password_reset', account._id, session);
  }));
  console.log('Password reset for ' + username + '. Existing sessions were revoked.');
} catch (error) {
  console.error(error.code ? 'Password reset failed (' + error.code + ').' : error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
