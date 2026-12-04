import { openDb } from '../apps/server/src/db.ts';
import { hashPassword } from '../apps/server/src/auth.ts';

const password = process.argv[2];
if (!password || password.length < 8) {
  console.error('Usage: npx tsx scripts/set-admin-password.ts <new-password>');
  process.exit(1);
}

const db = await openDb();
try {
  const users = await db.query<{ id: number; email: string; name: string; role: string }>('SELECT id, email, name, role FROM users ORDER BY id');
  if (!users.length) {
    console.log('No users found. Start the app and sign up instead.');
    process.exit(0);
  }
  console.log('Users in database:');
  users.forEach((u) => console.log(`  ${u.id}: ${u.email} (${u.name}, ${u.role})`));

  const admin = users.find((u) => u.role === 'admin') ?? users[0];
  await db.query('UPDATE users SET pw_hash=$1 WHERE id=$2', [hashPassword(password), admin.id]);
  console.log(`\nPassword for ${admin.email} has been reset to: ${password}`);
} finally {
  await db.close();
}
