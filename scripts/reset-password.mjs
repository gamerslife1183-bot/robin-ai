// Forgot your Robin password? Run on the computer (or server) where Robin runs:
//   npm run reset-password -- you@example.com
// It prints a one-time password; sign in with it and Robin asks you to choose a new one.
// Robin can keep running: it notices the change by itself.
import { resetPasswordCli, listUsersCli } from "../lib/auth.js";

const email = process.argv[2];
if (!email) {
  console.log("Usage: npm run reset-password -- you@example.com\n\nAccounts:\n  " + (listUsersCli().join("\n  ") || "(none yet)"));
  process.exit(1);
}
const r = await resetPasswordCli(email);
if (!r) {
  console.log(`No account for ${email}. Accounts:\n  ${listUsersCli().join("\n  ")}`);
  process.exit(1);
}
console.log(`\n  One-time password for ${r.email}:  ${r.temp}\n\n  Sign in with it, then Robin asks you to choose a new password.\n`);
