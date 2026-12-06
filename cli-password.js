export async function readPassword() {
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
