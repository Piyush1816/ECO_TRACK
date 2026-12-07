import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FORBIDDEN_SELF_PROFILE_FIELDS,
  validateProfileUpdatePayload,
} from '../src/controllers/authController.js';
import {
  FORBIDDEN_PARTNER_PROFILE_FIELDS,
  validatePartnerProfilePayload,
} from '../src/utils/partnerValidators.js';
import {
  FORBIDDEN_RECYCLER_PROFILE_FIELDS,
  validateRecyclerFacilityProfilePayload,
} from '../src/controllers/recyclingController.js';
import { DEFAULT_LOCATION_SUGGESTIONS } from '../src/services/dispatchService.js';
import { defaultAgentRegistry } from '../src/ai/agentRegistry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('Citizen profile validation accepts valid editable fields and optional GPS clearing', () => {
  const valid = validateProfileUpdatePayload({
    fullName: 'Aarav Sharma',
    phone: '+91 98765 11223',
    defaultAddress: 'Hostel BH-3, Lovely Professional University (LPU), Phagwara, Punjab, India',
    serviceArea: 'Phagwara',
    latitude: '31.253600',
    longitude: '75.703700',
  });

  assert.equal(valid.ok, true);
  assert.equal(valid.data.fullName, 'Aarav Sharma');
  assert.equal(valid.data.phone, '+91 98765 11223');
  assert.equal(valid.data.latitude, 31.2536);
  assert.equal(valid.data.longitude, 75.7037);

  const clearedGps = validateProfileUpdatePayload({
    fullName: 'Aarav Sharma',
    latitude: null,
    longitude: null,
  });
  assert.equal(clearedGps.ok, true);
  assert.equal(clearedGps.data.latitude, null);
  assert.equal(clearedGps.data.longitude, null);
});

test('Citizen profile validation blocks protected identity and authorization fields with 403', () => {
  assert.ok(FORBIDDEN_SELF_PROFILE_FIELDS.includes('role'));
  assert.ok(FORBIDDEN_SELF_PROFILE_FIELDS.includes('email'));
  assert.ok(FORBIDDEN_SELF_PROFILE_FIELDS.includes('isActive'));
  assert.ok(FORBIDDEN_SELF_PROFILE_FIELDS.includes('maxActiveJobs'));

  for (const forbidden of [
    { role: 'ADMIN' },
    { email: 'spoof@example.com' },
    { isActive: false },
    { maxActiveJobs: 99 },
    { id: '00000000-0000-0000-0000-000000000001' },
  ]) {
    const result = validateProfileUpdatePayload({ fullName: 'Valid Name', ...forbidden });
    assert.equal(result.ok, false);
    assert.equal(result.statusCode, 403);
  }
});

test('Citizen profile validation rejects half-supplied coordinates or empty payload with 400', () => {
  const halfCoords = validateProfileUpdatePayload({ latitude: 31.2536 });
  assert.equal(halfCoords.ok, false);
  assert.equal(halfCoords.statusCode, 400);

  const empty = validateProfileUpdatePayload({});
  assert.equal(empty.ok, false);
  assert.equal(empty.statusCode, 400);
});

test('Partner profile validation accepts editable fields and blocks Admin-controlled limits with 403', () => {
  const valid = validatePartnerProfilePayload({
    fullName: 'Rohan Verma',
    phone: '+91 98765 44556',
    defaultAddress: 'Main Gate Depot, Phagwara',
    serviceArea: 'Lovely Professional University (LPU), Phagwara, Punjab, India',
    serviceRadiusKm: 30,
    latitude: null,
    longitude: null,
  });

  assert.equal(valid.ok, true);
  assert.equal(valid.data.fullName, 'Rohan Verma');
  assert.equal(valid.data.serviceRadiusKm, 30);
  assert.equal(valid.data.latitude, null);
  assert.equal(valid.data.longitude, null);

  assert.ok(FORBIDDEN_PARTNER_PROFILE_FIELDS.includes('maxActiveJobs'));
  assert.ok(FORBIDDEN_PARTNER_PROFILE_FIELDS.includes('isActive'));
  assert.ok(FORBIDDEN_PARTNER_PROFILE_FIELDS.includes('availabilityStatus'));

  for (const forbidden of [
    { maxActiveJobs: 20 },
    { isActive: true },
    { availabilityStatus: 'AVAILABLE' },
    { role: 'ADMIN' },
    { email: 'admin@ecotrack.local' },
  ]) {
    const blocked = validatePartnerProfilePayload({
      serviceArea: 'Phagwara',
      ...forbidden,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.statusCode, 403);
  }
});

test('Recycler facility profile validation supports contact + facility updates and blocks protected fields with 403', () => {
  const valid = validateRecyclerFacilityProfilePayload({
    fullName: 'Simranjeet Kaur',
    phone: '+91 98765 77889',
    facilityName: 'Doaba Green E-Waste Recyclers',
    facilityAddress: 'Plot 14, Focal Point Industrial Estate',
    serviceArea: 'Jalandhar, Punjab, India',
    latitude: null,
    longitude: null,
  });

  assert.equal(valid.ok, true);
  assert.equal(valid.data.fullName, 'Simranjeet Kaur');
  assert.equal(valid.data.phone, '+91 98765 77889');
  assert.equal(valid.data.facilityName, 'Doaba Green E-Waste Recyclers');
  assert.equal(valid.data.serviceArea, 'Jalandhar, Punjab, India');

  assert.ok(FORBIDDEN_RECYCLER_PROFILE_FIELDS.includes('role'));
  assert.ok(FORBIDDEN_RECYCLER_PROFILE_FIELDS.includes('email'));
  assert.ok(FORBIDDEN_RECYCLER_PROFILE_FIELDS.includes('isActive'));

  const blocked = validateRecyclerFacilityProfilePayload({
    facilityName: 'Valid Facility',
    role: 'ADMIN',
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.statusCode, 403);
});

test('Default demonstration location suggestions match LPU Phagwara and Jalandhar defaults and migration 013 is additive', () => {
  assert.equal(
    DEFAULT_LOCATION_SUGGESTIONS.defaultCitizenPickupLocation,
    'Lovely Professional University (LPU), Phagwara, Punjab, India'
  );
  assert.equal(
    DEFAULT_LOCATION_SUGGESTIONS.defaultPartnerServiceArea,
    'Lovely Professional University (LPU), Phagwara, Punjab, India'
  );
  assert.equal(
    DEFAULT_LOCATION_SUGGESTIONS.defaultRecyclerCity,
    'Jalandhar, Punjab, India'
  );

  const migrationPath = path.resolve(__dirname, '../sql/013_default_location_settings.sql');
  assert.equal(fs.existsSync(migrationPath), true);
  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS default_citizen_pickup_location/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS default_partner_service_area/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS default_recycler_city/i);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/i);
});

test('All eight specialized EcoTrack AI agents remain registered and operational', () => {
  const agents = defaultAgentRegistry.listAllAgents();
  const ids = agents.map((a) => a.id).sort();

  assert.deepEqual(ids, [
    'dispatch-agent',
    'ecotrack-general-assistant',
    'epr-compliance-agent',
    'intelligence-agent',
    'live-logistics-agent',
    'recycling-agent',
    'validation-agent',
    'verification-agent',
  ]);

  for (const agent of agents) {
    assert.equal(agent.operationalStatus, 'OPERATIONAL');
    assert.equal(agent.enabled, true);
  }
});
