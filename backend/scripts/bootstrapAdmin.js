/**
 * Secure One-Time Initial Administrator Provisioning Script
 *
 * Usage (once local PostgreSQL is installed and schema SQL has been applied):
 *   1. Set INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL, and INITIAL_ADMIN_PASSWORD in backend/.env
 *   2. Run: npm run bootstrap:admin
 *   3. Remove INITIAL_ADMIN_PASSWORD from backend/.env immediately afterward.
 *
 * Security guarantees:
 * - Never exposed via public HTTP registration endpoints.
 * - Uses a PostgreSQL transaction with an advisory lock to prevent duplicate creation.
 * - Permanently refuses to run once any ADMIN account already exists in the users table.
 * - Hashes the password using bcrypt and writes a role_audit_logs entry atomically.
 */

import { closePool } from '../src/config/db.js';
import { provisionInitialAdmin } from '../src/services/bootstrapAdminService.js';

async function runCliBootstrap() {
  const createdAdmin = await provisionInitialAdmin({
    fullName: process.env.INITIAL_ADMIN_NAME || '',
    email: process.env.INITIAL_ADMIN_EMAIL || '',
    password: process.env.INITIAL_ADMIN_PASSWORD || '',
    reason:
      'One-time initial platform administrator provisioning via server CLI script.',
  });

  console.log('Initial administrator provisioned successfully:');
  console.log({
    id: createdAdmin.id,
    fullName: createdAdmin.fullName,
    email: createdAdmin.email,
    role: createdAdmin.role,
    createdAt: createdAdmin.createdAt,
  });
  console.log(
    'Security reminder: Clear INITIAL_ADMIN_PASSWORD from backend/.env now.'
  );
}

runCliBootstrap()
  .catch((error) => {
    console.error('Admin bootstrap failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
