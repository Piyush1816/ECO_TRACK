import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateAndNormalizeDeviceItems,
  formatDeviceItemsSummary,
  extractStoredDeviceItems,
} from '../src/utils/deviceItems.js';
import {
  validateCreatePickupPayload,
  validateUpdatePickupPayload,
} from '../src/utils/pickupValidators.js';
import { formatPickupRequest } from '../src/services/pickupService.js';
import {
  formatPartnerPickup,
  formatPartnerCollectionRecord,
} from '../src/services/partnerService.js';
import {
  formatAdminPickup,
  formatAdminCollection,
} from '../src/services/adminServiceCore.js';
import {
  parseDeviceEntryInput,
  findDuplicateDeviceIndex,
  hydrateDevicesForEdit,
} from '../../react-app/src/utils/deviceItems.js';

const FIXED_DATE = new Date(2026, 10, 28); // 2026-11-28

test('Multi-device parser handles Adapter 1x, Tablet 1x, Laptop 2x and removal cleanly', () => {
  const devices = [];

  for (const entry of ['Adapter 1x', 'Tablet 1x', 'Laptop 2x']) {
    const parsed = parseDeviceEntryInput(entry);
    assert.equal(parsed.ok, true, `Expected "${entry}" to parse cleanly`);
    assert.equal(findDuplicateDeviceIndex(devices, parsed.item.name), -1);
    devices.push(parsed.item);
  }

  assert.deepEqual(devices, [
    { name: 'Adapter', quantity: 1 },
    { name: 'Tablet', quantity: 1 },
    { name: 'Laptop', quantity: 2 },
  ]);

  // Remove Tablet
  const remaining = devices.filter((d) => d.name !== 'Tablet');
  assert.deepEqual(remaining, [
    { name: 'Adapter', quantity: 1 },
    { name: 'Laptop', quantity: 2 },
  ]);
  assert.equal(formatDeviceItemsSummary(remaining), 'Adapter (1x), Laptop (2x)');
});

test('Multi-device parser & backend validator reject invalid quantities (0, -2, decimals) and missing names', () => {
  const invalidFrontendInputs = [
    '',
    '   ',
    '2x',
    '1',
    'Adapter',
    'Adapter 0x',
    'Adapter 0',
    '0x Adapter',
    'Laptop -2x',
    'Laptop -2',
    '-2x Laptop',
    'Tablet 1.5x',
  ];

  for (const input of invalidFrontendInputs) {
    const parsed = parseDeviceEntryInput(input);
    assert.equal(parsed.ok, false, `Expected "${input}" to be rejected`);
    assert.ok(parsed.error && parsed.error.length > 0);
  }

  // Backend validator rejects 0, -2, empty name, and non-integers
  assert.equal(
    validateAndNormalizeDeviceItems([{ name: 'Adapter', quantity: 0 }]).ok,
    false
  );
  assert.equal(
    validateAndNormalizeDeviceItems([{ name: 'Laptop', quantity: -2 }]).ok,
    false
  );
  assert.equal(
    validateAndNormalizeDeviceItems([{ name: 'Tablet', quantity: 1.5 }]).ok,
    false
  );
  assert.equal(
    validateAndNormalizeDeviceItems([{ name: '   ', quantity: 1 }]).ok,
    false
  );
});

test('Duplicate device names with different capitalization are prevented', () => {
  const devices = [
    { name: 'Adapter', quantity: 1 },
    { name: 'Laptop', quantity: 2 },
  ];

  assert.equal(findDuplicateDeviceIndex(devices, 'laptop'), 1);
  assert.equal(findDuplicateDeviceIndex(devices, 'LAPTOP'), 1);
  assert.equal(findDuplicateDeviceIndex(devices, '  adapter '), 0);
  assert.equal(findDuplicateDeviceIndex(devices, 'Tablet'), -1);

  const dupResult = validateAndNormalizeDeviceItems([
    { name: 'Laptop', quantity: 2 },
    { name: 'laptop', quantity: 1 },
  ]);
  assert.equal(dupResult.ok, false);
  assert.match(dupResult.error, /duplicate/i);
});

test('Create and update pickup validators accept structured deviceItems, reject empty list, and preserve legacy itemsSummary', () => {
  const emptyCreate = validateCreatePickupPayload(
    {
      categoryCode: 'LAPTOPS',
      deviceItems: [],
      estimatedWeightKg: 3.5,
      preferredPickupDate: '2026-12-05',
      pickupAddress: '12 Eco Park, Sector 7',
    },
    { referenceDate: FIXED_DATE }
  );
  assert.equal(emptyCreate.ok, false);
  assert.equal(emptyCreate.statusCode, 400);
  assert.ok(emptyCreate.details.deviceItems);

  const validCreate = validateCreatePickupPayload(
    {
      categoryCode: 'LAPTOPS',
      deviceItems: [
        { name: 'Adapter', quantity: 1 },
        { name: 'Tablet', quantity: 1 },
        { name: 'Laptop', quantity: 2 },
      ],
      estimatedWeightKg: 5.2,
      preferredPickupDate: '2026-12-05',
      pickupAddress: '12 Eco Park, Sector 7',
    },
    { referenceDate: FIXED_DATE }
  );
  assert.equal(validCreate.ok, true);
  assert.deepEqual(validCreate.data.deviceItems, [
    { name: 'Adapter', quantity: 1 },
    { name: 'Tablet', quantity: 1 },
    { name: 'Laptop', quantity: 2 },
  ]);
  assert.equal(
    validCreate.data.itemsSummary,
    'Adapter (1x), Tablet (1x), Laptop (2x)'
  );

  // Edit existing request with updated device list (Tablet removed, Charger added)
  const validEdit = validateUpdatePickupPayload(
    {
      deviceItems: [
        { name: 'Adapter', quantity: 1 },
        { name: 'Laptop', quantity: 3 },
      ],
    },
    { referenceDate: FIXED_DATE }
  );
  assert.equal(validEdit.ok, true);
  assert.deepEqual(validEdit.data.deviceItems, [
    { name: 'Adapter', quantity: 1 },
    { name: 'Laptop', quantity: 3 },
  ]);
  assert.equal(validEdit.data.itemsSummary, 'Adapter (1x), Laptop (3x)');

  // Empty device list on edit must fail validation
  const emptyEdit = validateUpdatePickupPayload(
    { deviceItems: [] },
    { referenceDate: FIXED_DATE }
  );
  assert.equal(emptyEdit.ok, false);
  assert.equal(emptyEdit.statusCode, 400);

  // Legacy plain-text create payload still works without deviceItems
  const legacyCreate = validateCreatePickupPayload(
    {
      categoryCode: 'LAPTOPS',
      itemsSummary: 'Old desktop tower and CRT monitor',
      estimatedWeightKg: 14,
      preferredPickupDate: '2026-12-06',
      pickupAddress: '45 Green Street, Block B',
    },
    { referenceDate: FIXED_DATE }
  );
  assert.equal(legacyCreate.ok, true);
  assert.equal(legacyCreate.data.deviceItems, null);
  assert.equal(
    legacyCreate.data.itemsSummary,
    'Old desktop tower and CRT monitor'
  );
});

test('Citizen, Partner, and Admin formatters return structured deviceItems and preserve legacy plain-text records', () => {
  const structuredDevices = [
    { name: 'Adapter', quantity: 1 },
    { name: 'Tablet', quantity: 1 },
    { name: 'Laptop', quantity: 2 },
  ];

  // Extract works for both JSONB JS arrays and serialized JSON strings
  assert.deepEqual(extractStoredDeviceItems(structuredDevices), structuredDevices);
  assert.deepEqual(
    extractStoredDeviceItems(JSON.stringify(structuredDevices)),
    structuredDevices
  );
  assert.equal(extractStoredDeviceItems(null), null);

  const baseRow = {
    id: '550e8400-e29b-41d4-a716-446655440001',
    request_code: 'REQ-2026-MULTI01',
    citizen_id: '550e8400-e29b-41d4-a716-446655440002',
    citizen_name: 'Asha Citizen',
    citizen_email: 'asha@example.com',
    citizen_phone: '9999999999',
    category_id: '550e8400-e29b-41d4-a716-446655440003',
    category_code: 'LAPTOPS',
    category_name: 'Laptops & Computers',
    assigned_partner_id: '550e8400-e29b-41d4-a716-446655440004',
    assigned_partner_name: 'Green Logistics',
    assigned_partner_email: 'partner@example.com',
    items_summary: 'Adapter (1x), Tablet (1x), Laptop (2x)',
    device_items: structuredDevices,
    estimated_weight_kg: '5.200',
    pickup_address: '12 Eco Park, Sector 7',
    preferred_pickup_date: '2026-12-05',
    status: 'ASSIGNED',
    partner_accepted_at: null,
    notes: null,
    created_at: '2026-11-28T10:00:00.000Z',
    updated_at: '2026-11-28T10:00:00.000Z',
  };

  const citizenFormatted = formatPickupRequest(baseRow);
  const partnerFormatted = formatPartnerPickup(baseRow);
  const adminFormatted = formatAdminPickup(baseRow);

  assert.deepEqual(citizenFormatted.deviceItems, structuredDevices);
  assert.deepEqual(partnerFormatted.deviceItems, structuredDevices);
  assert.deepEqual(adminFormatted.deviceItems, structuredDevices);

  // Edit modal hydration preserves saved structured tags exactly
  const editHydrated = hydrateDevicesForEdit(citizenFormatted);
  assert.equal(editHydrated.isLegacyConverted, false);
  assert.deepEqual(editHydrated.devices, structuredDevices);

  // Collection record views (Partner & Admin) also carry pickup.deviceItems
  const collectionRow = {
    id: '550e8400-e29b-41d4-a716-446655440010',
    pickup_request_id: baseRow.id,
    pickup_request_code: baseRow.request_code,
    collection_partner_id: baseRow.assigned_partner_id,
    partner_name: baseRow.assigned_partner_name,
    partner_email: baseRow.assigned_partner_email,
    actual_weight_kg: '5.100',
    collection_date: '2026-12-05T11:00:00.000Z',
    verification_status: 'PENDING',
    pickup_status: 'COLLECTED',
    items_summary: baseRow.items_summary,
    device_items: structuredDevices,
    estimated_weight_kg: baseRow.estimated_weight_kg,
    pickup_address: baseRow.pickup_address,
    preferred_pickup_date: baseRow.preferred_pickup_date,
    category_id: baseRow.category_id,
    category_code: baseRow.category_code,
    category_name: baseRow.category_name,
    citizen_id: baseRow.citizen_id,
    citizen_name: baseRow.citizen_name,
    citizen_email: baseRow.citizen_email,
    created_at: baseRow.created_at,
    updated_at: baseRow.updated_at,
  };
  assert.deepEqual(
    formatPartnerCollectionRecord(collectionRow).pickup.deviceItems,
    structuredDevices
  );
  assert.deepEqual(
    formatAdminCollection(collectionRow).pickup.deviceItems,
    structuredDevices
  );

  // Legacy plain-text pickup row (device_items = null) remains intact across all portals
  const legacyRow = {
    ...baseRow,
    items_summary: '2x Dell Latitude Laptops, 1x Docking Station',
    device_items: null,
  };
  const legacyCitizen = formatPickupRequest(legacyRow);
  assert.equal(legacyCitizen.deviceItems, null);
  assert.equal(
    legacyCitizen.itemsSummary,
    '2x Dell Latitude Laptops, 1x Docking Station'
  );
  assert.equal(formatPartnerPickup(legacyRow).deviceItems, null);
  assert.equal(formatAdminPickup(legacyRow).deviceItems, null);

  // Hydrating legacy plain text in Edit modal preserves every device cleanly
  const legacyHydrated = hydrateDevicesForEdit(legacyCitizen);
  assert.equal(legacyHydrated.isLegacyConverted, true);
  assert.equal(
    legacyHydrated.originalSummary,
    '2x Dell Latitude Laptops, 1x Docking Station'
  );
  assert.deepEqual(legacyHydrated.devices, [
    { name: 'Dell Latitude Laptops', quantity: 2 },
    { name: 'Docking Station', quantity: 1 },
  ]);
});
