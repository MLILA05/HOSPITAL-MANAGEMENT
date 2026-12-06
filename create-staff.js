import { connectDatabase, roles } from './database.js';
import { hashPassword } from './auth.js';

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
    throw new Error('Usage: npm run staff:create -- <admin|receptionist|doctor> <username> "Full name"');
  }
  const password = await readPassword();
  if (password.length < 12 || password.length > 128) {
    throw new Error('Use a password between 12 and 128 characters.');
  }
  const { client, staff } = await connectDatabase();
  try {
    await staff.insertOne({ username, name, role, passwordHash: await hashPassword(password) });
    console.log('Created staff account for ' + username);
  } finally {
    await client.close();
  }
} catch (error) {
  console.error(error.code === 11000 ? 'That username is already in use.' : error.message);
  process.exitCode = 1;
}
