import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateAdminPickupsQuery,
  validateAssignPickupPayload,
  validateAdminCollectionsQuery,
  validateAdminReviewPayload,
  validateAdminBatchesQuery,
  validateAdminUsersQuery,
  validateChangeUserRolePayload,
  validateChangeUserStatusPayload,
} from '../src/utils/adminValidators.js';
import { isValidUuid } from '../src/utils/validators.js';
import {
  ROLES,
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  RECYCLING_BATCH_STATUSES,
  ROLE_CHANGE_SOURCES,
} from '../src/utils/constants.js';
import {
  createAdminService,
  formatDashboardStats,
} from '../src/services/adminServiceCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

const IDS = {
  admin1: '11111111-1111-4111-8111-111111111111',
  admin2: '22222222-2222-4222-8222-222222222222',
  citizen1: '33333333-3333-4333-8333-333333333333',
  partner1: '44444444-4444-4444-8444-444444444444',
  partner2: '55555555-5555-4555-8555-555555555555',
  partnerInactive: '66666666-6666-4666-8666-666666666666',
  recycler1: '77777777-7777-4777-8777-777777777777',
  category1: '88888888-8888-4888-8888-888888888888',
  pickupPending: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  pickupAssigned: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  pickupCollected: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  pickupCancelled: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  pickupRecycled: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
  collectionPending: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  collectionVerified: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  collectionSelfPartner: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
  batchCompleted: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  batchInProgress: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
  batchUnverifiedItem: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  batchBadWeight: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
  batchSelfRecycler: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc5',
  missingUuid: '99999999-9999-4999-8999-999999999999',
};

function createSeedState() {
  const now = '2026-11-28T10:00:00.000Z';
  return {
    users: [
      {
        id: IDS.admin1,
        full_name: 'Primary Admin',
        email: 'admin1@ecotrack.local',
        password_hash: '$2b$12$neverexposedhash',
        role: ROLES.ADMIN,
        phone: null,
        default_address: null,
        is_active: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.citizen1,
        full_name: 'Maya Citizen',
        email: 'maya@ecotrack.local',
        password_hash: '$2b$12$neverexposedhash',
        role: ROLES.CITIZEN,
        phone: '+1-555-0101',
        default_address: '101 Green St',
        is_active: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.partner1,
        full_name: 'GreenHaul Partner 1',
        email: 'partner1@ecotrack.local',
        password_hash: '$2b$12$neverexposedhash',
        role: ROLES.COLLECTION_PARTNER,
        phone: '+1-555-0201',
        default_address: null,
        is_active: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.partner2,
        full_name: 'EcoVan Partner 2',
        email: 'partner2@ecotrack.local',
        password_hash: '$2b$12$neverexposedhash',
        role: ROLES.COLLECTION_PARTNER,
        phone: '+1-555-0202',
        default_address: null,
        is_active: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.partnerInactive,
        full_name: 'Inactive Partner',
        email: 'inactive.partner@ecotrack.local',
        password_hash: '$2b$12$neverexposedhash',
        role: ROLES.COLLECTION_PARTNER,
        phone: null,
        default_address: null,
        is_active: false,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.recycler1,
        full_name: 'NovaCycle Facility',
        email: 'recycler1@ecotrack.local',
        password_hash: '$2b$12$neverexposedhash',
        role: ROLES.RECYCLER,
        phone: null,
        default_address: null,
        is_active: true,
        created_at: now,
        updated_at: now,
      },
    ],
    categories: [
      {
        id: IDS.category1,
        code: 'IT_LAPTOPS',
        name: 'Laptops & Computers',
        is_active: true,
      },
    ],
    pickups: [
      {
        id: IDS.pickupPending,
        request_code: 'ECO-2026-0001',
        citizen_id: IDS.citizen1,
        category_id: IDS.category1,
        items_summary: '2 laptops and chargers',
        estimated_weight_kg: 6.5,
        pickup_address: '101 Green St',
        preferred_pickup_date: '2026-12-05',
        status: PICKUP_STATUSES.PENDING,
        assigned_partner_id: null,
        partner_accepted_at: null,
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.pickupAssigned,
        request_code: 'ECO-2026-0002',
        citizen_id: IDS.citizen1,
        category_id: IDS.category1,
        items_summary: 'Office monitors',
        estimated_weight_kg: 12.0,
        pickup_address: '202 Pine Ave',
        preferred_pickup_date: '2026-12-06',
        status: PICKUP_STATUSES.ASSIGNED,
        assigned_partner_id: IDS.partner1,
        partner_accepted_at: '2026-11-28T11:00:00.000Z',
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.pickupCollected,
        request_code: 'ECO-2026-0003',
        citizen_id: IDS.citizen1,
        category_id: IDS.category1,
        items_summary: 'Desktop towers',
        estimated_weight_kg: 18.0,
        pickup_address: '303 Oak Blvd',
        preferred_pickup_date: '2026-12-01',
        status: PICKUP_STATUSES.COLLECTED,
        assigned_partner_id: IDS.partner1,
        partner_accepted_at: '2026-11-27T09:00:00.000Z',
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.pickupCancelled,
        request_code: 'ECO-2026-0004',
        citizen_id: IDS.citizen1,
        category_id: IDS.category1,
        items_summary: 'Old router',
        estimated_weight_kg: 1.2,
        pickup_address: '404 Elm St',
        preferred_pickup_date: '2026-12-02',
        status: PICKUP_STATUSES.CANCELLED,
        assigned_partner_id: null,
        partner_accepted_at: null,
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.pickupRecycled,
        request_code: 'ECO-2026-0005',
        citizen_id: IDS.citizen1,
        category_id: IDS.category1,
        items_summary: 'Server rack parts',
        estimated_weight_kg: 25.0,
        pickup_address: '505 Maple Rd',
        preferred_pickup_date: '2026-11-20',
        status: PICKUP_STATUSES.RECYCLED,
        assigned_partner_id: IDS.partner1,
        partner_accepted_at: '2026-11-19T09:00:00.000Z',
        notes: null,
        created_at: now,
        updated_at: now,
      },
    ],
    assignmentLogs: [],
    collections: [
      {
        id: IDS.collectionPending,
        pickup_request_id: IDS.pickupCollected,
        collection_partner_id: IDS.partner1,
        actual_weight_kg: 17.5,
        collection_date: '2026-11-28T08:00:00.000Z',
        verification_status: COLLECTION_VERIFICATION_STATUSES.PENDING,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: 'Weighed at curb',
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.collectionVerified,
        pickup_request_id: IDS.pickupRecycled,
        collection_partner_id: IDS.partner1,
        actual_weight_kg: 24.0,
        collection_date: '2026-11-21T08:00:00.000Z',
        verification_status: COLLECTION_VERIFICATION_STATUSES.VERIFIED,
        verified_by: IDS.admin1,
        verified_at: '2026-11-22T09:00:00.000Z',
        review_reason: 'Scale ticket verified against manifest.',
        notes: 'Verified load',
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.collectionSelfPartner,
        pickup_request_id: IDS.pickupAssigned,
        collection_partner_id: IDS.admin1,
        actual_weight_kg: 10.0,
        collection_date: '2026-11-28T08:30:00.000Z',
        verification_status: COLLECTION_VERIFICATION_STATUSES.PENDING,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: 'Self-partner edge case',
        created_at: now,
        updated_at: now,
      },
    ],
    batches: [
      {
        id: IDS.batchCompleted,
        batch_code: 'RCB-2026-0001',
        recycler_id: IDS.recycler1,
        received_date: '2026-11-23T08:00:00.000Z',
        processed_date: '2026-11-25T16:00:00.000Z',
        total_input_weight_kg: 24.0,
        recovered_weight_kg: 20.5,
        residue_weight_kg: 3.0,
        processing_method: 'Mechanical dismantling',
        status: RECYCLING_BATCH_STATUSES.COMPLETED,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: 'Ready for audit',
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.batchInProgress,
        batch_code: 'RCB-2026-0002',
        recycler_id: IDS.recycler1,
        received_date: '2026-11-24T08:00:00.000Z',
        processed_date: null,
        total_input_weight_kg: 24.0,
        recovered_weight_kg: 0,
        residue_weight_kg: 0,
        processing_method: 'Sorting',
        status: RECYCLING_BATCH_STATUSES.IN_PROGRESS,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.batchUnverifiedItem,
        batch_code: 'RCB-2026-0003',
        recycler_id: IDS.recycler1,
        received_date: '2026-11-24T08:00:00.000Z',
        processed_date: '2026-11-25T12:00:00.000Z',
        total_input_weight_kg: 17.5,
        recovered_weight_kg: 15.0,
        residue_weight_kg: 2.0,
        processing_method: 'Shredding',
        status: RECYCLING_BATCH_STATUSES.COMPLETED,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.batchBadWeight,
        batch_code: 'RCB-2026-0004',
        recycler_id: IDS.recycler1,
        received_date: '2026-11-24T08:00:00.000Z',
        processed_date: '2026-11-25T12:00:00.000Z',
        total_input_weight_kg: 24.0,
        recovered_weight_kg: 22.0,
        residue_weight_kg: 5.0,
        processing_method: 'Smelting',
        status: RECYCLING_BATCH_STATUSES.COMPLETED,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: IDS.batchSelfRecycler,
        batch_code: 'RCB-2026-0005',
        recycler_id: IDS.admin1,
        received_date: '2026-11-24T08:00:00.000Z',
        processed_date: '2026-11-25T12:00:00.000Z',
        total_input_weight_kg: 24.0,
        recovered_weight_kg: 20.0,
        residue_weight_kg: 3.0,
        processing_method: 'Manual sorting',
        status: RECYCLING_BATCH_STATUSES.COMPLETED,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes: null,
        created_at: now,
        updated_at: now,
      },
    ],
    batchItems: [
      {
        id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
        recycling_batch_id: IDS.batchCompleted,
        collection_record_id: IDS.collectionVerified,
        allocated_weight_kg: 24.0,
        created_at: now,
      },
      {
        id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
        recycling_batch_id: IDS.batchUnverifiedItem,
        collection_record_id: IDS.collectionPending,
        allocated_weight_kg: 17.5,
        created_at: now,
      },
      {
        id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd3',
        recycling_batch_id: IDS.batchBadWeight,
        collection_record_id: IDS.collectionVerified,
        allocated_weight_kg: 24.0,
        created_at: now,
      },
      {
        id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4',
        recycling_batch_id: IDS.batchSelfRecycler,
        collection_record_id: IDS.collectionVerified,
        allocated_weight_kg: 24.0,
        created_at: now,
      },
    ],
    eprLedger: [
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
        recycling_batch_id: IDS.batchCompleted,
        entry_type: 'CREDIT_ISSUED',
        credit_amount: 100.5,
      },
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
        recycling_batch_id: IDS.batchCompleted,
        entry_type: 'ADJUSTMENT',
        credit_amount: -10.25,
      },
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
        recycling_batch_id: IDS.batchCompleted,
        entry_type: 'REVERSAL',
        credit_amount: 20.0,
      },
    ],
    roleAuditLogs: [],
    userStatusAuditLogs: [],
  };
}

/**
 * In-memory PostgreSQL query router supporting transactional rollback
 * for testing createAdminService() without a live PostgreSQL server.
 */
function createMockDb(initialState = createSeedState()) {
  let state = structuredClone(initialState);
  let seq = 1;
  const nextId = () => `f0000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  function hydratePickup(p) {
    const cat = state.categories.find((c) => c.id === p.category_id);
    const citizen = state.users.find((u) => u.id === p.citizen_id);
    const partner = p.assigned_partner_id
      ? state.users.find((u) => u.id === p.assigned_partner_id)
      : null;
    const cr = state.collections.find((c) => c.pickup_request_id === p.id);
    return {
      ...p,
      category_code: cat.code,
      category_name: cat.name,
      citizen_name: citizen.full_name,
      citizen_email: citizen.email,
      citizen_phone: citizen.phone,
      assigned_partner_name: partner?.full_name ?? null,
      assigned_partner_email: partner?.email ?? null,
      collection_record_id: cr?.id ?? null,
      actual_weight_kg: cr?.actual_weight_kg ?? null,
      collection_verification_status: cr?.verification_status ?? null,
    };
  }

  function hydrateCollection(cr) {
    const partner = state.users.find((u) => u.id === cr.collection_partner_id);
    const pickup = state.pickups.find((p) => p.id === cr.pickup_request_id);
    const cat = state.categories.find((c) => c.id === pickup.category_id);
    const citizen = state.users.find((u) => u.id === pickup.citizen_id);
    const verifier = cr.verified_by
      ? state.users.find((u) => u.id === cr.verified_by)
      : null;
    return {
      ...cr,
      verified_by_name: verifier?.full_name ?? null,
      partner_name: partner.full_name,
      partner_email: partner.email,
      pickup_request_code: pickup.request_code,
      pickup_status: pickup.status,
      items_summary: pickup.items_summary,
      estimated_weight_kg: pickup.estimated_weight_kg,
      pickup_address: pickup.pickup_address,
      preferred_pickup_date: pickup.preferred_pickup_date,
      category_id: cat.id,
      category_code: cat.code,
      category_name: cat.name,
      citizen_id: citizen.id,
      citizen_name: citizen.full_name,
      citizen_email: citizen.email,
    };
  }

  function hydrateBatch(b) {
    const recycler = state.users.find((u) => u.id === b.recycler_id);
    const verifier = b.verified_by
      ? state.users.find((u) => u.id === b.verified_by)
      : null;
    const items = state.batchItems.filter((i) => i.recycling_batch_id === b.id);
    const verifiedItems = items.filter((i) => {
      const cr = state.collections.find((c) => c.id === i.collection_record_id);
      return cr?.verification_status === COLLECTION_VERIFICATION_STATUSES.VERIFIED;
    });
    const hasEpr = state.eprLedger.some(
      (e) => e.recycling_batch_id === b.id && e.entry_type === 'CREDIT_ISSUED'
    );
    return {
      ...b,
      recycler_name: recycler.full_name,
      recycler_email: recycler.email,
      verified_by_name: verifier?.full_name ?? null,
      item_count: items.length,
      verified_item_count: verifiedItems.length,
      has_epr_credit_issued: hasEpr,
    };
  }

  async function executeQuery(sql, params = []) {
    const norm = sql.replace(/\s+/g, ' ').trim();

    // --- Dashboard aggregate queries ---
    if (norm.includes('AS collection_partners') && norm.includes('FROM users')) {
      return {
        rows: [
          {
            total: state.users.length,
            citizens: state.users.filter((u) => u.role === ROLES.CITIZEN).length,
            collection_partners: state.users.filter(
              (u) => u.role === ROLES.COLLECTION_PARTNER
            ).length,
            recyclers: state.users.filter((u) => u.role === ROLES.RECYCLER).length,
            admins: state.users.filter((u) => u.role === ROLES.ADMIN).length,
            active: state.users.filter((u) => u.is_active).length,
            inactive: state.users.filter((u) => !u.is_active).length,
          },
        ],
      };
    }

    if (norm.includes('AS cancelled') && norm.includes('FROM pickup_requests')) {
      return {
        rows: [
          {
            total: state.pickups.length,
            pending: state.pickups.filter((p) => p.status === PICKUP_STATUSES.PENDING)
              .length,
            assigned: state.pickups.filter((p) => p.status === PICKUP_STATUSES.ASSIGNED)
              .length,
            collected: state.pickups.filter((p) => p.status === PICKUP_STATUSES.COLLECTED)
              .length,
            recycled: state.pickups.filter((p) => p.status === PICKUP_STATUSES.RECYCLED)
              .length,
            cancelled: state.pickups.filter((p) => p.status === PICKUP_STATUSES.CANCELLED)
              .length,
          },
        ],
      };
    }

    if (norm.includes('AS pending_verification') && norm.includes('FROM collection_records')) {
      return {
        rows: [
          {
            total: state.collections.length,
            pending_verification: state.collections.filter(
              (c) => c.verification_status === COLLECTION_VERIFICATION_STATUSES.PENDING
            ).length,
            verified: state.collections.filter(
              (c) => c.verification_status === COLLECTION_VERIFICATION_STATUSES.VERIFIED
            ).length,
            rejected: state.collections.filter(
              (c) => c.verification_status === COLLECTION_VERIFICATION_STATUSES.REJECTED
            ).length,
          },
        ],
      };
    }

    if (norm.includes('AS total_batches') && norm.includes('FROM recycling_batches')) {
      return {
        rows: [
          {
            total_batches: state.batches.length,
            received: state.batches.filter(
              (b) => b.status === RECYCLING_BATCH_STATUSES.RECEIVED
            ).length,
            in_progress: state.batches.filter(
              (b) => b.status === RECYCLING_BATCH_STATUSES.IN_PROGRESS
            ).length,
            completed: state.batches.filter(
              (b) => b.status === RECYCLING_BATCH_STATUSES.COMPLETED
            ).length,
            verified: state.batches.filter(
              (b) => b.status === RECYCLING_BATCH_STATUSES.VERIFIED
            ).length,
            rejected: state.batches.filter(
              (b) => b.status === RECYCLING_BATCH_STATUSES.REJECTED
            ).length,
          },
        ],
      };
    }

    if (norm.includes('AS total_credits_issued') && norm.includes('FROM epr_ledger')) {
      const issued = state.eprLedger.filter((e) => e.entry_type === 'CREDIT_ISSUED');
      const adjustments = state.eprLedger.filter((e) => e.entry_type === 'ADJUSTMENT');
      const reversals = state.eprLedger.filter((e) => e.entry_type === 'REVERSAL');
      return {
        rows: [
          {
            total_credits_issued: issued.reduce((s, e) => s + Number(e.credit_amount), 0),
            total_adjustments: adjustments.reduce((s, e) => s + Number(e.credit_amount), 0),
            total_reversals: reversals.reduce((s, e) => s + Number(e.credit_amount), 0),
            credit_issued_count: issued.length,
            adjustment_count: adjustments.length,
            reversal_count: reversals.length,
          },
        ],
      };
    }

    // --- Pickup queries ---
    if (norm.startsWith('SELECT id, request_code, status, assigned_partner_id, partner_accepted_at FROM pickup_requests')) {
      const p = state.pickups.find((x) => x.id === params[0]);
      return { rows: p ? [{ ...p }] : [] };
    }
    if (norm.startsWith('SELECT id, status, assigned_partner_id FROM pickup_requests WHERE id = $1')) {
      const p = state.pickups.find((x) => x.id === params[0]);
      return { rows: p ? [{ ...p }] : [] };
    }
    if (norm.startsWith('SELECT id, verification_status FROM collection_records WHERE pickup_request_id = $1')) {
      const cr = state.collections.find((x) => x.pickup_request_id === params[0]);
      return { rows: cr ? [{ ...cr }] : [] };
    }
    if (norm.startsWith('UPDATE pickup_requests SET assigned_partner_id = $1, status = $2, partner_accepted_at = NULL WHERE id = $3')) {
      const p = state.pickups.find((x) => x.id === params[2]);
      p.assigned_partner_id = params[0];
      p.status = params[1];
      p.partner_accepted_at = null;
      return { rows: [] };
    }
    if (norm.startsWith('UPDATE pickup_requests SET status = $1 WHERE id = $2')) {
      const p = state.pickups.find((x) => x.id === params[1]);
      p.status = params[0];
      return { rows: [] };
    }
    if (norm.startsWith('INSERT INTO pickup_assignment_logs')) {
      state.assignmentLogs.push({
        id: nextId(),
        pickup_request_id: params[0],
        previous_partner_id: params[1],
        new_partner_id: params[2],
        assigned_by: params[3],
        reason: params[4],
        created_at: new Date().toISOString(),
      });
      return { rows: [] };
    }
    if (norm.includes('FROM pickup_assignment_logs pal')) {
      const logs = state.assignmentLogs
        .filter((l) => l.pickup_request_id === params[0])
        .slice()
        .reverse()
        .map((l) => ({
          ...l,
          previous_partner_name:
            state.users.find((u) => u.id === l.previous_partner_id)?.full_name ?? null,
          new_partner_name:
            state.users.find((u) => u.id === l.new_partner_id)?.full_name ?? null,
          assigned_by_name:
            state.users.find((u) => u.id === l.assigned_by)?.full_name ?? null,
        }));
      return { rows: logs };
    }
    if (norm.includes('FROM pickup_requests pr') && norm.includes('WHERE pr.id = $1')) {
      const p = state.pickups.find((x) => x.id === params[0]);
      return { rows: p ? [hydratePickup(p)] : [] };
    }

    // --- Collection record queries ---
    if (norm.startsWith('SELECT id, pickup_request_id, collection_partner_id, actual_weight_kg, verification_status, verified_by FROM collection_records')) {
      const cr = state.collections.find((x) => x.id === params[0]);
      return { rows: cr ? [{ ...cr }] : [] };
    }
    if (norm.startsWith('UPDATE collection_records SET verification_status = $1')) {
      const cr = state.collections.find(
        (x) => x.id === params[3] && x.verification_status === params[4]
      );
      if (cr) {
        cr.verification_status = params[0];
        cr.verified_by = params[1];
        cr.verified_at = new Date().toISOString();
        cr.review_reason = params[2];
      }
      return { rows: [] };
    }
    if (norm.includes('FROM collection_records cr') && norm.includes('WHERE cr.id = $1')) {
      const cr = state.collections.find((x) => x.id === params[0]);
      return { rows: cr ? [hydrateCollection(cr)] : [] };
    }

    // --- Recycling batch queries ---
    if (norm.startsWith('SELECT id, batch_code, recycler_id, total_input_weight_kg, recovered_weight_kg, residue_weight_kg, status, verified_by, verified_at FROM recycling_batches')) {
      const b = state.batches.find((x) => x.id === params[0]);
      return { rows: b ? [{ ...b }] : [] };
    }
    if (norm.includes('FROM recycling_batch_items rbi INNER JOIN collection_records cr') && norm.includes('FOR UPDATE OF cr')) {
      const items = state.batchItems
        .filter((i) => i.recycling_batch_id === params[0])
        .map((i) => {
          const cr = state.collections.find((c) => c.id === i.collection_record_id);
          return {
            collection_record_id: i.collection_record_id,
            allocated_weight_kg: i.allocated_weight_kg,
            actual_weight_kg: cr.actual_weight_kg,
            verification_status: cr.verification_status,
          };
        });
      return { rows: items };
    }
    if (norm.startsWith('UPDATE recycling_batches SET status = $1, verified_by = $2, verified_at = NOW(), review_reason = $3 WHERE id = $4')) {
      const b = state.batches.find((x) => x.id === params[3]);
      b.status = params[0];
      b.verified_by = params[1];
      b.verified_at = new Date().toISOString();
      b.review_reason = params[2];
      return { rows: [] };
    }
    if (norm.includes('FROM recycling_batches rb') && norm.includes('WHERE rb.id = $1')) {
      const b = state.batches.find((x) => x.id === params[0]);
      return { rows: b ? [hydrateBatch(b)] : [] };
    }
    if (norm.includes('FROM recycling_batch_items rbi') && norm.includes('WHERE rbi.recycling_batch_id = $1')) {
      const items = state.batchItems
        .filter((i) => i.recycling_batch_id === params[0])
        .map((i) => {
          const cr = state.collections.find((c) => c.id === i.collection_record_id);
          const pr = state.pickups.find((p) => p.id === cr.pickup_request_id);
          const cat = state.categories.find((c) => c.id === pr.category_id);
          return {
            id: i.id,
            collection_record_id: i.collection_record_id,
            allocated_weight_kg: i.allocated_weight_kg,
            created_at: i.created_at,
            actual_weight_kg: cr.actual_weight_kg,
            collection_date: cr.collection_date,
            verification_status: cr.verification_status,
            pickup_request_id: cr.pickup_request_id,
            pickup_request_code: pr.request_code,
            category_id: cat.id,
            category_code: cat.code,
            category_name: cat.name,
          };
        });
      return { rows: items };
    }

    // --- User & audit queries ---
    if (norm.startsWith('SELECT id, full_name, email, role, is_active FROM users WHERE id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      return { rows: u ? [{ ...u }] : [] };
    }
    if (norm.startsWith('SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at FROM users WHERE id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      return { rows: u ? [{ ...u }] : [] };
    }
    if (norm.startsWith('SELECT id FROM users WHERE role = $1 AND is_active = TRUE FOR UPDATE')) {
      const admins = state.users.filter((u) => u.role === params[0] && u.is_active);
      return { rows: admins.map((a) => ({ id: a.id })) };
    }
    if (norm.startsWith('UPDATE users SET role = $1 WHERE id = $2')) {
      const u = state.users.find((x) => x.id === params[1]);
      u.role = params[0];
      u.updated_at = new Date().toISOString();
      return {
        rows: [
          {
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            role: u.role,
            phone: u.phone,
            default_address: u.default_address,
            is_active: u.is_active,
            created_at: u.created_at,
            updated_at: u.updated_at,
          },
        ],
      };
    }
    if (norm.startsWith('INSERT INTO role_audit_logs')) {
      const entry = {
        id: nextId(),
        target_user_id: params[0],
        previous_role: params[1],
        new_role: params[2],
        changed_by: params[3],
        change_source: params[4],
        reason: params[5],
        created_at: new Date().toISOString(),
      };
      state.roleAuditLogs.push(entry);
      return { rows: [entry] };
    }
    if (norm.startsWith('UPDATE users SET is_active = $1 WHERE id = $2')) {
      const u = state.users.find((x) => x.id === params[1]);
      u.is_active = params[0];
      u.updated_at = new Date().toISOString();
      return {
        rows: [
          {
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            role: u.role,
            phone: u.phone,
            default_address: u.default_address,
            is_active: u.is_active,
            created_at: u.created_at,
            updated_at: u.updated_at,
          },
        ],
      };
    }
    if (norm.startsWith('INSERT INTO user_status_audit_logs')) {
      const entry = {
        id: nextId(),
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
    if (norm.startsWith('SELECT COUNT(*)::int AS total_items FROM users')) {
      return { rows: [{ total_items: state.users.length }] };
    }
    if (norm.startsWith('SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at FROM users')) {
      return {
        rows: state.users.map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
          role: u.role,
          phone: u.phone,
          default_address: u.default_address,
          is_active: u.is_active,
          created_at: u.created_at,
          updated_at: u.updated_at,
        })),
      };
    }

    throw new Error(`Unhandled mock SQL query: ${norm}`);
  }

  async function withTransaction(callback) {
    const snapshot = structuredClone(state);
    try {
      return await callback({ query: executeQuery });
    } catch (error) {
      state = snapshot;
      throw error;
    }
  }

  return {
    getState: () => state,
    service: createAdminService({ query: executeQuery, withTransaction }),
  };
}

// =============================================================================
// 1. RBAC, ROUTE WIRING & AUTH MIDDLEWARE SECURITY CHECKS
// =============================================================================

test('RBAC: all 12 Stage 7 admin routes enforce authenticateToken + authorizeRoles(ROLES.ADMIN)', () => {
  const routesSrc = fs.readFileSync(
    path.join(BACKEND_ROOT, 'src/routes/adminRoutes.js'),
    'utf8'
  );
  const authSrc = fs.readFileSync(
    path.join(BACKEND_ROOT, 'src/middleware/authMiddleware.js'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'src/app.js'), 'utf8');

  assert.match(appSrc, /app\.use\(['"]\/api\/v1\/admin['"],\s*adminRoutes\)/);
  assert.match(
    routesSrc,
    /const requireAdmin = \[authenticateToken,\s*authorizeRoles\(ROLES\.ADMIN\)\]/
  );

  const expectedRoutes = [
    "router.get('/pickups', ...requireAdmin, getPickups)",
    "router.patch('/pickups/:id/assign', ...requireAdmin, assignPickup)",
    "router.get('/collections', ...requireAdmin, getCollections)",
    "router.get('/collections/:id', ...requireAdmin, getCollection)",
    "router.patch('/collections/:id/review', ...requireAdmin, reviewCollection)",
    "router.get('/recycling/batches', ...requireAdmin, getRecyclingBatches)",
    "router.get('/recycling/batches/:id', ...requireAdmin, getRecyclingBatch)",
    "router.patch('/recycling/batches/:id/review', ...requireAdmin, reviewBatch)",
    "router.get('/users', ...requireAdmin, getUsers)",
    "router.patch('/users/:id/role', ...requireAdmin, updateUserRole)",
    "router.patch('/users/:id/status', ...requireAdmin, updateUserStatus)",
    "router.get('/dashboard/stats', ...requireAdmin, getDashboardStats)",
  ];

  for (const routeDecl of expectedRoutes) {
    assert.ok(routesSrc.includes(routeDecl), `Missing protected route: ${routeDecl}`);
  }

  // Verify authMiddleware re-checks PostgreSQL is_active and role on every request
  assert.match(authSrc, /if \(!user\.is_active\)[\s\S]*return res\.status\(403\)/);
  assert.match(authSrc, /if \(!allowedRoles\.includes\(req\.user\.role\)\)[\s\S]*return res\.status\(403\)/);
});

// =============================================================================
// 2. ASSIGNMENT VALIDATION & TRANSACTIONAL BUSINESS RULES
// =============================================================================

test('Assignment: admin assigns active COLLECTION_PARTNER to PENDING pickup and logs history', async () => {
  const { service, getState } = createMockDb();

  const result = await service.assignPickupToPartner({
    adminId: IDS.admin1,
    pickupId: IDS.pickupPending,
    partnerId: IDS.partner1,
    reason: 'Nearest available collection partner for downtown zone.',
  });

  assert.equal(result.reassigned, false);
  assert.equal(result.pickup.status, PICKUP_STATUSES.ASSIGNED);
  assert.equal(result.pickup.assignedPartner.id, IDS.partner1);
  assert.equal(result.pickup.partnerAcceptedAt, null);
  assert.equal(result.pickup.assignmentHistory.length, 1);
  assert.equal(result.pickup.assignmentHistory[0].previousPartnerId, null);
  assert.equal(result.pickup.assignmentHistory[0].newPartnerId, IDS.partner1);
  assert.equal(result.pickup.assignmentHistory[0].assignedBy.id, IDS.admin1);
  assert.equal(getState().assignmentLogs.length, 1);
});

test('Assignment: rejects inactive partner, non-partner citizen, invalid UUID, nonexistent pickup, and forged actor fields', async () => {
  const { service } = createMockDb();

  // Invalid UUID format
  assert.equal(isValidUuid('not-a-uuid'), false);
  const badPayload = validateAssignPickupPayload({
    partnerId: 'invalid-uuid',
    reason: 'short',
  });
  assert.equal(badPayload.ok, false);
  assert.equal(badPayload.statusCode, 400);

  // Forged admin identity rejected with 403
  const forged = validateAssignPickupPayload({
    partnerId: IDS.partner1,
    reason: 'Valid reason string',
    assignedBy: IDS.admin2,
  });
  assert.equal(forged.ok, false);
  assert.equal(forged.statusCode, 403);

  // Nonexistent pickup -> 404
  await assert.rejects(
    () =>
      service.assignPickupToPartner({
        adminId: IDS.admin1,
        pickupId: IDS.missingUuid,
        partnerId: IDS.partner1,
        reason: 'Assigning nonexistent pickup.',
      }),
    (err) => err.statusCode === 404
  );

  // Inactive partner -> 400
  await assert.rejects(
    () =>
      service.assignPickupToPartner({
        adminId: IDS.admin1,
        pickupId: IDS.pickupPending,
        partnerId: IDS.partnerInactive,
        reason: 'Attempting inactive partner assignment.',
      }),
    (err) => err.statusCode === 400 && /inactive/i.test(err.message)
  );

  // Citizen user cannot be assigned as partner -> 400
  await assert.rejects(
    () =>
      service.assignPickupToPartner({
        adminId: IDS.admin1,
        pickupId: IDS.pickupPending,
        partnerId: IDS.citizen1,
        reason: 'Attempting citizen assignment.',
      }),
    (err) => err.statusCode === 400 && /COLLECTION_PARTNER/.test(err.message)
  );
});

test('Assignment: blocks CANCELLED, COLLECTED, RECYCLED, and already-collected pickups; allows safe reassignment with history', async () => {
  // Invalid pickup states
  for (const blockedId of [IDS.pickupCancelled, IDS.pickupCollected, IDS.pickupRecycled]) {
    const { service } = createMockDb();
    await assert.rejects(
      () =>
        service.assignPickupToPartner({
          adminId: IDS.admin1,
          pickupId: blockedId,
          partnerId: IDS.partner2,
          reason: 'Attempting assignment in invalid status.',
        }),
      (err) => err.statusCode === 409
    );
  }

  // Assignment blocked when collection_records row already exists even if pickup status is ASSIGNED
  const withCollectionDb = createMockDb();
  await assert.rejects(
    () =>
      withCollectionDb.service.assignPickupToPartner({
        adminId: IDS.admin1,
        pickupId: IDS.pickupAssigned, // has collectionSelfPartner in seed
        partnerId: IDS.partner2,
        reason: 'Attempting reassignment after collection record exists.',
      }),
    (err) => err.statusCode === 409 && /collection record/i.test(err.message)
  );

  // Safe reassignment when no collection record exists preserves previous_partner_id and resets partner_accepted_at
  const reassignState = createSeedState();
  reassignState.collections = reassignState.collections.filter(
    (c) => c.pickup_request_id !== IDS.pickupAssigned
  );
  const { service: reassignService } = createMockDb(reassignState);

  const reassigned = await reassignService.assignPickupToPartner({
    adminId: IDS.admin1,
    pickupId: IDS.pickupAssigned,
    partnerId: IDS.partner2,
    reason: 'Original partner truck unavailable; reassigning to backup partner.',
  });

  assert.equal(reassigned.reassigned, true);
  assert.equal(reassigned.pickup.status, PICKUP_STATUSES.ASSIGNED);
  assert.equal(reassigned.pickup.assignedPartner.id, IDS.partner2);
  assert.equal(reassigned.pickup.partnerAcceptedAt, null);
  assert.equal(reassigned.pickup.assignmentHistory.length, 1);
  assert.equal(reassigned.pickup.assignmentHistory[0].previousPartnerId, IDS.partner1);
  assert.equal(reassigned.pickup.assignmentHistory[0].newPartnerId, IDS.partner2);
});

// =============================================================================
// 3. COLLECTION RECORD VERIFICATION
// =============================================================================

test('Collection verification: admin verifies PENDING record, rejects invalid/duplicate/self reviews, and reverts pickup on REJECTED', async () => {
  // Validator checks
  assert.equal(
    validateAdminReviewPayload({ decision: 'APPROVED', reason: 'Valid reason' }).statusCode,
    400
  );
  assert.equal(
    validateAdminReviewPayload({ decision: 'REJECTED', reason: 'no' }).statusCode,
    400
  );
  assert.equal(
    validateAdminReviewPayload({
      decision: 'VERIFIED',
      reason: 'Valid reason',
      verifiedBy: IDS.admin2,
    }).statusCode,
    403
  );

  // Verify PENDING collection record
  const verifyDb = createMockDb();
  const verified = await verifyDb.service.reviewCollectionRecord({
    adminId: IDS.admin1,
    collectionId: IDS.collectionPending,
    decision: 'VERIFIED',
    reason: 'Weighbridge receipt matches collected e-waste load.',
  });
  assert.equal(verified.verificationStatus, COLLECTION_VERIFICATION_STATUSES.VERIFIED);
  assert.equal(verified.verifiedBy.id, IDS.admin1);
  assert.ok(verified.verifiedAt);
  assert.equal(verified.reviewReason, 'Weighbridge receipt matches collected e-waste load.');
  assert.equal(verified.pickup.status, PICKUP_STATUSES.COLLECTED);

  // Already reviewed record cannot be silently overwritten -> 409
  await assert.rejects(
    () =>
      verifyDb.service.reviewCollectionRecord({
        adminId: IDS.admin1,
        collectionId: IDS.collectionPending,
        decision: 'REJECTED',
        reason: 'Attempting silent overwrite after verification.',
      }),
    (err) => err.statusCode === 409
  );

  // Reject PENDING collection record -> marks REJECTED and reverts pickup COLLECTED -> ASSIGNED
  const rejectDb = createMockDb();
  const rejected = await rejectDb.service.reviewCollectionRecord({
    adminId: IDS.admin1,
    collectionId: IDS.collectionPending,
    decision: 'REJECTED',
    reason: 'Weight discrepancy exceeds audit tolerance threshold.',
  });
  assert.equal(rejected.verificationStatus, COLLECTION_VERIFICATION_STATUSES.REJECTED);
  assert.equal(rejected.verifiedBy.id, IDS.admin1);
  assert.equal(rejected.pickup.status, PICKUP_STATUSES.ASSIGNED);

  // Partner cannot self-approve own collection record (case-insensitive UUID check) -> 403
  await assert.rejects(
    () =>
      rejectDb.service.reviewCollectionRecord({
        adminId: IDS.admin1.toUpperCase(),
        collectionId: IDS.collectionSelfPartner,
        decision: 'VERIFIED',
        reason: 'Self approval attempt.',
      }),
    (err) => err.statusCode === 403 && /own collection record/i.test(err.message)
  );
});

// =============================================================================
// 4. RECYCLING BATCH VERIFICATION & STAGE 6 EPR COMPATIBILITY
// =============================================================================

test('Recycling verification: verifies eligible COMPLETED batch and blocks incomplete, unverified-item, bad-weight, self, and re-reviews', async () => {
  const { service } = createMockDb();

  // Eligible COMPLETED batch -> VERIFIED
  const verifiedBatch = await service.reviewRecyclingBatch({
    adminId: IDS.admin1,
    batchId: IDS.batchCompleted,
    decision: 'VERIFIED',
    reason: 'Mass balance and processing documentation audited.',
  });
  assert.equal(verifiedBatch.status, RECYCLING_BATCH_STATUSES.VERIFIED);
  assert.equal(verifiedBatch.verifiedBy.id, IDS.admin1);
  assert.ok(verifiedBatch.verifiedAt);
  assert.equal(verifiedBatch.items.length, 1);

  // Already VERIFIED batch cannot be overwritten -> 409
  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: IDS.admin1,
        batchId: IDS.batchCompleted,
        decision: 'REJECTED',
        reason: 'Trying to overwrite verified batch.',
      }),
    (err) => err.statusCode === 409
  );

  // Incomplete batch (IN_PROGRESS) cannot be verified -> 409
  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: IDS.admin1,
        batchId: IDS.batchInProgress,
        decision: 'VERIFIED',
        reason: 'Trying to verify in-progress batch.',
      }),
    (err) => err.statusCode === 409 && /COMPLETED/.test(err.message)
  );

  // Batch containing unverified collection record cannot be verified -> 409
  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: IDS.admin1,
        batchId: IDS.batchUnverifiedItem,
        decision: 'VERIFIED',
        reason: 'Trying to verify batch with pending collection record.',
      }),
    (err) =>
      err.statusCode === 409 &&
      Array.isArray(err.details?.unverifiedCollectionRecordIds) &&
      err.details.unverifiedCollectionRecordIds.includes(IDS.collectionPending)
  );

  // Batch with recovered + residue > total_input_weight_kg rejected -> 400
  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: IDS.admin1,
        batchId: IDS.batchBadWeight,
        decision: 'VERIFIED',
        reason: 'Trying to verify batch with inconsistent output weight.',
      }),
    (err) => err.statusCode === 400 && /exceeds verified input weight/i.test(err.message)
  );

  // Recycler cannot self-verify own batch -> 403
  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: IDS.admin1,
        batchId: IDS.batchSelfRecycler,
        decision: 'VERIFIED',
        reason: 'Self verification attempt.',
      }),
    (err) => err.statusCode === 403 && /own recycling batch/i.test(err.message)
  );

  // Rejected batch cannot be verified or issue EPR credits
  const rejectedBatch = await service.reviewRecyclingBatch({
    adminId: IDS.admin1,
    batchId: IDS.batchInProgress,
    decision: 'REJECTED',
    reason: 'Contaminated material batch rejected during inspection.',
  });
  assert.equal(rejectedBatch.status, RECYCLING_BATCH_STATUSES.REJECTED);

  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: IDS.admin1,
        batchId: IDS.batchInProgress,
        decision: 'VERIFIED',
        reason: 'Attempting to verify rejected batch.',
      }),
    (err) => err.statusCode === 409
  );

  // Verify Stage 6 EPR service strictly gates credit issuance on status === VERIFIED
  const eprSrc = fs.readFileSync(
    path.join(BACKEND_ROOT, 'src/services/eprService.js'),
    'utf8'
  );
  assert.match(
    eprSrc,
    /if \(batch\.status !== RECYCLING_BATCH_STATUSES\.VERIFIED\)/
  );
});

// =============================================================================
// 5. USER ROLE & ACCOUNT STATUS MANAGEMENT
// =============================================================================

test('Role & status management: promotes CITIZEN with audit logs, blocks self-changes, invalid roles, and last-admin lockout', async () => {
  // Invalid role rejected -> 400
  const invalidRole = validateChangeUserRolePayload({
    role: 'SUPERADMIN',
    reason: 'Unauthorized role name',
  });
  assert.equal(invalidRole.ok, false);
  assert.equal(invalidRole.statusCode, 400);

  // Forged audit fields rejected -> 403
  const forgedRole = validateChangeUserRolePayload({
    role: ROLES.RECYCLER,
    reason: 'Valid reason',
    changeSource: 'BOOTSTRAP_SCRIPT',
  });
  assert.equal(forgedRole.ok, false);
  assert.equal(forgedRole.statusCode, 403);

  const invalidStatus = validateChangeUserStatusPayload({
    isActive: 'false',
    reason: 'Non-boolean status',
  });
  assert.equal(invalidStatus.ok, false);
  assert.equal(invalidStatus.statusCode, 400);

  const { service, getState } = createMockDb();

  // Promote CITIZEN -> COLLECTION_PARTNER
  const toPartner = await service.changeUserRole({
    adminId: IDS.admin1,
    targetUserId: IDS.citizen1,
    newRole: ROLES.COLLECTION_PARTNER,
    reason: 'Approved commercial e-waste partner license.',
  });
  assert.equal(toPartner.user.role, ROLES.COLLECTION_PARTNER);
  assert.equal(toPartner.user.password_hash, undefined);
  assert.equal(toPartner.auditLog.previousRole, ROLES.CITIZEN);
  assert.equal(toPartner.auditLog.newRole, ROLES.COLLECTION_PARTNER);
  assert.equal(toPartner.auditLog.changeSource, ROLE_CHANGE_SOURCES.ADMIN_API);
  assert.equal(toPartner.auditLog.changedBy, IDS.admin1);

  // Promote to RECYCLER
  const toRecycler = await service.changeUserRole({
    adminId: IDS.admin1,
    targetUserId: IDS.citizen1,
    newRole: ROLES.RECYCLER,
    reason: 'Certified recycling facility license verified.',
  });
  assert.equal(toRecycler.user.role, ROLES.RECYCLER);
  assert.equal(getState().roleAuditLogs.length, 2);

  // Self-role-change & self-deactivation rejected -> 403 (case-insensitive UUID check)
  await assert.rejects(
    () =>
      service.changeUserRole({
        adminId: IDS.admin1,
        targetUserId: IDS.admin1.toUpperCase(),
        newRole: ROLES.CITIZEN,
        reason: 'Self demotion attempt.',
      }),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () =>
      service.changeUserStatus({
        adminId: IDS.admin1,
        targetUserId: IDS.admin1,
        isActive: false,
        reason: 'Self deactivation attempt.',
      }),
    (err) => err.statusCode === 403
  );

  // Deactivate non-admin account writes user_status_audit_logs
  const deactivated = await service.changeUserStatus({
    adminId: IDS.admin1,
    targetUserId: IDS.partner2,
    isActive: false,
    reason: 'Partner permit expired pending renewal.',
  });
  assert.equal(deactivated.user.isActive, false);
  assert.equal(deactivated.auditLog.previousIsActive, true);
  assert.equal(deactivated.auditLog.newIsActive, false);
  assert.equal(getState().userStatusAuditLogs.length, 1);

  // Last active ADMIN protection: add a second admin as inactive first so admin1 is still sole active admin,
  // then test demoting/deactivating sole active admin from a different admin actor (simulating concurrency)
  const lastAdminState = createSeedState();
  lastAdminState.users.push({
    id: IDS.admin2,
    full_name: 'Second Admin (Inactive)',
    email: 'admin2@ecotrack.local',
    password_hash: '$2b$12$hash',
    role: ROLES.ADMIN,
    phone: null,
    default_address: null,
    is_active: false,
    created_at: '2026-11-28T10:00:00.000Z',
    updated_at: '2026-11-28T10:00:00.000Z',
  });
  const { service: lastAdminService } = createMockDb(lastAdminState);

  await assert.rejects(
    () =>
      lastAdminService.changeUserRole({
        adminId: IDS.admin2,
        targetUserId: IDS.admin1,
        newRole: ROLES.CITIZEN,
        reason: 'Attempt to demote sole active admin.',
      }),
    (err) => err.statusCode === 409 && /last active/i.test(err.message)
  );

  await assert.rejects(
    () =>
      lastAdminService.changeUserStatus({
        adminId: IDS.admin2,
        targetUserId: IDS.admin1,
        isActive: false,
        reason: 'Attempt to deactivate sole active admin.',
      }),
    (err) => err.statusCode === 409 && /last active/i.test(err.message)
  );

  // When 2 active admins exist, demoting the other admin is permitted
  const twoAdminsState = createSeedState();
  twoAdminsState.users.push({
    id: IDS.admin2,
    full_name: 'Second Active Admin',
    email: 'admin2@ecotrack.local',
    password_hash: '$2b$12$hash',
    role: ROLES.ADMIN,
    phone: null,
    default_address: null,
    is_active: true,
    created_at: '2026-11-28T10:00:00.000Z',
    updated_at: '2026-11-28T10:00:00.000Z',
  });
  const { service: twoAdminsService } = createMockDb(twoAdminsState);

  const demoted = await twoAdminsService.changeUserRole({
    adminId: IDS.admin1,
    targetUserId: IDS.admin2,
    newRole: ROLES.RECYCLER,
    reason: 'Transitioned admin to recycling operations role.',
  });
  assert.equal(demoted.user.role, ROLES.RECYCLER);

  // Users list never exposes password_hash
  const listedUsers = await service.listAdminUsers({ page: 1, limit: 10 });
  assert.ok(listedUsers.items.length > 0);
  for (const user of listedUsers.items) {
    assert.equal('password_hash' in user, false);
    assert.equal('passwordHash' in user, false);
  }
});

// =============================================================================
// 6. DASHBOARD STATISTICS & QUERY VALIDATORS
// =============================================================================

test('Dashboard statistics: derives accurate counts and EPR net balance without double-counting; empty tables return 0', async () => {
  const { service } = createMockDb();
  const stats = await service.getAdminDashboardStats();

  assert.equal(stats.users.total, 6);
  assert.equal(stats.users.citizens, 1);
  assert.equal(stats.users.collectionPartners, 3);
  assert.equal(stats.users.recyclers, 1);
  assert.equal(stats.users.admins, 1);
  assert.equal(stats.users.active, 5);
  assert.equal(stats.users.inactive, 1);

  assert.equal(stats.pickupRequests.total, 5);
  assert.equal(stats.pickupRequests.pending, 1);
  assert.equal(stats.pickupRequests.assigned, 1);
  assert.equal(stats.pickupRequests.collected, 1);
  assert.equal(stats.pickupRequests.recycled, 1);
  assert.equal(stats.pickupRequests.cancelled, 1);

  assert.equal(stats.collectionRecords.total, 3);
  assert.equal(stats.collectionRecords.pendingVerification, 2);
  assert.equal(stats.collectionRecords.verified, 1);
  assert.equal(stats.collectionRecords.rejected, 0);

  assert.equal(stats.recycling.totalBatches, 5);
  assert.equal(stats.recycling.inProgress, 1);
  assert.equal(stats.recycling.completed, 4);
  assert.equal(stats.recycling.verified, 0);

  // EPR: issued 100.5, adjustments -10.25, reversals 20.0 -> net = 70.25
  assert.equal(stats.epr.totalCreditsIssued, 100.5);
  assert.equal(stats.epr.totalAdjustments, -10.25);
  assert.equal(stats.epr.totalReversals, 20);
  assert.equal(stats.epr.netCreditBalance, 70.25);
  assert.equal(stats.epr.creditIssuedCount, 1);
  assert.equal(stats.epr.adjustmentCount, 1);
  assert.equal(stats.epr.reversalCount, 1);

  // Empty database categories must return 0 (never null/NaN)
  const emptyStats = formatDashboardStats({
    usersRow: undefined,
    pickupsRow: undefined,
    collectionsRow: undefined,
    batchesRow: undefined,
    eprRow: undefined,
  });
  assert.equal(emptyStats.users.total, 0);
  assert.equal(emptyStats.pickupRequests.pending, 0);
  assert.equal(emptyStats.collectionRecords.pendingVerification, 0);
  assert.equal(emptyStats.recycling.totalBatches, 0);
  assert.equal(emptyStats.epr.totalCreditsIssued, 0);
  assert.equal(emptyStats.epr.netCreditBalance, 0);
});

test('Query validators: reject malformed filters and accept valid Stage 7 pagination & filters', () => {
  assert.equal(validateAdminPickupsQuery({ status: 'INVALID' }).ok, false);
  assert.equal(validateAdminPickupsQuery({ status: 'pending', page: '2', limit: '25' }).ok, true);

  assert.equal(
    validateAdminCollectionsQuery({ dateFrom: '2026-12-10', dateTo: '2026-12-01' }).ok,
    false
  );
  assert.equal(
    validateAdminCollectionsQuery({
      verificationStatus: 'pending',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
    }).ok,
    true
  );

  assert.equal(validateAdminBatchesQuery({ status: 'UNKNOWN' }).ok, false);
  assert.equal(validateAdminBatchesQuery({ status: 'completed', recyclerId: IDS.recycler1 }).ok, true);

  assert.equal(validateAdminUsersQuery({ isActive: 'maybe' }).ok, false);
  assert.equal(validateAdminUsersQuery({ role: 'recycler', isActive: 'true', search: 'nova' }).ok, true);
});
