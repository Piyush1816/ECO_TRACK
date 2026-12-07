import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PICKUP_STATUSES,
  PARTNER_WORKFLOW_STAGES,
  PARTNER_STAGE_STATUSES,
  DISPATCH_OFFER_STATUSES,
  resolvePartnerWorkflowStage,
} from '../src/utils/constants.js';
import {
  formatPartnerPickup,
  acceptPartnerAssignmentInTransaction,
} from '../src/services/partnerService.js';
import {
  PARTNER_STAGE_STATUSES as FRONTEND_STAGE_STATUSES,
  classifyPartnerPickupStage,
  groupPartnerPickups,
  upsertPartnerPickup,
  removePartnerPickup,
  isPickupAccepted,
} from '../../react-app/src/utils/partnerWorkflow.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

function makePickupRow(overrides = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000701',
    request_code: 'ECO-2026-0701',
    citizen_id: '00000000-0000-4000-8000-000000000001',
    citizen_name: 'Aarav Citizen',
    citizen_phone: '+91-9811100001',
    category_id: '00000000-0000-4000-8000-000000000099',
    category_code: 'IT_LAPTOPS',
    category_name: 'Laptops & Computers',
    assigned_partner_id: '00000000-0000-4000-8000-000000000201',
    partner_accepted_at: null,
    pickup_started_at: null,
    delivery_started_at: null,
    delivered_at: null,
    recycler_verified_at: null,
    acceptance_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    assignment_distance_km: 2.4,
    assigned_recycler_id: null,
    items_summary: 'Laptop (1x), Adapter (1x)',
    device_items: [
      { name: 'Laptop', quantity: 1 },
      { name: 'Adapter', quantity: 1 },
    ],
    estimated_weight_kg: 3.5,
    pickup_address: 'Sector 18, Noida',
    pickup_latitude: 28.5706,
    pickup_longitude: 77.3272,
    service_area: 'Noida',
    preferred_pickup_date: '2026-12-10',
    status: PICKUP_STATUSES.ASSIGNED,
    notes: null,
    created_at: '2026-11-29T10:00:00.000Z',
    updated_at: '2026-11-29T10:00:00.000Z',
    collection_record_id: null,
    delivery_record_id: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Transactional acceptance moves ASSIGNED -> ACCEPTED & into Active Pickups
// ---------------------------------------------------------------------------
test('1. acceptPartnerAssignmentInTransaction updates DB state atomically so accepted job moves from New Assignments to Active Pickups', async () => {
  const pickupRow = makePickupRow();
  const dispatchOffers = [
    {
      id: 'offer-1',
      pickup_request_id: pickupRow.id,
      partner_id: pickupRow.assigned_partner_id,
      offer_status: DISPATCH_OFFER_STATUSES.PENDING,
      responded_at: null,
    },
  ];
  const logisticsEvents = [];
  const notifications = [];

  const mockClient = {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm.startsWith('SELECT id, request_code, citizen_id, status, assigned_partner_id')) {
        return {
          rows:
            params[0] === pickupRow.id && params[1] === pickupRow.assigned_partner_id
              ? [{ ...pickupRow }]
              : [],
        };
      }
      if (norm.startsWith('SELECT id FROM collection_records WHERE pickup_request_id')) {
        return { rows: [] };
      }
      if (norm.startsWith('SELECT full_name FROM users WHERE id = $1')) {
        return { rows: [{ full_name: 'Riya Collection Partner' }] };
      }
      if (norm.startsWith('UPDATE pickup_requests SET status = $1, partner_accepted_at = NOW()')) {
        if (
          pickupRow.id === params[1] &&
          pickupRow.assigned_partner_id === params[2] &&
          pickupRow.status === params[3] &&
          pickupRow.partner_accepted_at === null
        ) {
          pickupRow.status = params[0];
          pickupRow.partner_accepted_at = '2026-11-29T10:05:00.000Z';
          pickupRow.acceptance_expires_at = null;
          return {
            rows: [
              {
                id: pickupRow.id,
                status: pickupRow.status,
                partner_accepted_at: pickupRow.partner_accepted_at,
              },
            ],
          };
        }
        return { rows: [] };
      }
      if (norm.startsWith('UPDATE dispatch_assignments SET offer_status = $1')) {
        const updated = [];
        for (const o of dispatchOffers) {
          if (
            o.pickup_request_id === params[1] &&
            o.partner_id === params[2] &&
            o.offer_status === params[3]
          ) {
            o.offer_status = params[0];
            o.responded_at = '2026-11-29T10:05:00.000Z';
            updated.push({ id: o.id });
          }
        }
        return { rows: updated };
      }
      if (norm.startsWith('INSERT INTO pickup_logistics_events')) {
        logisticsEvents.push({ eventType: params[1], fromStatus: params[4], toStatus: params[5] });
        return { rows: [{ id: 'evt-accept-1' }] };
      }
      if (norm.startsWith('INSERT INTO notifications')) {
        notifications.push({ userId: params[0], type: params[1] });
        return { rows: [{ id: 'notif-1' }] };
      }
      if (norm.includes('FROM pickup_requests pr') && norm.includes('WHERE pr.id = $1')) {
        return { rows: [{ ...pickupRow }] };
      }
      throw new Error(`Unexpected SQL in test mock: ${norm}`);
    },
  };

  // Before acceptance: appears in New Assignments, NOT Active Pickups
  const beforeFormatted = formatPartnerPickup(pickupRow);
  const groupedBefore = groupPartnerPickups([beforeFormatted]);
  assert.equal(groupedBefore.newAssignments.length, 1);
  assert.equal(groupedBefore.activePickup.length, 0);

  // Accept assignment inside transaction
  const accepted = await acceptPartnerAssignmentInTransaction(mockClient, {
    partnerId: pickupRow.assigned_partner_id,
    pickupId: pickupRow.id,
  });

  // Verify database state & formatted payload
  assert.equal(pickupRow.status, PICKUP_STATUSES.ACCEPTED);
  assert.ok(pickupRow.partner_accepted_at);
  assert.equal(pickupRow.acceptance_expires_at, null);
  assert.equal(dispatchOffers.length, 1);
  assert.equal(dispatchOffers[0].offer_status, DISPATCH_OFFER_STATUSES.ACCEPTED);
  assert.equal(logisticsEvents.length, 1);
  assert.equal(logisticsEvents[0].toStatus, PICKUP_STATUSES.ACCEPTED);
  assert.equal(notifications.length, 1);

  assert.equal(accepted.status, PICKUP_STATUSES.ACCEPTED);
  assert.equal(accepted.isAccepted, true);
  assert.equal(accepted.workflowStage, PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP);

  // Immediately after acceptance: disappears from New Assignments & appears in Active Pickups
  const updatedList = upsertPartnerPickup([beforeFormatted], accepted);
  const groupedAfter = groupPartnerPickups(updatedList);
  assert.equal(groupedAfter.newAssignments.length, 0);
  assert.equal(groupedAfter.activePickup.length, 1);
  assert.equal(groupedAfter.activePickup[0].id, pickupRow.id);

  // Duplicate acceptance attempt is rejected with 409 ALREADY_ACCEPTED and creates no duplicates
  await assert.rejects(
    () =>
      acceptPartnerAssignmentInTransaction(mockClient, {
        partnerId: pickupRow.assigned_partner_id,
        pickupId: pickupRow.id,
      }),
    (err) =>
      err.statusCode === 409 &&
      err.details?.code === 'ALREADY_ACCEPTED' &&
      /already been accepted/i.test(err.message)
  );
  assert.equal(dispatchOffers.length, 1);
});

// ---------------------------------------------------------------------------
// 2. Legacy pre-Stage-9 accepted rows (status='ASSIGNED' + partner_accepted_at)
//    never appear in New Assignments and always appear in Active Pickups
// ---------------------------------------------------------------------------
test('2. legacy accepted row (status=ASSIGNED with partner_accepted_at) normalizes to ACCEPTED & Active Pickups', () => {
  const legacyRow = makePickupRow({
    status: PICKUP_STATUSES.ASSIGNED,
    partner_accepted_at: '2026-11-28T11:00:00.000Z',
    acceptance_expires_at: null,
  });

  // Backend stage resolver
  assert.equal(
    resolvePartnerWorkflowStage({
      status: legacyRow.status,
      partnerAcceptedAt: legacyRow.partner_accepted_at,
    }),
    PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP
  );

  // Backend formatter normalizes effective status and workflowStage
  const formatted = formatPartnerPickup(legacyRow);
  assert.equal(formatted.status, PICKUP_STATUSES.ACCEPTED);
  assert.equal(formatted.isAccepted, true);
  assert.equal(formatted.workflowStage, PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP);

  // Frontend grouping places it in Active Pickups (1), NOT New Assignments (0)
  const grouped = groupPartnerPickups([formatted]);
  assert.equal(grouped.newAssignments.length, 0);
  assert.equal(grouped.activePickup.length, 1);
  assert.equal(grouped.activePickup[0].id, legacyRow.id);

  // Even if raw un-normalized legacy payload reached the frontend, frontend still protects it
  const rawLegacyClientItem = {
    id: legacyRow.id,
    status: 'ASSIGNED',
    partnerAcceptedAt: legacyRow.partner_accepted_at,
    isAccepted: true,
  };
  assert.equal(isPickupAccepted(rawLegacyClientItem), true);
  assert.equal(
    classifyPartnerPickupStage(rawLegacyClientItem),
    PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP
  );
  const groupedRaw = groupPartnerPickups([rawLegacyClientItem]);
  assert.equal(groupedRaw.newAssignments.length, 0);
  assert.equal(groupedRaw.activePickup.length, 1);
});

// ---------------------------------------------------------------------------
// 3. Complete end-to-end partner dashboard stage transitions & counts
// ---------------------------------------------------------------------------
test('3. partner dashboard grouping transitions cleanly across New -> Active -> Recycler Delivery -> Delivery History', () => {
  const pNew = formatPartnerPickup(makePickupRow({ id: 'p-1', status: 'ASSIGNED', partner_accepted_at: null }));
  const pAccepted = formatPartnerPickup(makePickupRow({ id: 'p-2', status: 'ACCEPTED', partner_accepted_at: '2026-11-29T09:00:00Z' }));
  const pInProgress = formatPartnerPickup(makePickupRow({ id: 'p-3', status: 'PICKUP_IN_PROGRESS', partner_accepted_at: '2026-11-29T09:00:00Z' }));
  const pCollected = formatPartnerPickup(makePickupRow({ id: 'p-4', status: 'COLLECTED', partner_accepted_at: '2026-11-29T09:00:00Z' }));
  const pDeliveryTransit = formatPartnerPickup(makePickupRow({ id: 'p-5', status: 'DELIVERY_IN_PROGRESS', partner_accepted_at: '2026-11-29T09:00:00Z' }));
  const pAwaitingVerify = formatPartnerPickup(makePickupRow({ id: 'p-6', status: 'AWAITING_RECYCLER_VERIFICATION', partner_accepted_at: '2026-11-29T09:00:00Z' }));
  const pDelivered = formatPartnerPickup(makePickupRow({ id: 'p-7', status: 'DELIVERED', partner_accepted_at: '2026-11-29T09:00:00Z' }));
  const pRecycled = formatPartnerPickup(makePickupRow({ id: 'p-8', status: 'RECYCLED', partner_accepted_at: '2026-11-29T09:00:00Z' }));

  const grouped = groupPartnerPickups([
    pNew,
    pAccepted,
    pInProgress,
    pCollected,
    pDeliveryTransit,
    pAwaitingVerify,
    pDelivered,
    pRecycled,
  ]);

  assert.deepEqual(grouped.newAssignments.map((x) => x.id), ['p-1']);
  assert.deepEqual(grouped.activePickup.map((x) => x.id), ['p-2', 'p-3']);
  assert.deepEqual(grouped.recyclerDelivery.map((x) => x.id), ['p-4', 'p-5', 'p-6']);
  assert.deepEqual(grouped.history.map((x) => x.id), ['p-7', 'p-8']);

  // Rejection removes assignment cleanly from local list
  const afterReject = removePartnerPickup([pNew, pAccepted], 'p-1');
  assert.equal(groupPartnerPickups(afterReject).newAssignments.length, 0);
  assert.equal(groupPartnerPickups(afterReject).activePickup.length, 1);
});

// ---------------------------------------------------------------------------
// 4. Backend & frontend stage status definitions remain strictly identical
// ---------------------------------------------------------------------------
test('4. backend and frontend PARTNER_STAGE_STATUSES definitions match exactly', () => {
  assert.deepEqual(FRONTEND_STAGE_STATUSES, PARTNER_STAGE_STATUSES);
});

// ---------------------------------------------------------------------------
// 5. Migration 008 is non-destructive, idempotent, and prevents duplicate offers
// ---------------------------------------------------------------------------
test('5. migration 008_sync_accepted_pickup_status.sql safely promotes legacy accepted pickups without destructive SQL', () => {
  const sql = fs.readFileSync(
    path.join(BACKEND_ROOT, 'sql/008_sync_accepted_pickup_status.sql'),
    'utf8'
  );

  assert.match(sql, /UPDATE pickup_requests[\s\S]*SET status = 'ACCEPTED'/i);
  assert.match(sql, /WHERE status = 'ASSIGNED'[\s\S]*partner_accepted_at IS NOT NULL/i);
  assert.match(sql, /UPDATE dispatch_assignments/i);
  assert.match(sql, /NOT EXISTS/i);
  assert.doesNotMatch(sql, /\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i);
});
