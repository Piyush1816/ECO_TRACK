-- =============================================================================
-- EcoTrack – PostgreSQL Database Schema (Stage 2)
-- =============================================================================
-- Standard PostgreSQL DDL (PostgreSQL 13+ recommended; pgcrypto enabled for
-- gen_random_uuid() compatibility across PostgreSQL 12+).
--
-- Execution order:
--   1. psql -U <db_user> -d ecotrack -f backend/sql/001_schema.sql
--   2. psql -U <db_user> -d ecotrack -f backend/sql/002_seed.sql
--   3. npm run bootstrap:admin (inside backend/, one-time initial admin setup)
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Shared Trigger Function: Automatically maintain updated_at timestamps
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. USERS (Role-Based Access Control foundation)
-- -----------------------------------------------------------------------------
-- Security rules:
-- - Passwords are stored exclusively as bcrypt hashes in password_hash.
-- - Default role is strictly 'CITIZEN' for public registration.
-- - Privileged roles (COLLECTION_PARTNER, RECYCLER, ADMIN) are granted only
--   via one-time admin bootstrap or authenticated ADMIN API with audit logs.
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL CHECK (char_length(password_hash) >= 20),
  role VARCHAR(32) NOT NULL DEFAULT 'CITIZEN'
    CHECK (role IN ('CITIZEN', 'COLLECTION_PARTNER', 'RECYCLER', 'ADMIN')),
  phone VARCHAR(32),
  default_address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON users (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_users_role
  ON users (role);

CREATE INDEX IF NOT EXISTS idx_users_is_active
  ON users (is_active);

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. ROLE AUDIT LOGS (Immutable record of all privileged role assignments)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS role_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_role VARCHAR(32)
    CHECK (
      previous_role IS NULL
      OR previous_role IN ('CITIZEN', 'COLLECTION_PARTNER', 'RECYCLER', 'ADMIN')
    ),
  new_role VARCHAR(32) NOT NULL
    CHECK (new_role IN ('CITIZEN', 'COLLECTION_PARTNER', 'RECYCLER', 'ADMIN')),
  changed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  change_source VARCHAR(32) NOT NULL
    CHECK (change_source IN ('INITIAL_BOOTSTRAP', 'ADMIN_API')),
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_role_audit_actor CHECK (
    (change_source = 'INITIAL_BOOTSTRAP' AND changed_by IS NULL)
    OR (change_source = 'ADMIN_API' AND changed_by IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_role_audit_target_user
  ON role_audit_logs (target_user_id);

CREATE INDEX IF NOT EXISTS idx_role_audit_changed_by
  ON role_audit_logs (changed_by);

CREATE INDEX IF NOT EXISTS idx_role_audit_created_at
  ON role_audit_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. E-WASTE CATEGORIES (Standardized equipment recovery streams)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ewaste_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  handling_guidelines TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ewaste_categories_updated_at ON ewaste_categories;
CREATE TRIGGER trg_ewaste_categories_updated_at
  BEFORE UPDATE ON ewaste_categories
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. PICKUP REQUESTS (Submitted by Citizens, assigned to Collection Partners)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pickup_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code VARCHAR(40) NOT NULL UNIQUE,
  citizen_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES ewaste_categories(id) ON DELETE RESTRICT,
  assigned_partner_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  items_summary TEXT NOT NULL CHECK (char_length(trim(items_summary)) >= 4),
  estimated_weight_kg NUMERIC(10, 3) NOT NULL
    CHECK (estimated_weight_kg > 0 AND estimated_weight_kg <= 10000),
  pickup_address TEXT NOT NULL CHECK (char_length(trim(pickup_address)) >= 5),
  preferred_pickup_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ASSIGNED', 'COLLECTED', 'RECYCLED', 'CANCELLED')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_pickup_partner_assignment CHECK (
    (status = 'PENDING' AND assigned_partner_id IS NULL)
    OR (status IN ('ASSIGNED', 'COLLECTED', 'RECYCLED') AND assigned_partner_id IS NOT NULL)
    OR (status = 'CANCELLED')
  )
);

CREATE INDEX IF NOT EXISTS idx_pickup_requests_citizen
  ON pickup_requests (citizen_id);

CREATE INDEX IF NOT EXISTS idx_pickup_requests_partner
  ON pickup_requests (assigned_partner_id);

CREATE INDEX IF NOT EXISTS idx_pickup_requests_category
  ON pickup_requests (category_id);

CREATE INDEX IF NOT EXISTS idx_pickup_requests_status
  ON pickup_requests (status);

CREATE INDEX IF NOT EXISTS idx_pickup_requests_preferred_date
  ON pickup_requests (preferred_pickup_date);

DROP TRIGGER IF EXISTS trg_pickup_requests_updated_at ON pickup_requests;
CREATE TRIGGER trg_pickup_requests_updated_at
  BEFORE UPDATE ON pickup_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. COLLECTION RECORDS (Actual weight & verification captured on collection)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS collection_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pickup_request_id UUID NOT NULL UNIQUE REFERENCES pickup_requests(id) ON DELETE RESTRICT,
  collection_partner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actual_weight_kg NUMERIC(10, 3) NOT NULL
    CHECK (actual_weight_kg > 0 AND actual_weight_kg <= 10000),
  collection_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  verified_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_collection_verification_actor CHECK (
    (verification_status = 'PENDING' AND verified_by IS NULL)
    OR (verification_status IN ('VERIFIED', 'REJECTED') AND verified_by IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_collection_records_partner
  ON collection_records (collection_partner_id);

CREATE INDEX IF NOT EXISTS idx_collection_records_verification
  ON collection_records (verification_status);

CREATE INDEX IF NOT EXISTS idx_collection_records_date
  ON collection_records (collection_date DESC);

DROP TRIGGER IF EXISTS trg_collection_records_updated_at ON collection_records;
CREATE TRIGGER trg_collection_records_updated_at
  BEFORE UPDATE ON collection_records
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. RECYCLING BATCHES (Certified recycler processing records)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recycling_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code VARCHAR(40) NOT NULL UNIQUE,
  recycler_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  received_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_date TIMESTAMPTZ,
  total_input_weight_kg NUMERIC(10, 3) NOT NULL
    CHECK (total_input_weight_kg > 0),
  recovered_weight_kg NUMERIC(10, 3) NOT NULL DEFAULT 0
    CHECK (recovered_weight_kg >= 0),
  residue_weight_kg NUMERIC(10, 3) NOT NULL DEFAULT 0
    CHECK (residue_weight_kg >= 0),
  processing_method TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'RECEIVED'
    CHECK (status IN ('RECEIVED', 'IN_PROGRESS', 'COMPLETED', 'VERIFIED', 'REJECTED')),
  verified_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  verified_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_recycling_weight_balance CHECK (
    recovered_weight_kg + residue_weight_kg <= total_input_weight_kg
  ),
  CONSTRAINT chk_recycling_verification_actor CHECK (
    (status NOT IN ('VERIFIED', 'REJECTED') AND verified_by IS NULL AND verified_at IS NULL)
    OR (status IN ('VERIFIED', 'REJECTED') AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_recycling_batches_recycler
  ON recycling_batches (recycler_id);

CREATE INDEX IF NOT EXISTS idx_recycling_batches_status
  ON recycling_batches (status);

CREATE INDEX IF NOT EXISTS idx_recycling_batches_received_date
  ON recycling_batches (received_date DESC);

DROP TRIGGER IF EXISTS trg_recycling_batches_updated_at ON recycling_batches;
CREATE TRIGGER trg_recycling_batches_updated_at
  BEFORE UPDATE ON recycling_batches
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. RECYCLING BATCH ITEMS (Links recycling_batches -> collection_records)
-- -----------------------------------------------------------------------------
-- Enforces that each collection_record can be allocated to at most one batch
-- to prevent double-counting recycled weight or EPR credits.
CREATE TABLE IF NOT EXISTS recycling_batch_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recycling_batch_id UUID NOT NULL REFERENCES recycling_batches(id) ON DELETE CASCADE,
  collection_record_id UUID NOT NULL UNIQUE REFERENCES collection_records(id) ON DELETE RESTRICT,
  allocated_weight_kg NUMERIC(10, 3) NOT NULL
    CHECK (allocated_weight_kg > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batch_items_batch_id
  ON recycling_batch_items (recycling_batch_id);

CREATE INDEX IF NOT EXISTS idx_batch_items_collection_id
  ON recycling_batch_items (collection_record_id);

-- -----------------------------------------------------------------------------
-- 8. EPR LEDGER (Auditable ledger referencing verified recycling activity)
-- -----------------------------------------------------------------------------
-- IMPORTANT:
-- - Does NOT assume a fixed EPR credit conversion rate.
-- - Every ledger entry explicitly stores verified_recycled_weight_kg,
--   credit_amount, credit_unit, and conversion_basis (regulatory/admin formula).
-- - Supports an immutable audit trail via transaction_reference and
--   related_ledger_id for subsequent ADJUSTMENT or REVERSAL entries.
CREATE TABLE IF NOT EXISTS epr_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_reference VARCHAR(64) NOT NULL UNIQUE
    CHECK (char_length(trim(transaction_reference)) >= 6),
  recycling_batch_id UUID NOT NULL REFERENCES recycling_batches(id) ON DELETE RESTRICT,
  collection_record_id UUID REFERENCES collection_records(id) ON DELETE RESTRICT,
  entry_type VARCHAR(24) NOT NULL
    CHECK (entry_type IN ('CREDIT_ISSUED', 'ADJUSTMENT', 'REVERSAL')),
  verified_recycled_weight_kg NUMERIC(10, 3) NOT NULL
    CHECK (verified_recycled_weight_kg > 0),
  credit_amount NUMERIC(12, 4) NOT NULL
    CHECK (credit_amount > 0),
  credit_unit VARCHAR(32) NOT NULL DEFAULT 'EPR_CREDIT'
    CHECK (char_length(trim(credit_unit)) >= 2),
  conversion_basis TEXT NOT NULL
    CHECK (char_length(trim(conversion_basis)) >= 5),
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verified_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  related_ledger_id UUID REFERENCES epr_ledger(id) ON DELETE RESTRICT,
  audit_notes TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_epr_related_entry CHECK (
    (entry_type = 'CREDIT_ISSUED' AND related_ledger_id IS NULL)
    OR (entry_type IN ('ADJUSTMENT', 'REVERSAL') AND related_ledger_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_epr_ledger_batch
  ON epr_ledger (recycling_batch_id);

CREATE INDEX IF NOT EXISTS idx_epr_ledger_collection
  ON epr_ledger (collection_record_id);

CREATE INDEX IF NOT EXISTS idx_epr_ledger_entry_type
  ON epr_ledger (entry_type);

CREATE INDEX IF NOT EXISTS idx_epr_ledger_recorded_at
  ON epr_ledger (recorded_at DESC);

COMMIT;
