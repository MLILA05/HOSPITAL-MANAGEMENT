import { connectDatabase, roles } from './database.js';
import { acceptablePassword, hashPassword } from './auth.js';

const [, , role, rawUsername, ...nameParts] = process.argv;
const username = rawUsername?.trim().toLowerCase();
const name = nameParts.join(' ').trim();

async function readPassword() {
  if (!process.stdin.isTTY) {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    return input.trimEnd();
  }

  process.stderr.write('Password (hidden, at least 12 characters): ');
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  let password = '';
  try {
    for await (const chunk of process.stdin) {
      for (const character of chunk) {
        if (character === '\x03') throw new Error('Cancelled.');
        if (character === '\r' || character === '\n') return password;
        if (character === '\x7f' || character === '\b') password = password.slice(0, -1);
        else password += character;
      }
    }
    return password;
  } finally {
    process.stderr.write('\n');
    process.stdin.setRawMode(false);
  }
}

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
