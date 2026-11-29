import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import {
  isBootstrapSecretConfigured,
  verifyBootstrapSecret,
  validateBootstrapAdminInput,
  getBootstrapStatus,
  provisionInitialAdmin,
  ADMIN_BOOTSTRAP_LOCK_KEY,
} from '../src/services/bootstrapAdminService.js';
import { ROLES, ROLE_CHANGE_SOURCES } from '../src/utils/constants.js';

test('Bootstrap secret verification enforces minimum length and constant-time match', () => {
  assert.equal(isBootstrapSecretConfigured(''), false);
  assert.equal(isBootstrapSecretConfigured('too-short'), false);
  assert.equal(isBootstrapSecretConfigured('this-is-a-strong-16plus-secret'), true);

  const secret = 'ecoTrack-bootstrap-secret-2026!';
  assert.equal(verifyBootstrapSecret(secret, secret), true);
  assert.equal(verifyBootstrapSecret('wrong-secret-value-here', secret), false);
  assert.equal(verifyBootstrapSecret('', secret), false);
  assert.equal(verifyBootstrapSecret(secret, 'short'), false);
});

test('Bootstrap input validation requires strong 12+ character admin password', () => {
  const weak = validateBootstrapAdminInput({
    fullName: 'A',
    email: 'not-an-email',
    password: 'shortpassword',
  });
  assert.ok(weak.fullName);
  assert.ok(weak.email);
  assert.equal(weak.password, undefined); // 13 chars is valid

  const tooShortPass = validateBootstrapAdminInput({
    fullName: 'Admin User',
    email: 'admin@ecotrack.edu',
    password: 'Password1!',
  });
  assert.ok(tooShortPass.password);

  const valid = validateBootstrapAdminInput({
    fullName: 'Platform Admin',
    email: 'admin@ecotrack.edu',
    password: 'StrongAdminPassword!2026',
  });
  assert.deepEqual(valid, {});
});

test('getBootstrapStatus disables bootstrap when secret is unset or admin already exists', async () => {
  const noSecretStatus = await getBootstrapStatus({
    queryFn: async () => ({ rows: [{ admin_count: 0 }] }),
    configuredSecret: '',
  });
  assert.equal(noSecretStatus.adminExists, false);
  assert.equal(noSecretStatus.bootstrapSecretConfigured, false);
  assert.equal(noSecretStatus.bootstrapEnabled, false);

  const readyStatus = await getBootstrapStatus({
    queryFn: async () => ({ rows: [{ admin_count: 0 }] }),
    configuredSecret: 'valid-secret-at-least-16-chars',
  });
  assert.equal(readyStatus.adminExists, false);
  assert.equal(readyStatus.bootstrapSecretConfigured, true);
  assert.equal(readyStatus.bootstrapEnabled, true);

  const lockedStatus = await getBootstrapStatus({
    queryFn: async () => ({ rows: [{ admin_count: 1 }] }),
    configuredSecret: 'valid-secret-at-least-16-chars',
  });
  assert.equal(lockedStatus.adminExists, true);
  assert.equal(lockedStatus.bootstrapEnabled, false);
  assert.match(lockedStatus.lockedReason, /permanently disabled/i);
});

test('provisionInitialAdmin creates exactly one bcrypt-hashed ADMIN with audit log and blocks duplicates', async () => {
  const state = {
    users: [],
    auditLogs: [],
    advisoryLocks: [],
  };

  const mockWithTransaction = async (cb) => {
    const client = {
      async query(sql, params = []) {
        if (sql.includes('pg_advisory_xact_lock')) {
          state.advisoryLocks.push(params[0]);
          return { rows: [] };
        }
        if (sql.includes('COUNT(*)::int AS admin_count')) {
          const count = state.users.filter((u) => u.role === ROLES.ADMIN).length;
          return { rows: [{ admin_count: count }] };
        }
        if (sql.includes('SELECT id FROM users WHERE LOWER(email)')) {
          const found = state.users.filter((u) => u.email === params[0]);
          return { rows: found.map((u) => ({ id: u.id })) };
        }
        if (sql.includes('INSERT INTO users')) {
          const [fullName, email, passwordHash, role] = params;
          const row = {
            id: '11111111-1111-4111-8111-111111111111',
            full_name: fullName,
            email,
            password_hash: passwordHash,
            role,
            phone: null,
            default_address: null,
            is_active: true,
            created_at: '2026-11-29T00:00:00.000Z',
            updated_at: '2026-11-29T00:00:00.000Z',
          };
          state.users.push(row);
          return { rows: [row] };
        }
        if (sql.includes('INSERT INTO role_audit_logs')) {
          state.auditLogs.push({
            target_user_id: params[0],
            new_role: params[1],
            change_source: params[2],
            reason: params[3],
          });
          return { rows: [] };
        }
        throw new Error(`Unexpected SQL: ${sql}`);
      },
    };
    return cb(client);
  };

  const plainPassword = 'VeryStrongAdminPassword!2026';
  const created = await provisionInitialAdmin(
    {
      fullName: 'EcoTrack Lead Admin',
      email: 'Admin@EcoTrack.edu',
      password: plainPassword,
    },
    { withTransactionFn: mockWithTransaction }
  );

  // Verify advisory lock acquired
  assert.deepEqual(state.advisoryLocks, [ADMIN_BOOTSTRAP_LOCK_KEY]);

  // Verify safe response never returns password or hash
  assert.equal(created.role, ROLES.ADMIN);
  assert.equal(created.email, 'admin@ecotrack.edu');
  assert.equal('password' in created, false);
  assert.equal('password_hash' in created, false);
  assert.equal('passwordHash' in created, false);

  // Verify bcrypt hash stored in DB
  assert.equal(state.users.length, 1);
  assert.notEqual(state.users[0].password_hash, plainPassword);
  assert.equal(await bcrypt.compare(plainPassword, state.users[0].password_hash), true);

  // Verify role_audit_logs recorded with INITIAL_BOOTSTRAP
  assert.equal(state.auditLogs.length, 1);
  assert.equal(state.auditLogs[0].new_role, ROLES.ADMIN);
  assert.equal(state.auditLogs[0].change_source, ROLE_CHANGE_SOURCES.INITIAL_BOOTSTRAP);

  // Verify second bootstrap attempt is permanently rejected with 409
  await assert.rejects(
    () =>
      provisionInitialAdmin(
        {
          fullName: 'Second Admin Attempt',
          email: 'second@ecotrack.edu',
          password: 'AnotherStrongPassword!2026',
        },
        { withTransactionFn: mockWithTransaction }
      ),
    (err) => err.statusCode === 409 && /permanently locked/i.test(err.message)
  );
});
