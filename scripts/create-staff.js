import { connectDatabase, roles } from '../src/database.js';
import { acceptablePassword, hashPassword } from '../src/lib/auth.js';
import { readPassword } from './cli-password.js';

const [, , role, rawUsername, ...nameParts] = process.argv;
const username = rawUsername?.trim().toLowerCase();
const name = nameParts.join(' ').trim();


try {
  if (!roles.includes(role) || !/^[a-z0-9._-]{3,40}$/.test(username || '') || !name || name.length > 100) {
    throw new Error('Usage: npm run staff:create -- <role> <username> "Full name"');
  }
  const password = await readPassword();
  if (!acceptablePassword(password)) {
    throw new Error('Use a password of at least 12 characters and at most 72 UTF-8 bytes.');
  }
  const { client, staff } = await connectDatabase();
  try {
    await staff.insertOne({ username, name, roles: [role], active: true, authVersion: 0, createdAt: new Date(), passwordHash: await hashPassword(password) });
    console.log('Created staff account for ' + username);
  } finally {
    await client.close();
  }
} catch (error) {
  console.error(error.code === 11000 ? 'That username is already in use.' : error.message);
  process.exitCode = 1;
}
