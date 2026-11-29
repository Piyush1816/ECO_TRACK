import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env.js';
import {
  provisionInitialAdmin,
  getBootstrapStatus,
} from '../src/services/bootstrapAdminService.js';
import { createAdminService } from '../src/services/adminServiceCore.js';
import { validateChangeUserRolePayload } from '../src/utils/adminValidators.js';
import { ROLES, ROLE_CHANGE_SOURCES } from '../src/utils/constants.js';

/**
 * In-memory PostgreSQL-compatible store exercising:
 * 1. One-time initial Admin bootstrap + permanent bootstrap lock
 * 2. Citizen registration with bcrypt password hash
 * 3. Authenticated Admin #1 promoting Citizen -> ADMIN with role_audit_logs
 * 4. Newly promoted Admin #2 logging in with their existing Citizen email & password
 *    and accessing Admin Dashboard APIs (stats + user listing)
 * 5. Preserved COLLECTION_PARTNER and RECYCLER promotion flows
 * 6. Last-active-Admin demotion & deactivation lockout protections
 */
function createMultiAdminMockDb() {
  const state = {
    users: [],
    roleAuditLogs: [],
    userStatusAuditLogs: [],
  };

  function runQuery(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized.includes('pg_advisory_xact_lock')) {
      return { rows: [] };
    }

    if (normalized.includes('COUNT(*)::int AS admin_count FROM users WHERE role = $1')) {
      const count = state.users.filter((u) => u.role === params[0]).length;
      return { rows: [{ admin_count: count }] };
    }

    if (normalized.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
      const found = state.users.filter((u) => u.email.toLowerCase() === params[0]);
      return { rows: found.map((u) => ({ id: u.id })) };
    }

    if (normalized.startsWith('INSERT INTO users')) {
      const [fullName, email, passwordHash, role] = params;
      const now = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        full_name: fullName,
        email: email.toLowerCase(),
        password_hash: passwordHash,
        role,
        phone: null,
        default_address: null,
        is_active: true,
        created_at: now,
        updated_at: now,
      };
      state.users.push(row);
      return { rows: [row] };
    }

    if (normalized.startsWith('SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at FROM users WHERE id = $1')) {
      const user = state.users.find((u) => u.id === params[0]);
      return { rows: user ? [{ ...user }] : [] };
    }

    if (normalized.startsWith('SELECT id FROM users WHERE role = $1 AND is_active = TRUE')) {
      const activeAdmins = state.users.filter((u) => u.role === params[0] && u.is_active);
      return { rows: activeAdmins.map((u) => ({ id: u.id })) };
    }

    if (normalized.startsWith('UPDATE users SET role = $1 WHERE id = $2')) {
      const [newRole, targetId] = params;
      const user = state.users.find((u) => u.id === targetId);
      if (!user) return { rows: [] };
      user.role = newRole;
      user.updated_at = new Date().toISOString();
      return { rows: [{ ...user }] };
    }

    if (normalized.startsWith('UPDATE users SET is_active = $1 WHERE id = $2')) {
      const [isActive, targetId] = params;
      const user = state.users.find((u) => u.id === targetId);
      if (!user) return { rows: [] };
      user.is_active = Boolean(isActive);
      user.updated_at = new Date().toISOString();
      return { rows: [{ ...user }] };
    }

    if (normalized.startsWith('INSERT INTO role_audit_logs')) {
      const now = new Date().toISOString();
      let entry;
      if (normalized.includes('VALUES ($1, NULL, $2, NULL, $3, $4)')) {
        entry = {
          id: crypto.randomUUID(),
          target_user_id: params[0],
          previous_role: null,
          new_role: params[1],
          changed_by: null,
          change_source: params[2],
          reason: params[3],
          created_at: now,
        };
      } else {
        entry = {
          id: crypto.randomUUID(),
          target_user_id: params[0],
          previous_role: params[1],
          new_role: params[2],
          changed_by: params[3],
          change_source: params[4],
          reason: params[5],
          created_at: now,
        };
      }
      state.roleAuditLogs.push(entry);
      return { rows: [entry] };
    }

    if (normalized.startsWith('INSERT INTO user_status_audit_logs')) {
      const entry = {
        id: crypto.randomUUID(),
        target_user_id: params[0],
        previous_is_active: params[1],
        new_is_active: params[2],
        changed_by: params[3],
        reason: params[4],
        created_at: new Date().toISOString(),
      };
      state.userStatusAuditLogs.push(entry);
      return { rows: [entry] };
    }

    if (normalized.includes('COUNT(*)::int AS total_items FROM users')) {
      return { rows: [{ total_items: state.users.length }] };
    }

    if (normalized.includes('FROM users ORDER BY created_at DESC')) {
      return { rows: state.users.map((u) => ({ ...u })) };
    }

    if (normalized.includes("COUNT(*) FILTER (WHERE role = 'ADMIN')::int AS admins")) {
      return {
        rows: [
          {
            total: state.users.length,
            citizens: state.users.filter((u) => u.role === ROLES.CITIZEN).length,
            collection_partners: state.users.filter((u) => u.role === ROLES.COLLECTION_PARTNER).length,
            recyclers: state.users.filter((u) => u.role === ROLES.RECYCLER).length,
            admins: state.users.filter((u) => u.role === ROLES.ADMIN).length,
            active: state.users.filter((u) => u.is_active).length,
            inactive: state.users.filter((u) => !u.is_active).length,
          },
        ],
      };
    }

    if (normalized.includes('FROM pickup_requests')) {
      return { rows: [{ total: 0, pending: 0, assigned: 0, collected: 0, recycled: 0, cancelled: 0 }] };
    }
    if (normalized.includes('FROM collection_records')) {
      return { rows: [{ total: 0, pending_verification: 0, verified: 0, rejected: 0 }] };
    }
    if (normalized.includes('FROM recycling_batches')) {
      return { rows: [{ total_batches: 0, received: 0, in_progress: 0, completed: 0, verified: 0, rejected: 0 }] };
    }
    if (normalized.includes('FROM epr_ledger')) {
      return {
        rows: [
          {
            total_credits_issued: 0,
            total_adjustments: 0,
            total_reversals: 0,
            credit_issued_count: 0,
            adjustment_count: 0,
            reversal_count: 0,
          },
        ],
      };
    }

    throw new Error(`Unhandled SQL in multiAdminPromotion.test.js: ${normalized}`);
  }

  const query = async (sql, params = []) => runQuery(sql, params);
  const withTransaction = async (cb) => {
    const snapshot = structuredClone(state);
    try {
      return await cb({ query });
    } catch (err) {
      state.users = snapshot.users;
      state.roleAuditLogs = snapshot.roleAuditLogs;
      state.userStatusAuditLogs = snapshot.userStatusAuditLogs;
      throw err;
    }
  };

  return { state, query, withTransaction };
}

test('Multi-admin lifecycle: bootstrap Admin #1, promote Citizen -> ADMIN, authenticate Admin #2 with existing password, access Admin dashboard, and protect last active Admin', async () => {
  const db = createMultiAdminMockDb();
  const adminService = createAdminService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  // 1. Provision initial Admin #1 via secure one-time bootstrap
  const admin1 = await provisionInitialAdmin(
    {
      fullName: 'Primary Administrator',
      email: 'admin1@ecotrack.edu',
      password: 'PrimaryAdminPassword!2026',
    },
    { withTransactionFn: db.withTransaction }
  );
  assert.equal(admin1.role, ROLES.ADMIN);

  // Confirm bootstrap is permanently disabled once 1 Admin exists
  const postBootstrapStatus = await getBootstrapStatus({
    queryFn: db.query,
    configuredSecret: 'some-valid-secret-16-plus',
  });
  assert.equal(postBootstrapStatus.adminExists, true);
  assert.equal(postBootstrapStatus.bootstrapEnabled, false);

  // 2. Register 3 Citizens with real bcrypt password hashes
  const citizen2PlainPassword = 'CitizenExistingPassword!2026';
  const citizen2Hash = await bcrypt.hash(citizen2PlainPassword, 10);
  const citizen2Insert = await db.query(
    'INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES ($1, $2, $3, $4, TRUE)',
    ['Second Admin Candidate', 'citizen2@ecotrack.edu', citizen2Hash, ROLES.CITIZEN]
  );
  const citizen2 = citizen2Insert.rows[0];

  const partnerCandidate = (
    await db.query(
      'INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES ($1, $2, $3, $4, TRUE)',
      ['Partner Candidate', 'partner@ecotrack.edu', citizen2Hash, ROLES.CITIZEN]
    )
  ).rows[0];

  const recyclerCandidate = (
    await db.query(
      'INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES ($1, $2, $3, $4, TRUE)',
      ['Recycler Candidate', 'recycler@ecotrack.edu', citizen2Hash, ROLES.CITIZEN]
    )
  ).rows[0];

  // 3. Validate role promotion payload and promote Citizen #2 -> ADMIN via Admin #1
  const validated = validateChangeUserRolePayload({
    role: 'ADMIN',
    reason: 'Approved faculty co-administrator for EcoTrack oversight',
  });
  assert.equal(validated.ok, true);
  assert.equal(validated.data.role, ROLES.ADMIN);

  const promotionResult = await adminService.changeUserRole({
    adminId: admin1.id,
    targetUserId: citizen2.id,
    newRole: validated.data.role,
    reason: validated.data.reason,
  });

  assert.equal(promotionResult.user.role, ROLES.ADMIN);
  assert.equal('password_hash' in promotionResult.user, false);
  assert.equal(promotionResult.auditLog.previousRole, ROLES.CITIZEN);
  assert.equal(promotionResult.auditLog.newRole, ROLES.ADMIN);
  assert.equal(promotionResult.auditLog.changedBy, admin1.id);
  assert.equal(promotionResult.auditLog.changeSource, ROLE_CHANGE_SOURCES.ADMIN_API);
  assert.equal(
    promotionResult.auditLog.reason,
    'Approved faculty co-administrator for EcoTrack oversight'
  );

  // 4. Verify promoted Admin #2 authenticates with their EXISTING Citizen email & password
  const storedAdmin2 = db.state.users.find((u) => u.email === 'citizen2@ecotrack.edu');
  assert.equal(await bcrypt.compare(citizen2PlainPassword, storedAdmin2.password_hash), true);

  const admin2Token = jwt.sign(
    { sub: storedAdmin2.id, role: storedAdmin2.role },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );
  const decodedAdmin2 = jwt.verify(admin2Token, env.jwt.secret);
  assert.equal(decodedAdmin2.sub, storedAdmin2.id);
  assert.equal(decodedAdmin2.role, ROLES.ADMIN);

  // Simulate DB-authoritative authMiddleware lookup + Admin Dashboard access
  const authRow = (
    await db.query(
      'SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at FROM users WHERE id = $1',
      [decodedAdmin2.sub]
    )
  ).rows[0];
  assert.equal(authRow.role, ROLES.ADMIN);
  assert.equal(authRow.is_active, true);

  const dashboardStats = await adminService.getAdminDashboardStats();
  assert.equal(dashboardStats.users.admins, 2);
  assert.equal(dashboardStats.users.citizens, 2);

  // 5. Verify newly promoted Admin #2 can promote Partner & Recycler accounts (preserved functionality)
  const partnerPromo = await adminService.changeUserRole({
    adminId: storedAdmin2.id,
    targetUserId: partnerCandidate.id,
    newRole: ROLES.COLLECTION_PARTNER,
    reason: 'Authorized partner verified by co-administrator',
  });
  assert.equal(partnerPromo.user.role, ROLES.COLLECTION_PARTNER);
  assert.equal(partnerPromo.auditLog.changedBy, storedAdmin2.id);

  const recyclerPromo = await adminService.changeUserRole({
    adminId: storedAdmin2.id,
    targetUserId: recyclerCandidate.id,
    newRole: ROLES.RECYCLER,
    reason: 'Certified recycler facility approved by co-administrator',
  });
  assert.equal(recyclerPromo.user.role, ROLES.RECYCLER);
  assert.equal(recyclerPromo.auditLog.changedBy, storedAdmin2.id);

  // 6. Verify Admin #2 can demote Admin #1 while 2 active Admins exist,
  //    then confirm the remaining sole active Admin (#2) cannot be demoted or deactivated
  const demoteAdmin1 = await adminService.changeUserRole({
    adminId: storedAdmin2.id,
    targetUserId: admin1.id,
    newRole: ROLES.CITIZEN,
    reason: 'Admin #1 rotated off administrative duties',
  });
  assert.equal(demoteAdmin1.user.role, ROLES.CITIZEN);
  assert.equal(demoteAdmin1.auditLog.previousRole, ROLES.ADMIN);
  assert.equal(demoteAdmin1.auditLog.newRole, ROLES.CITIZEN);
  assert.equal(demoteAdmin1.auditLog.changedBy, storedAdmin2.id);

  // Admin #2 cannot demote or deactivate themselves (403)
  await assert.rejects(
    () =>
      adminService.changeUserRole({
        adminId: storedAdmin2.id,
        targetUserId: storedAdmin2.id,
        newRole: ROLES.CITIZEN,
        reason: 'Self demotion attempt must fail',
      }),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () =>
      adminService.changeUserStatus({
        adminId: storedAdmin2.id,
        targetUserId: storedAdmin2.id,
        isActive: false,
        reason: 'Self deactivation attempt must fail',
      }),
    (err) => err.statusCode === 403
  );

  // Even another caller ID cannot demote or deactivate the last active Admin (409)
  await assert.rejects(
    () =>
      adminService.changeUserRole({
        adminId: admin1.id,
        targetUserId: storedAdmin2.id,
        newRole: ROLES.CITIZEN,
        reason: 'Attempt to remove last active admin',
      }),
    (err) => err.statusCode === 409 && /last active platform administrator/i.test(err.message)
  );
  await assert.rejects(
    () =>
      adminService.changeUserStatus({
        adminId: admin1.id,
        targetUserId: storedAdmin2.id,
        isActive: false,
        reason: 'Attempt to deactivate last active admin',
      }),
    (err) => err.statusCode === 409 && /last active platform administrator/i.test(err.message)
  );

  // Confirm all 5 role events (1 bootstrap + 4 admin API role changes) are audited
  assert.equal(db.state.roleAuditLogs.length, 5);
  assert.equal(db.state.roleAuditLogs[0].change_source, ROLE_CHANGE_SOURCES.INITIAL_BOOTSTRAP);
  assert.equal(db.state.roleAuditLogs[1].new_role, ROLES.ADMIN);
  assert.equal(db.state.roleAuditLogs[1].changed_by, admin1.id);
});
