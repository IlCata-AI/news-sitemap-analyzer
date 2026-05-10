#!/usr/bin/env node
// Usage: node scripts/create-user.mjs your@email.com yourpassword
import bcrypt from "bcryptjs";

const [email, password] = process.argv.slice(2);

if (!email || !password) {
  console.error("Usage: node scripts/create-user.mjs <email> <password>");
  process.exit(1);
}

const hash = bcrypt.hashSync(password, 12);
const safeEmail = email.replace(/'/g, "''");
console.log("\nRun this SQL to create the user:\n");
console.log(`INSERT INTO users (email, password_hash) VALUES ('${safeEmail}', '${hash}');`);
